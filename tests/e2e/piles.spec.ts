/**
 * Spec 023 end to end, against the local Supabase stack.
 *
 * The claims a pile session makes are the ones a desk full of cards makes on
 * its own: the piles are visible while sorting, the pile going again is named
 * before it is picked up, and the sitting ends for a stated reason. Two of
 * those are about what is on screen, so they are asserted on screen; the third
 * — that a pile session schedules like any other review (FR-138) — is asserted
 * in the database, because a session that displayed the right thing and stored
 * nothing would otherwise pass.
 */

import { expect, test, type Page } from '@playwright/test'
import {
  cardState,
  closeDb,
  reviewsFor,
  signedInLearner,
  type SeededSubject,
} from './helpers/learner'

/** A local calendar date `days` from today, as `YYYY-MM-DD`. */
function inDays(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

/**
 * Weeks away, so nothing in these fixtures is due.
 *
 * A subject session takes the whole subject regardless (FR-128), which is the
 * point: the old drill was the only way to reach a card that was not due, and
 * a session that still skipped these would be the scheduled queue in disguise.
 */
function notDue(question: string) {
  return {
    question,
    answer: `${question} — answer`,
    due: new Date(Date.now() + 21 * 86_400_000).toISOString(),
    lastGrade: 3,
    scheduledDays: 21,
  }
}

/** `count` not-due cards, numbered so the session order is assertable. */
function notDueCards(count: number) {
  return Array.from({ length: count }, (_, index) => notDue(`Card ${index + 1}`))
}

type GradeLabel = 'Again' | 'Hard' | 'Good' | 'Easy'

async function gradeOne(page: Page, label: GradeLabel): Promise<void> {
  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: label }).click()
}

/** Grades the rest of a pass, which is how a pass boundary is reached at all. */
async function gradeMany(page: Page, count: number, label: GradeLabel): Promise<void> {
  for (let graded = 0; graded < count; graded += 1) await gradeOne(page, label)
}

async function openSubject(page: Page, subject: SeededSubject): Promise<void> {
  await page.goto(`/study/${subject.subjectId}`)
}

test.afterAll(async () => {
  await closeDb()
})

test('scenario 1: a subject session offers every card in it and shows the piles', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(3) },
  ])

  await openSubject(page, learner.subjects[0])

  // Nothing here is due, so the scheduled queue would have offered none of it.
  await expect(page.getByText('1 of 3')).toBeVisible()
  await expect(page.getByText('Card 1')).toBeVisible()

  // FR-129: the two piles are on screen from the first card, before anything
  // has been sorted into either of them.
  await expect(page.getByTestId('pile-counts')).toContainText('0 cleared')

  await gradeOne(page, 'Good')
  await expect(page.getByTestId('pile-counts')).toContainText('1 cleared')
  await expect(page.getByText('2 of 3')).toBeVisible()
})

test('scenario 2: a card graded Again does not come back inside the same pass', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(3) },
  ])

  await openSubject(page, learner.subjects[0])
  await gradeOne(page, 'Again')

  // The pass did not grow, and it is the next card waiting rather than the one
  // just failed (FR-134). Spacing a card against itself is the whole reason
  // the pile is picked up later instead of reshuffled now.
  await expect(page.getByText('2 of 3')).toBeVisible()
  await expect(page.getByText('Card 2')).toBeVisible()
  await expect(page.getByText('Card 1', { exact: true })).toBeHidden()
})

test('scenario 3: too few going again ends the sitting and says which', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(3) },
  ])

  await openSubject(page, learner.subjects[0])
  await gradeOne(page, 'Again')
  await gradeMany(page, 2, 'Good')

  // One card going again is below the minimum lag, so a second pass would be
  // massed repetition of a single card. FR-132: the session stops and names
  // the reason rather than running it anyway.
  await expect(page.getByTestId('session-end')).toHaveText('Stopped at 1 card')
  await expect(page.getByTestId('session-stop-reason')).toContainText('Too few left')
  await expect(page.getByTestId('session-stop-reason')).toContainText(
    'opens your next Programming session',
  )

  await expect(page.getByTestId('unsaved-count')).toBeHidden()
  await expect(page.getByTestId('summary-piles')).toContainText('1 pass')
  await expect(page.getByTestId('summary-piles')).toContainText('2 cleared')
  await expect(page.getByTestId('summary-piles')).toContainText('1 carried to the next session')
})

