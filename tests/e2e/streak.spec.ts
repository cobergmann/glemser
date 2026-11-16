/**
 * T058 — User Story 6 end to end.
 *
 * The independent test in the spec is to study on consecutive days and watch
 * the streak rise, then skip a day and watch it go back to zero. A test
 * cannot wait three days, so the earlier days are written to `reviews` — the
 * history the figure is derived from — and only today's review is given
 * through the interface, which is the half that has to work.
 *
 * The streak, the target ring and the summary are all read back from the
 * server here rather than from anything the session kept in memory: the point
 * of FR-040 to FR-043 is that these numbers describe what is recorded.
 */

import { expect, test } from '@playwright/test'
import { closeDb, recordScheduledReviews, signedInLearner, type CardSpec } from './helpers/learner'
import { addCalendarDays, localDay } from '@/lib/day'

/** The learner's timezone in every fixture, and so the day boundary (FR-039). */
const TIME_ZONE = 'Europe/London'

const today = localDay(new Date(), TIME_ZONE)
const daysAgo = (days: number) => addCalendarDays(today, -days)
const inDays = (days: number) => addCalendarDays(today, days)

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()
}

/** Due now, and already seen, so the queue offers it for its due date. */
const due = (question: string): CardSpec => ({
  question,
  answer: `${question} answer`,
  due: hoursAgo(1),
  lastGrade: 3,
})

/** Seen, scheduled well past today, and so not part of today's work. */
const notDue = (question: string): CardSpec => ({
  question,
  answer: `${question} answer`,
  due: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  lastGrade: 3,
})

test.afterAll(async () => {
  await closeDb()
})

test('scenario 1: today joins the streak once a scheduled review is done', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: null, cards: [due('Streak question')] },
  ])
  const card = learner.subjects[0].cards[0]
  await recordScheduledReviews(learner.id, card.cardId, [daysAgo(1), daysAgo(2)])

  await page.goto('/')
  // Two days studied, and the day in progress is neither counted nor held
  // against the learner.
  await expect(page.getByTestId('streak')).toContainText('2 day streak')
  await expect(page.getByTestId('streak')).toContainText('Today is not counted yet')

  await page.goto('/study')
  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Good' }).click()
  // The summary only appears once the grade is stored, so this is also the
  // wait that makes the assertion below about the database rather than a hope.
  await expect(page.getByTestId('summary')).toBeVisible()

  await page.goto('/')
  await expect(page.getByTestId('streak')).toContainText('3 day streak')
  await expect(page.getByTestId('streak')).toContainText('Today is counted')
})

test('scenario 2: a missed day resets the streak, and nothing reproaches the learner', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: null, cards: [due('Missed question')] },
  ])
  const card = learner.subjects[0].cards[0]
  // Studied the day before yesterday and the one before that, then stopped.
  await recordScheduledReviews(learner.id, card.cardId, [daysAgo(2), daysAgo(3)])

  await page.goto('/')

  await expect(page.getByTestId('streak')).toContainText('No streak')
  // The way back, stated as a fact. No freeze to buy, no repair to claim
  // (FR-041), and nothing phrased as a loss (FR-046).
  await expect(page.getByTestId('streak')).toContainText('A scheduled review today starts one')
  await expect(page.getByTestId('streak')).not.toContainText('lost')
  await expect(page.getByTestId('streak')).not.toContainText('broke')
  // Scoped to the application's own output: the development server's overlay
  // is also an alert, and it is not the project's text.
  await expect(page.getByRole('main').locator('[role="alert"]')).toHaveCount(0)
})

test('scenario 3: the ring shows progress towards a target that holds still', async ({
  page,
  context,
}) => {
  // 20 uncovered cards and 10 days to the exam is two a day; three of them
  // are due today. The target is therefore 3 + 2 = 5, and it must still read
  // 5 after one of the three is answered.
  await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(10),
      cards: [
        due('Ring one'),
        due('Ring two'),
        due('Ring three'),
        ...Array.from({ length: 17 }, (_, index) => notDue(`Ring later ${index}`)),
      ],
    },
  ])

  await page.goto('/')
  await expect(page.getByTestId('target-progress')).toHaveText('0 of 5 today')
  await expect(page.getByRole('meter', { name: '0 of 5 cards reviewed today' })).toBeVisible()

  await page.goto('/study')
  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Good' }).click()
  await expect(page.getByTestId('unsaved-count')).toBeHidden()

  await page.goto('/')
  await expect(page.getByTestId('target-progress')).toHaveText('1 of 5 today')
})

test('scenario 4: the summary reports what was recorded, and what did not move', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: [due('Summary one'), due('Summary two')] },
  ])

  await page.goto('/study')
  for (const grade of ['Good', 'Hard']) {
    await page.getByRole('button', { name: 'Show answer' }).click()
    await page.getByRole('button', { name: grade, exact: true }).click()
  }

  await expect(page.getByTestId('summary-recorded')).toContainText('2 grades recorded')
  // Hard is not a recall: one of the two.
  await expect(page.getByTestId('summary-accuracy')).toHaveText('50% recalled')
  // Neither card reached a 21-day interval, so nothing became confident — and
  // the summary says so rather than leaving the learner to assume it did.
  await expect(page.getByTestId('readiness-movement')).toContainText('Programming')
  await expect(page.getByTestId('readiness-movement')).toContainText('still 0 confident')
})

test('scenario 4: a drill reports the subject it drilled and claims no movement', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: [notDue('Drill question')] },
  ])
  const subjectId = learner.subjects[0].subjectId

  await page.goto(`/study/drill?subjectId=${subjectId}&start=1`)
  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Good' }).click()

  await expect(page.getByTestId('summary-recorded')).toContainText('1 grade recorded')
  await expect(page.getByTestId('summary-drill-subjects')).toContainText('Drilled Programming')
  await expect(page.getByTestId('summary-drill-subjects')).toContainText('readiness is unchanged')
  await expect(page.getByTestId('readiness-movement')).toHaveCount(0)
})
