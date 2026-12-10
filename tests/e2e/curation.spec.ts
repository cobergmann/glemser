/**
 * One deck, several learners (User Stories 2 and 4, FR-085 to FR-093).
 *
 * Two claims are worth making end to end rather than against the database
 * alone, because they are claims about what a second person actually sees.
 *
 * The first is that the deck is shared and the progress is not: a newcomer is
 * offered every card that exists, including one the curator has set aside, and
 * carries none of the curator's history.
 *
 * The second is that a learner who does not maintain the deck is told so
 * rather than shown controls that fail. The database refuses them either way —
 * `tests/db/rls.test.ts` is where that is proved — so what is left here is the
 * sentence they read instead.
 */

import { expect, test } from '@playwright/test'
import {
  cardFlags,
  closeDb,
  examDateFor,
  signedInLearner,
  signedInNewcomer,
} from './helpers/learner'

test.afterAll(async () => {
  await closeDb()
})

const DECK = [
  {
    name: 'Programming',
    examDate: '2026-12-14',
    cards: [
      { question: 'What does a base case do?', answer: 'Stops the recursion.' },
      { question: 'What is a stack frame?', answer: 'One call in progress.', suspended: true },
      { question: 'What is tail recursion?', answer: 'A call in final position.' },
    ],
  },
]

test('a newcomer is offered the whole deck, set-aside cards included', async ({
  page,
  context,
  browser,
}) => {
  const curator = await signedInLearner(context, DECK)
  const card = curator.subjects[0].cards[1]

  // The curator has set one card aside, so two of the three are theirs to do.
  // Counted per subject now: a session is a subject (FR-136), so the entry
  // screen has no single total to show.
  await page.goto('/')
  await expect(page.getByTestId('subject-stack')).toHaveText('2 cards in today’s stack')

  const other = await browser.newContext()
  const newcomerPage = await other.newPage()
  const newcomer = await signedInNewcomer(other)

  // All three for the newcomer: a suspension is the curator's own, and a card
  // imported before this account existed is simply unseen by it (FR-086,
  // FR-087).
  await newcomerPage.goto('/')
  await expect(newcomerPage.getByTestId('subject-stack')).toHaveText('3 cards in today’s stack')

  expect(await cardFlags(card.cardId, curator.id)).toEqual({ suspended: true, flagged: false })
  expect(await cardFlags(card.cardId, newcomer.id)).toEqual({ suspended: false, flagged: false })

  await other.close()
})

test('a learner who does not maintain the deck is told so', async ({ context, browser }) => {
  await signedInLearner(context, DECK)

  const other = await browser.newContext()
  const page = await other.newPage()
  await signedInNewcomer(other)

  // T126: the bar leaves out the one screen they can do nothing on, so the
  // only way here is a bookmark or a typed URL.
  await page.goto('/')
  const nav = page.getByRole('navigation', { name: 'Main' })
  await expect(nav.getByRole('link', { name: 'Home' })).toBeVisible()
  await expect(nav.getByRole('link', { name: 'Import' })).toHaveCount(0)

  // FR-092: arriving anyway explains itself rather than failing.
  await page.goto('/import')
  await expect(page.getByTestId('not-curator')).toBeVisible()
  await expect(page.getByLabel(/week.s CSV/)).toHaveCount(0)

  await other.close()
})

test('an exam date is shared, and only the curator can move it', async ({ context, browser }) => {
  await signedInLearner(context, DECK)

  const other = await browser.newContext()
  const page = await other.newPage()
  await signedInNewcomer(other)

  // FR-093: one date for everyone, so the screen shows it and says whose it
  // is to change rather than offering a field that would be refused.
  await page.goto('/settings')
  await expect(page.getByTestId('exam-dates-read-only')).toBeVisible()
  await expect(page.getByTestId('subject-Programming')).toContainText('2026-12-14')
  await expect(page.getByLabel('Exam date for Programming')).toHaveCount(0)

  expect(await examDateFor('Programming')).toBe('2026-12-14')

  await other.close()
})