test('scenario 3: a pile with everything cleared ends on the other reason', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(2) },
  ])

  await openSubject(page, learner.subjects[0])
  await gradeMany(page, 2, 'Good')

  await expect(page.getByTestId('session-end')).toHaveText(
    'Programming is through for this sitting',
  )
  await expect(page.getByTestId('session-stop-reason')).toHaveText('Every card came back cleared.')

  await expect(page.getByTestId('unsaved-count')).toBeHidden()
  await expect(page.getByTestId('summary-piles')).toContainText('nothing carried')
})

test('scenario 4: a pile big enough to space is named, then picked up as pass two', async ({
  page,
  context,
}) => {
  // Eleven failures: one more than the minimum lag, which is the smallest pile
  // the session will run a second pass on.
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(12) },
  ])

  await openSubject(page, learner.subjects[0])
  await gradeMany(page, 11, 'Again')
  await gradeOne(page, 'Good')

  // FR-130: the size of the next pass is stated before it begins, so the
  // learner picks the pile up knowing how big it is.
  await expect(page.getByTestId('pass-cleared')).toContainText('1')
  await expect(page.getByTestId('pass-again')).toHaveText('11 going again.')
  await expect(page.getByTestId('next-pass')).toHaveText('Pick up the 11')

  await page.getByTestId('next-pass').click()

  // The pass is the pile, in the order the cards were failed.
  await expect(page.getByText('1 of 11')).toBeVisible()
  await expect(page.getByTestId('pass-number')).toContainText('pass 2')
  await expect(page.getByText('Card 1')).toBeVisible()
  await expect(page.getByTestId('pile-counts')).toContainText('0 cleared')

  await gradeMany(page, 11, 'Good')

  await expect(page.getByTestId('session-end')).toHaveText(
    'Programming is through for this sitting',
  )
  await expect(page.getByTestId('unsaved-count')).toBeHidden()

  // FR-135: every card ended cleared, counted by its last grade, so the card
  // failed in pass one appears once and on the cleared side.
  await expect(page.getByTestId('summary-piles')).toContainText('2 passes')
  await expect(page.getByTestId('summary-piles')).toContainText('12 cleared')
  await expect(page.getByTestId('summary-piles')).toContainText('nothing carried')
})

test('FR-138: a grade given in a pile session schedules like any scheduled review', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(2) },
  ])
  const card = learner.subjects[0].cards[0]
  const before = await cardState(card.cardId)

  await openSubject(page, learner.subjects[0])
  await gradeOne(page, 'Good')
  await expect(page.getByText('2 of 2')).toBeVisible()
  await expect(page.getByTestId('unsaved-count')).toBeHidden()

  // The exact opposite of what the drill promised. A session that reaches a
  // card not due and then leaves its schedule alone is the overengineering
  // spec 023 removed: there is one kind of review now, and it counts.
  const after = await cardState(card.cardId)
  expect(after.due.getTime()).not.toBe(before.due.getTime())
  expect(after.lastGrade).toBe(3)

  const [review] = await reviewsFor(card.cardId)
  expect(review.grade).toBe(3)
  expect(review.mode).toBe('scheduled')
  expect(review.scheduledDays).not.toBeNull()
})

test('the entry screen orders subjects nearest exam first and opens one in a tap', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [
    { name: 'Algorithmics', examDate: inDays(180), cards: notDueCards(1) },
    { name: 'Programming', examDate: inDays(5), cards: notDueCards(1) },
  ])

  await page.goto('/')

  // FR-136: the subject whose exam is soonest is first in the list, so the one
  // that matters most is a single tap away.
  const subjects = page.getByTestId('subject-link')
  await expect(subjects).toHaveCount(2)
  await expect(subjects.first()).toContainText('Programming')
  await expect(subjects.first()).toContainText('5 days')
  await expect(subjects.nth(1)).toContainText('Algorithmics')

  await subjects.first().click()
  await expect(page.getByText('Programming · Chapter one')).toBeVisible()
})

test('a subject whose every card is suspended says so rather than ending at once', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      cards: [{ ...notDue('Set aside'), suspended: true }],
    },
  ])

  await openSubject(page, learner.subjects[0])

  await expect(page.getByRole('heading', { name: 'Nothing to study' })).toBeVisible()
  await expect(page.getByTestId('session-end')).toBeHidden()
})
