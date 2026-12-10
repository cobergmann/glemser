/**
 * T026 — User Story 1 end to end, against the local Supabase stack.
 *
 * One scenario per acceptance scenario in spec.md. The schedule assertions
 * read the database rather than the screen: the exam clamp is a promise about
 * what was stored, and a test that only checked the interface would pass on an
 * application that displayed the right thing and saved the wrong one.
 *
 * Every session is entered by subject since spec 023 (FR-136), so these go to
 * `/study/<subjectId>` rather than a global `/study` that no longer exists.
 * How a session sorts and ends is piles.spec.ts; this file is the card, the
 * grade, the clamp and the buffer.
 */

import { expect, test } from '@playwright/test'
import {
  cardState,
  closeDb,
  recordScheduledReviews,
  reviewCount,
  signedInLearner,
} from './helpers/learner'

/** A local calendar date `days` from today, as `YYYY-MM-DD`. */
function inDays(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

function hoursAgo(hours: number): string {
  return new Date(Date.now() - hours * 60 * 60 * 1000).toISOString()
}

test.afterAll(async () => {
  await closeDb()
})

test('scenario 1: a session holds the subject that was chosen and nothing else', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Algorithmics',
      examDate: inDays(180),
      cards: [{ question: 'Far question', answer: 'Far answer', due: hoursAgo(2) }],
    },
    {
      name: 'Programming',
      examDate: inDays(5),
      cards: [{ question: 'Near question', answer: 'Near answer', due: hoursAgo(1) }],
    },
  ])
  const programming = learner.subjects[1]

  await page.goto(`/study/${programming.subjectId}`)

  // FR-028 as spec 023 amended it: the scope is the subject the learner
  // tapped, and the exam ordering it used to do silently is now the order of
  // the entry screen's list. The Algorithmics card is due and is still not
  // here.
  await expect(page.getByText('Programming · Chapter one')).toBeVisible()
  await expect(page.getByText('Near question')).toBeVisible()
  await expect(page.getByText('1 of 1')).toBeVisible()
})

test('scenario 2: revealing the answer offers exactly four grades', async ({ page, context }) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(10),
      cards: [{ question: 'What is a closure?', answer: 'A function plus its environment' }],
    },
  ])

  await page.goto(`/study/${learner.subjects[0].subjectId}`)

  const grades = page.getByRole('group', { name: 'Grade this card' })
  await expect(grades).toBeHidden()

  await page.getByRole('button', { name: 'Show answer' }).click()
  await expect(page.getByText('A function plus its environment')).toBeVisible()

  await expect(grades.getByRole('button')).toHaveCount(4)
  for (const label of ['Again', 'Hard', 'Good', 'Easy']) {
    await expect(grades.getByRole('button', { name: label })).toBeVisible()
  }
})

test('the card column keeps its width when the answer is revealed', async ({ page, context }) => {
  // The column used to take its width from its contents: <main> is a flex
  // item of the body, and an `mx-auto` on a flex item cancels the default
  // stretch. A short question made a narrow column, and revealing a longer
  // answer widened it — the measure moved under the reader mid-card. The
  // grade bar is checked with it, because its buttons sit in the same column.
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(10),
      cards: [
        {
          question: 'Short?',
          answer:
            'A long answer, considerably wider than the question above it, so that a column ' +
            'measured by its contents would have to grow to hold this sentence.',
        },
      ],
    },
  ])

  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await expect(page.getByText('Short?')).toBeVisible()

  const column = page.getByRole('main')
  const before = await column.boundingBox()

  await page.getByRole('button', { name: 'Show answer' }).click()
  await expect(page.getByText('A long answer', { exact: false })).toBeVisible()

  const after = await column.boundingBox()
  expect(after?.width).toBe(before?.width)
  expect(after?.x).toBe(before?.x)

  // The buttons share the column's left edge rather than spanning the window.
  const again = page.getByRole('group', { name: 'Grade this card' }).getByRole('button', {
    name: 'Again',
  })
  const bar = await again.boundingBox()
  expect(bar?.x).toBeGreaterThanOrEqual(after!.x)
  expect(bar!.x + bar!.width).toBeLessThanOrEqual(after!.x + after!.width)
})

