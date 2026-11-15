/**
 * T053 — User Story 5 end to end, against the local Supabase stack.
 *
 * The claim a drill makes is a negative one: nothing moved. So the assertions
 * here are mostly snapshots of `card_states` taken either side of a grade,
 * because an interface check would pass on an application that labelled the
 * run a drill and rescheduled the cards anyway.
 */

import { expect, test } from '@playwright/test'
import {
  cardStateSnapshot,
  closeDb,
  reviewsFor,
  signedInLearner,
  type SubjectSpec,
} from './helpers/learner'

/** A local calendar date `days` from today, as `YYYY-MM-DD`. */
function inDays(days: number): string {
  const date = new Date()
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

/** Weeks away, so nothing in these fixtures is due and only a drill reaches it. */
function notDueForWeeks(): string {
  return new Date(Date.now() + 21 * 86_400_000).toISOString()
}

/**
 * Two chapters, none of it due. Collections holds one confident card and one
 * the learner keeps failing, which is what the not-yet-confident filter is for.
 */
function deck(): SubjectSpec[] {
  return [
    {
      name: 'Programming',
      examDate: inDays(2),
      cards: [
        {
          question: 'What is an ArrayList?',
          answer: 'A growable array',
          chapter: 'Collections',
          due: notDueForWeeks(),
          lastGrade: 3,
          scheduledDays: 30,
        },
        {
          question: 'What is a HashMap?',
          answer: 'Keys to values, unordered',
          chapter: 'Collections',
          due: notDueForWeeks(),
          lastGrade: 2,
          scheduledDays: 3,
        },
        {
          question: 'What is a bounded wildcard?',
          answer: 'A type argument with an upper or lower bound',
          chapter: 'Generics',
          due: notDueForWeeks(),
          lastGrade: 3,
          scheduledDays: 30,
        },
      ],
    },
  ]
}

type Page = import('@playwright/test').Page

async function pickCollections(page: Page): Promise<void> {
  await page.goto('/study/drill')
  await page.getByRole('link', { name: /Programming/ }).click()
  await page.getByRole('button', { name: /^Collections/ }).click()
}

/**
 * Reveal the answer, and be sure the reveal was heard.
 *
 * Getting to a card requires no JavaScript — the pickers are links and a GET
 * form — so the first paint of a route `next dev` has only just compiled can
 * arrive before the client bundle has hydrated, and a click then lands on a
 * button with nothing listening. Retrying is the documented way to wait for
 * hydration; the grade buttons that follow need no such care, because their
 * being on screen at all is proof that React is running.
 */
async function reveal(page: Page): Promise<void> {
  const grades = page.getByRole('group', { name: 'Grade this card' })

  await expect(async () => {
    await page.getByRole('button', { name: 'Show answer' }).click({ timeout: 2_000 })
    await expect(grades).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 20_000 })
}

test.afterAll(async () => {
  await closeDb()
})

test('scenario 1: a chapter drill offers every card in it, due or not', async ({
  page,
  context,
}) => {
  await signedInLearner(context, deck())

  await pickCollections(page)

  // Both Collections cards, neither of them due for three weeks.
  await expect(page.getByText('1 of 2')).toBeVisible()
  await expect(page.getByText('What is an ArrayList?')).toBeVisible()
  // And nothing from the other chapter.
  await expect(page.getByText('What is a bounded wildcard?')).toBeHidden()
  // The learner is told, while grading, that this run changes nothing.
  await expect(page.getByTestId('drill-banner')).toBeVisible()
})

test('scenario 2: a grade given in a drill leaves the schedule byte-identical', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, deck())
  const card = learner.subjects[0].cards[0]

  const before = await cardStateSnapshot(card.cardId)

  await pickCollections(page)
  await expect(page.getByText('What is an ArrayList?')).toBeVisible()
  await reveal(page)
  // Easy, which on a scheduled review would push this card months out, and
  // on a drill must do nothing at all.
  await page.getByRole('button', { name: 'Easy' }).click()

  // The grade is buffered behind the card advancing, so the database is only
  // guaranteed once the unsaved indicator has cleared.
  await expect(page.getByTestId('unsaved-count')).toBeHidden()

  expect(await cardStateSnapshot(card.cardId)).toBe(before)

  // Recorded, though: a drill is history, it is just not scheduling (FR-030).
  expect(await reviewsFor(card.cardId)).toEqual([{ grade: 4, mode: 'drill', scheduledDays: null }])
})

