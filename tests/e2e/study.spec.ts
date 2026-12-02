/**
 * T026 — User Story 1 end to end, against the local Supabase stack.
 *
 * One scenario per acceptance scenario in spec.md. The schedule assertions
 * read the database rather than the screen: the exam clamp is a promise about
 * what was stored, and a test that only checked the interface would pass on an
 * application that displayed the right thing and saved the wrong one.
 */

import { expect, test } from '@playwright/test'
import { cardState, closeDb, reviewCount, signedInLearner } from './helpers/learner'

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

test('scenario 1: the subject with the nearest exam is presented first', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [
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

  await page.goto('/study')

  // Programming's exam is sooner, so its card comes first even though the
  // Algorithmics card has been due longer.
  await expect(page.getByText('Programming · Chapter one')).toBeVisible()
  await expect(page.getByText('Near question')).toBeVisible()
})

test('scenario 2: revealing the answer offers exactly four grades', async ({ page, context }) => {
  await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(10),
      cards: [{ question: 'What is a closure?', answer: 'A function plus its environment' }],
    },
  ])

  await page.goto('/study')

  const grades = page.getByRole('group', { name: 'Grade this card' })
  await expect(grades).toBeHidden()

  await page.getByRole('button', { name: 'Show answer' }).click()
  await expect(page.getByText('A function plus its environment')).toBeVisible()

  await expect(grades.getByRole('button')).toHaveCount(4)
  for (const label of ['Again', 'Hard', 'Good', 'Easy']) {
    await expect(grades.getByRole('button', { name: label })).toBeVisible()
  }
})

test('space reveals the answer and the grade keys carry the session on', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(10),
      cards: [
        { question: 'First question', answer: 'First answer', due: hoursAgo(2) },
        { question: 'Second question', answer: 'Second answer', due: hoursAgo(1) },
      ],
    },
  ])

  await page.goto('/study')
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

  await page.goto('/study')
  await page.getByRole('button', { name: 'Show answer' }).click()
  // Easy on an unseen card asks FSRS for an interval of several days, which is
  // past an exam two days away.
  await page.getByRole('button', { name: 'Easy' }).click()
  await expect(page.getByRole('heading', { name: 'Session complete' })).toBeVisible()
  // The grade is buffered and flushed behind the card advancing, so the
  // database is only guaranteed once the indicator has cleared.
  await expect(page.getByTestId('unsaved-count')).toBeHidden()

  const state = await cardState(card.cardId)
  const examEnds = new Date(`${examDate}T23:59:59.999Z`)

  expect(state.due.getTime()).toBeLessThanOrEqual(examEnds.getTime())
  expect(state.due.getTime()).toBeGreaterThan(Date.now())
  expect(state.clamped).toBe(true)
})

test('scenario 4: a card graded Again comes back before the session can end', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      cards: [
        { question: 'First question', answer: 'First answer', due: hoursAgo(2) },
        { question: 'Second question', answer: 'Second answer', due: hoursAgo(1) },
      ],
    },
  ])

  await page.goto('/study')
  await expect(page.getByText('1 of 2')).toBeVisible()

  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Again' }).click()

  // The session grew: the failed card was put back rather than dropped.
  await expect(page.getByText('2 of 3')).toBeVisible()

  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Good' }).click()

  // And it is the failed card that is waiting, not the end of the session.
  await expect(page.getByText('First question')).toBeVisible()
  await expect(page.getByText('3 of 3')).toBeVisible()
})

test('scenario 5: with nothing due the learner is told they are clear', async ({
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

  await expect(page.getByText('You are clear for today.')).toBeVisible()
  await expect(page.getByTestId('due-count')).toBeHidden()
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

  await page.goto('/study')
  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Good' }).click()
  await expect(page.getByText('Second question')).toBeVisible()

  // Closing mid-session is a reload as far as the application is concerned:
  // nothing about the session is held server-side.
  await expect(page.getByTestId('unsaved-count')).toBeHidden()
  expect(await reviewCount(learner.id)).toBe(1)

  await page.goto('/study')

  // Only the ungraded card is offered again.
  await expect(page.getByText('1 of 1')).toBeVisible()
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

  await page.goto('/study')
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

  await page.goto('/study')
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