test('space reveals the answer and the grade keys carry the session on', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(10),
      cards: [
        { question: 'First question', answer: 'First answer', due: hoursAgo(2) },
        { question: 'Second question', answer: 'Second answer', due: hoursAgo(1) },
      ],
    },
  ])

  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await expect(page.getByText('First question')).toBeVisible()

  // Nothing is focused: the shortcut is on the window, not on the button, so
  // a session can be run from the keyboard without tabbing to anything first.
  await page.keyboard.press('Space')
  await expect(page.getByText('First answer')).toBeVisible()

  await page.keyboard.press('3')
  await expect(page.getByText('Second question')).toBeVisible()

  // The next card is hidden again, so space works for every card and not just
  // the first.
  await expect(page.getByRole('button', { name: 'Show answer' })).toBeVisible()
  await page.keyboard.press('Space')
  await expect(page.getByText('Second answer')).toBeVisible()
})

test('scenario 3: an interval that would land after the exam is cut back to it', async ({
  page,
  context,
}) => {
  const examDate = inDays(2)
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate,
      cards: [{ question: 'Clamped question', answer: 'Clamped answer' }],
    },
  ])
  const card = learner.subjects[0].cards[0]

  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await page.getByRole('button', { name: 'Show answer' }).click()
  // Easy on an unseen card asks FSRS for an interval of several days, which is
  // past an exam two days away.
  await page.getByRole('button', { name: 'Easy' }).click()
  await expect(page.getByTestId('session-end')).toBeVisible()
  // The grade is buffered and flushed behind the card advancing, so the
  // database is only guaranteed once the indicator has cleared.
  await expect(page.getByTestId('unsaved-count')).toBeHidden()

  const state = await cardState(card.cardId)
  const examEnds = new Date(`${examDate}T23:59:59.999Z`)

  expect(state.due.getTime()).toBeLessThanOrEqual(examEnds.getTime())
  expect(state.due.getTime()).toBeGreaterThan(Date.now())
  expect(state.clamped).toBe(true)
})

test('scenario 4: a card graded Again is carried rather than dropped', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      cards: [
        { question: 'First question', answer: 'First answer', due: hoursAgo(2) },
        { question: 'Second question', answer: 'Second answer', due: hoursAgo(1) },
      ],
    },
  ])

  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await expect(page.getByText('1 of 2')).toBeVisible()

  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Again' }).click()

  // FR-134 moved where FR-018's promise is kept. The pass no longer grows
  // mid-pass — a card spaced against itself by nothing is the massed condition
  // — so the failed card is not re-presented here.
  await expect(page.getByText('2 of 2')).toBeVisible()
  await expect(page.getByText('Second question')).toBeVisible()

  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Good' }).click()

  // It is not lost either: one card is too few to space honestly, so it is
  // carried into the next sitting and the session says so (FR-132, FR-133).
  await expect(page.getByTestId('session-end')).toHaveText('Stopped at 1 card')
  await expect(page.getByTestId('session-stop-reason')).toContainText('Too few left')
})

test('scenario 5: with nothing due the subject is still there to be studied', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      // Already answered and not due again for a fortnight.
      cards: [
        {
          question: 'Settled question',
          answer: 'Settled answer',
          due: new Date(Date.now() + 14 * 86_400_000).toISOString(),
          lastGrade: 3,
        },
      ],
    },
  ])

  await page.goto('/')

  // No all-clear screen any more, and a card not due for a fortnight is still
  // in the stack: nothing has been recalled on three separate days, so there
  // is no criterion behind it and FR-146 rests a card on what it has banked
  // rather than on a due date.
  await expect(page.getByTestId('subject-link')).toContainText('Programming')
  await expect(page.getByTestId('subject-stack')).toHaveText('1 card in today’s stack')
})