test('scenario 2: failing a card in a drill does not bring it forward either', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, deck())
  const [confident, shaky] = learner.subjects[0].cards

  const before = await Promise.all([
    cardStateSnapshot(confident.cardId),
    cardStateSnapshot(shaky.cardId),
  ])

  await pickCollections(page)
  await reveal(page)
  await page.getByRole('button', { name: 'Again' }).click()

  // Again re-presents the card within the drill, as it does in a session.
  await expect(page.getByText('2 of 3')).toBeVisible()

  await expect(page.getByTestId('unsaved-count')).toBeHidden()

  expect(await cardStateSnapshot(confident.cardId)).toBe(before[0])
  expect(await cardStateSnapshot(shaky.cardId)).toBe(before[1])
})

test('scenario 3: the finished run is labelled a drill, not scheduled review', async ({
  page,
  context,
}) => {
  await signedInLearner(context, deck())

  await pickCollections(page)

  // Both Collections cards, graded Good.
  for (let card = 0; card < 2; card += 1) {
    await reveal(page)
    await page.getByRole('button', { name: 'Good' }).click()
  }

  await expect(page.getByRole('heading', { name: 'Drill complete' })).toBeVisible()
  await expect(page.getByTestId('session-mode')).toContainText('2 cards reviewed in a drill')
  await expect(page.getByTestId('session-mode')).toContainText('No schedule changed')
})

test('scenario 4: a drill can be restricted to cards not yet confident', async ({
  page,
  context,
}) => {
  await signedInLearner(context, deck())

  await page.goto('/study/drill')
  await page.getByRole('link', { name: /Programming/ }).click()
  await page.getByTestId('not-confident-only').check()
  await page.getByRole('button', { name: /Drill the whole subject/ }).click()

  // Only the HashMap card: the other two are scheduled 30 days out and were
  // not failed last time, which is what `card_confidence` calls confident.
  await expect(page.getByText('1 of 1')).toBeVisible()
  await expect(page.getByText('What is a HashMap?')).toBeVisible()
})

test('a scope with nothing left to drill says so instead of ending at once', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: inDays(30),
      cards: [
        {
          question: 'Settled question',
          answer: 'Settled answer',
          chapter: 'Collections',
          due: notDueForWeeks(),
          lastGrade: 3,
          scheduledDays: 30,
        },
      ],
    },
  ])

  await page.goto('/study/drill')
  await page.getByRole('link', { name: /Programming/ }).click()
  await page.getByTestId('not-confident-only').check()
  await page.getByRole('button', { name: /Drill the whole subject/ }).click()

  await expect(page.getByRole('heading', { name: 'Nothing to drill' })).toBeVisible()
  await expect(page.getByText('Every card in that scope is already confident.')).toBeVisible()
})

test('the all-clear entry screen offers the drill it promises', async ({ page, context }) => {
  await signedInLearner(context, deck())

  await page.goto('/')
  await expect(page.getByText('You are clear for today.')).toBeVisible()

  await page.getByRole('link', { name: 'Drill a chapter' }).click()

  await expect(page.getByRole('heading', { name: 'Drill' })).toBeVisible()
  await expect(page.getByRole('link', { name: /Programming/ })).toBeVisible()
})

test('a drill does not count towards the day the streak is built from', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, deck())

  await pickCollections(page)
  await reveal(page)
  await page.getByRole('button', { name: 'Good' }).click()
  await expect(page.getByTestId('unsaved-count')).toBeHidden()

  // `daily_activity` counts drills separately so cramming cannot sustain a
  // streak (FR-040). The view is the definition; this checks the drill landed
  // on the drill side of it.
  const reviews = await reviewsFor(learner.subjects[0].cards[0].cardId)
  expect(reviews.map((review) => review.mode)).toEqual(['drill'])
})
