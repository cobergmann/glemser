/**
 * T040 — User Story 3 end to end.
 *
 * The independent test in the spec is to check the displayed counts, days
 * remaining and required pace against the stored data by hand. These fixtures
 * are built so the right answer is arithmetic anyone can redo: 24 days, 48
 * uncovered cards, two a day.
 */

import { expect, test } from '@playwright/test'
import { closeDb, signedInLearner, type CardSpec } from './helpers/learner'

/** A local calendar date `days` from today, as `YYYY-MM-DD`. */
function inDays(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

function cards(count: number, spec: Partial<CardSpec> = {}): CardSpec[] {
  return Array.from({ length: count }, (_, index) => ({
    question: `Question ${index}`,
    answer: `Answer ${index}`,
    ...spec,
  }))
}

/** Confident per FR-023: 21 days or more, and not failed last time. */
const CONFIDENT: Partial<CardSpec> = { scheduledDays: 30, lastGrade: 3, covered: true }

test.afterAll(async () => {
  await closeDb()
})

test('scenario 1: each subject shows a split, a countdown and a required pace', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(24),
      // 2 confident, 8 not — and all 10 uncovered except the confident two,
      // so 8 uncovered over 24 days is one a day.
      cards: [...cards(2, CONFIDENT), ...cards(8)],
    },
  ])

  await page.goto('/readiness')

  await expect(page.getByRole('meter', { name: '2 of 10 confident' })).toBeVisible()
  await expect(page.getByText('2 confident, 8 remaining')).toBeVisible()
  await expect(page.getByTestId('countdown')).toContainText('24 days until the exam')
  await expect(page.getByTestId('required-pace')).toHaveText(
    '1 card a day to cover the subject in time',
  )
})

test('scenario 2: a pace beyond reach is stated plainly', async ({ page, context }) => {
  await signedInLearner(context, [
    {
      name: 'Programming',
      // 200 uncovered cards and two days: a hundred a day.
      examDate: inDays(2),
      cards: cards(200),
    },
  ])

  await page.goto('/readiness')

  await expect(page.getByTestId('required-pace')).toHaveText(
    '100 cards a day to cover the subject in time',
  )
  await expect(page.getByTestId('shortfall')).toContainText('beyond what the remaining days allow')
  // Not softened into a suggestion, and not hidden behind a dismissable badge.
  await expect(page.getByTestId('shortfall')).toContainText('no longer realistic')
})

test('scenario 3: a subject with no exam date has no countdown and says why', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [{ name: 'Algorithmics', examDate: null, cards: cards(5) }])

  await page.goto('/readiness')

  await expect(page.getByTestId('countdown')).toBeHidden()
  await expect(page.getByTestId('required-pace')).toBeHidden()
  await expect(page.getByTestId('no-exam-date')).toContainText('No exam date set')
})

test('scenario 4: each chapter shows its own split, and a mastered one says so', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      cards: [...cards(2, CONFIDENT), ...cards(3)],
    },
  ])

  await page.goto(`/readiness/${learner.subjects[0].subjectId}`)

  // One chapter in the fixture, holding all five.
  const chapters = page.getByTestId('chapter')
  await expect(chapters).toHaveCount(1)
  await expect(chapters.getByText('2 confident, 3 remaining')).toBeVisible()
  await expect(page.getByTestId('mastered')).toBeHidden()
})

test('scenario 4b: a chapter whose every live card is confident is mastered (FR-044)', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      // Two confident, plus one suspended card that is not confident. FR-008
      // keeps it in the total; FR-044 still calls the chapter mastered.
      cards: [...cards(2, CONFIDENT), ...cards(1, { suspended: true })],
    },
  ])

  await page.goto(`/readiness/${learner.subjects[0].subjectId}`)

  await expect(page.getByTestId('mastered')).toBeVisible()
  // Scoped to the chapter: the subject has the same figures here, since the
  // fixture puts every card in one chapter.
  await expect(page.getByTestId('chapter').getByText('2 confident, 1 remaining')).toBeVisible()
})

test('scenario 5: a passed exam is shown as examined and asks nothing more', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [{ name: 'Databases', examDate: inDays(-7), cards: cards(4) }])

  await page.goto('/readiness')

  await expect(page.getByTestId('examined')).toContainText('no longer compete for queue priority')
  await expect(page.getByTestId('required-pace')).toBeHidden()
  await expect(page.getByTestId('shortfall')).toBeHidden()
})

test('subjects are ordered the way the queue orders them', async ({ page, context }) => {
  await signedInLearner(context, [
    { name: 'Later', examDate: inDays(180), cards: cards(1) },
    { name: 'Passed', examDate: inDays(-3), cards: cards(1) },
    { name: 'Undated', examDate: null, cards: cards(1) },
    { name: 'Soonest', examDate: inDays(10), cards: cards(1) },
  ])

  await page.goto('/readiness')

  // A readiness view that disagreed with the session about what matters most
  // would be telling two stories.
  const names = await page
    .getByRole('link', { name: /Soonest|Later|Undated|Passed/ })
    .allTextContents()
  expect(names).toEqual(['Soonest', 'Later', 'Undated', 'Passed'])
})

test('the forecast covers seven days, including the quiet ones', async ({ page, context }) => {
  await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      cards: [
        { question: 'Due today', answer: 'A', due: new Date().toISOString(), lastGrade: 3 },
        {
          question: 'Due in two days',
          answer: 'B',
          due: new Date(Date.now() + 2 * 86_400_000).toISOString(),
          lastGrade: 3,
        },
      ],
    },
  ])

  await page.goto('/readiness')

  const forecast = page.getByTestId('forecast')
  await expect(forecast).toBeVisible()
  // A forecast with gaps reads as missing data rather than as a quiet week.
  await expect(forecast.locator('li')).toHaveCount(7)
})