test('scenario 6: a grade given before the app is closed is already saved', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      cards: [
        { question: 'First question', answer: 'First answer', due: hoursAgo(2) },
        { question: 'Second question', answer: 'Second answer', due: hoursAgo(1) },
      ],
    },
  ])

  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Good' }).click()
  await expect(page.getByText('Second question')).toBeVisible()

  // Closing mid-session is a reload as far as the application is concerned.
  await expect(page.getByTestId('unsaved-count')).toBeHidden()
  expect(await reviewCount(learner.id)).toBe(1)

  // The grade is what this test is about, and the count above is its proof.
  //
  // Reopening used to offer the whole subject again, first card included.
  // Since spec 026 the sitting is picked up where it was left: the arrangement
  // is stored with the grade, so the graded card is behind the learner rather
  // than in front of them again (FR-139). `resume.spec.ts` is where that
  // behaviour is tested; here it only has to not contradict it.
  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await expect(page.getByText('2 of 2')).toBeVisible()
  await expect(page.getByText('Second question')).toBeVisible()
})

test('SC-007: grades given while offline are kept and saved on reconnect', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      cards: [
        { question: 'Tunnel one', answer: 'Answer one', due: hoursAgo(3) },
        { question: 'Tunnel two', answer: 'Answer two', due: hoursAgo(2) },
        { question: 'Tunnel three', answer: 'Answer three', due: hoursAgo(1) },
      ],
    },
  ])

  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await context.setOffline(true)

  // Two cards graded with no connection at all. The session must not stall:
  // the whole point is that the learner keeps going.
  for (let graded = 0; graded < 2; graded += 1) {
    await page.getByRole('button', { name: 'Show answer' }).click()
    await page.getByRole('button', { name: 'Good' }).click()
  }

  await expect(page.getByText('Tunnel three')).toBeVisible()
  await expect(page.getByTestId('unsaved-count')).toHaveText('2 grades not yet saved')
  expect(await reviewCount(learner.id)).toBe(0)

  await context.setOffline(false)

  // Reconnecting is the trigger; nothing asks the learner to retry.
  await expect(page.getByTestId('unsaved-count')).toBeHidden({ timeout: 15_000 })
  expect(await reviewCount(learner.id)).toBe(2)
})

test('a grade survives the page being left before it was flushed', async ({ page, context }) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      cards: [
        { question: 'Leaving one', answer: 'Answer one', due: hoursAgo(2) },
        { question: 'Leaving two', answer: 'Answer two', due: hoursAgo(1) },
      ],
    },
  ])

  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await context.setOffline(true)

  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Good' }).click()
  await expect(page.getByTestId('unsaved-count')).toBeVisible()

  // Navigating away fires pagehide, which drains the buffer over sendBeacon —
  // a beacon outlives the document, where a fetch would be cancelled with it.
  await context.setOffline(false)
  await page.goto('/')

  await expect.poll(async () => reviewCount(learner.id), { timeout: 15_000 }).toBe(1)
})

test('a card at criterion rests, and the stack says how many are resting', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      cards: [
        {
          question: 'Learned question',
          answer: 'Learned answer',
          due: new Date(Date.now() + 5 * 86_400_000).toISOString(),
          lastGrade: 3,
        },
        { question: 'Open question', answer: 'Open answer', due: hoursAgo(1) },
      ],
    },
  ])

  // Three separate days of correct recall is the criterion (FR-145), and the
  // card is not due today, so it rests (FR-146).
  const [learned] = learner.subjects[0].cards
  await recordScheduledReviews(learner.id, learned.cardId, [inDays(-4), inDays(-3), inDays(-2)])

  await page.goto('/')
  await expect(page.getByTestId('subject-stack')).toHaveText('1 card in today\u2019s stack')

  // And the session says so before the first card rather than quietly serving
  // a shorter stack (FR-148).
  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await expect(page.getByTestId('stack-set-aside')).toHaveText(
    '1 in today\u2019s stack · 1 card resting',
  )
  await expect(page.getByText('Open question')).toBeVisible()
})
