/**
 * Spec 026 end to end, against the local Supabase stack.
 *
 * A reload is the whole subject of this file, so every test here does one. The
 * grades were never the thing at risk — the buffer and the beacon already saw
 * to those (FR-031) — so what is asserted is the arrangement: the card in
 * front of the learner, the pass it belongs to, and the piles as they stood.
 *
 * Reloading the page is also the honest way to test this rather than a unit of
 * it. The arrangement travels on the same request as the grade, is stored by a
 * route handler and read back by a server component; a test that called those
 * three in sequence would be asserting that I wired them the way I think I
 * did, which is the one thing it cannot usefully tell me.
 */

import { expect, test, type Page } from '@playwright/test'
import {
  backdateStudySession,
  closeDb,
  signInAs,
  signedInLearner,
  studySession,
  type SeededSubject,
} from './helpers/learner'

/** A local calendar date `days` from today, as `YYYY-MM-DD`. */
function inDays(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

function notDue(question: string) {
  return {
    question,
    answer: `${question} — answer`,
    due: new Date(Date.now() + 21 * 86_400_000).toISOString(),
    lastGrade: 3,
    scheduledDays: 21,
  }
}

function notDueCards(count: number) {
  return Array.from({ length: count }, (_, index) => notDue(`Card ${index + 1}`))
}

type GradeLabel = 'Again' | 'Hard' | 'Good' | 'Easy'

async function gradeOne(page: Page, label: GradeLabel): Promise<void> {
  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: label }).click()
}

async function gradeMany(page: Page, count: number, label: GradeLabel): Promise<void> {
  for (let graded = 0; graded < count; graded += 1) await gradeOne(page, label)
}

async function openSubject(page: Page, subject: SeededSubject): Promise<void> {
  await page.goto(`/study/${subject.subjectId}`)
}

/**
 * Waits for the arrangement to have reached the database before reloading.
 *
 * Not a courtesy to the implementation: it is the race a learner can lose for
 * real. The flush is deliberately behind the card advancing (FR-031), so a
 * reload in the same instant resumes a card or two earlier — which the spec
 * accepts and which those cards being offered again makes harmless. Asserting
 * on the indicator keeps the test about the feature rather than about timing.
 */
async function graded(page: Page): Promise<void> {
  await expect(page.getByTestId('unsaved-count')).toBeHidden()
}

test.afterAll(async () => {
  await closeDb()
})

test('a session reloaded mid-pass returns to the card it was left on', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(30) },
  ])

  await openSubject(page, learner.subjects[0])
  await gradeMany(page, 10, 'Good')
  await gradeMany(page, 5, 'Again')
  await graded(page)

  await expect(page.getByText('16 of 30')).toBeVisible()
  await expect(page.getByTestId('pile-counts')).toContainText('10 cleared')

  await page.reload()

  // SC-036: the same card, the same pass, the same two piles.
  await expect(page.getByText('16 of 30')).toBeVisible()
  await expect(page.getByText('Card 16')).toBeVisible()
  await expect(page.getByTestId('pile-counts')).toContainText('10 cleared')
})

test('a reloaded session does not ask for a card again', async ({ page, context }) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(4) },
  ])

  await openSubject(page, learner.subjects[0])
  await gradeMany(page, 2, 'Good')
  await graded(page)

  await page.reload()

  // SC-037. Card 1 and Card 2 were graded before the interruption and the
  // session is through with them; a rebuilt queue would have offered them.
  await expect(page.getByText('Card 3')).toBeVisible()
  await gradeMany(page, 2, 'Good')

  await expect(page.getByTestId('session-end')).toHaveText(
    'Programming is through for this sitting',
  )
  await expect(page.getByTestId('summary-recorded')).toContainText('4 grades recorded')
})

test('a session reloaded on a later pass stays on that pass', async ({ page, context }) => {
  // Eleven failures is the smallest pile the session will run again, so this
  // is the shortest route to a second pass.
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(12) },
  ])

  await openSubject(page, learner.subjects[0])
  await gradeMany(page, 11, 'Again')
  await gradeOne(page, 'Good')
  await page.getByTestId('next-pass').click()

  await gradeMany(page, 3, 'Good')
  await graded(page)

  await page.reload()

  await expect(page.getByTestId('pass-number')).toContainText('pass 2')
  await expect(page.getByText('4 of 11')).toBeVisible()
  await expect(page.getByTestId('pile-counts')).toContainText('3 cleared')
})

test('a session reloaded at a pass boundary offers the pile again', async ({ page, context }) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(12) },
  ])

  await openSubject(page, learner.subjects[0])
  await gradeMany(page, 11, 'Again')
  await gradeOne(page, 'Good')

  await expect(page.getByTestId('next-pass')).toHaveText('Pick up the 11')
  await graded(page)

  await page.reload()

  // The boundary is derived from the pass's grades, not stored, so this is
  // the arrangement being read correctly rather than a screen being restored.
  await expect(page.getByTestId('next-pass')).toHaveText('Pick up the 11')
  await expect(page.getByTestId('pass-again')).toHaveText('11 going again.')
})

test('opening a subject without grading it does not pin the queue', async ({ page, context }) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      cards: [{ ...notDue('Set aside question'), suspended: true }, notDue('Ordinary question')],
    },
  ])
  const subject = learner.subjects[0]

  // The session is stored on open, before anything is graded, so that the
  // readiness baseline is measured before the sitting moves it.
  await openSubject(page, subject)
  await expect(page.getByText('1 of 1')).toBeVisible()
  await expect(page.getByText('Ordinary question')).toBeVisible()

  await page.goto('/settings')
  await page
    .getByTestId('set-aside-card')
    .filter({ hasText: 'Set aside question' })
    .getByRole('button', { name: 'Put back in the queue' })
    .click()

  // Nothing was graded, so there is no sitting to pick up and the restored
  // card is in the session — which is what that button promises. Resuming an
  // ungraded session would have shut it out until midnight.
  await openSubject(page, subject)
  await expect(page.getByText('1 of 2')).toBeVisible()
})

test('a session left unfinished yesterday starts fresh today', async ({ page, context }) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(4) },
  ])
  const subject = learner.subjects[0]

  await openSubject(page, subject)
  await gradeMany(page, 2, 'Good')
  await graded(page)

  await backdateStudySession(learner.id, subject.subjectId, inDays(-1))
  await page.reload()

  // FR-141. Yesterday's pile is not this sitting: the due dates beneath it
  // have moved, and the streak keys on the same boundary.
  await expect(page.getByText('1 of 4')).toBeVisible()
  await expect(page.getByText('Card 1')).toBeVisible()
  await expect(page.getByTestId('pile-counts')).toContainText('0 cleared')

  const stored = await studySession(learner.id, subject.subjectId)
  expect(stored?.day).toBe(inDays(0))
  expect(stored?.passNumber).toBe(1)
})

test('a finished session is forgotten, so the subject can be studied again', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(2) },
  ])
  const subject = learner.subjects[0]

  await openSubject(page, subject)
  await gradeMany(page, 2, 'Good')

  await expect(page.getByTestId('session-end')).toHaveText(
    'Programming is through for this sitting',
  )

  // The row goes when the session ends. Without that, re-entering the subject
  // would resume the end screen until midnight.
  await expect(async () => {
    expect(await studySession(learner.id, subject.subjectId)).toBeNull()
  }).toPass()

  await openSubject(page, subject)
  await expect(page.getByText('1 of 2')).toBeVisible()
})

test('a session started on one device is picked up on another', async ({ page, browser }) => {
  const first = await browser.newContext()
  const learner = await signedInLearner(first, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(6) },
  ])
  const subject = learner.subjects[0]

  const phone = await first.newPage()
  await phone.goto(`/study/${subject.subjectId}`)
  await gradeMany(phone, 3, 'Good')
  await graded(phone)

  // A second cookie jar: the same account, a different device (FR-142).
  await signInAs(page.context(), learner.credentials)
  await openSubject(page, subject)

  await expect(page.getByText('4 of 6')).toBeVisible()
  await expect(page.getByText('Card 4')).toBeVisible()
  await expect(page.getByTestId('pile-counts')).toContainText('3 cleared')

  await first.close()
})

test('the stored session is readiness as it stood before the first card', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: inDays(30), cards: notDueCards(3) },
  ])

  await openSubject(page, learner.subjects[0])
  await gradeMany(page, 2, 'Easy')
  await graded(page)

  await page.reload()
  await gradeOne(page, 'Easy')

  // SC-038: the movement is the whole sitting's, measured from before the
  // session opened, not from where the learner stood when they came back.
  await expect(page.getByTestId('summary-recorded')).toContainText('3 grades recorded')
  await expect(page.getByTestId('readiness-movement')).toBeVisible()
})
