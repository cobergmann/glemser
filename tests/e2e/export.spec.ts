/**
 * T060 — export (FR-038, User Story 6's close-out).
 *
 * The thing worth testing end to end is not the shape of the JSON, which
 * `tests/unit/export.test.ts` pins down, but that the route returns the signed
 * in learner's whole deck and history as a download, and nobody else's.
 */

import { expect, test } from '@playwright/test'
import { closeDb, signInAs, signedInLearner } from './helpers/learner'
import { localDay } from '@/lib/day'

test.afterAll(async () => {
  await closeDb()
})

const DECK = [
  {
    name: 'Programming',
    examDate: '2026-12-14',
    cards: [
      { question: 'What does a base case do?', answer: 'Stops the recursion.', covered: true },
      { question: 'What is a stack frame?', answer: 'One call in progress.', suspended: true },
    ],
  },
  {
    name: 'Databases',
    examDate: null,
    cards: [{ question: 'What is 3NF?', answer: 'No transitive dependencies.' }],
  },
]

test('the export carries every card and its review history', async ({ page, context }) => {
  await signedInLearner(context, DECK)

  const response = await page.request.get('/api/export')
  expect(response.status()).toBe(200)
  expect(response.headers()['content-type']).toContain('application/json')

  // A download, named for the learner's own day, and never cached in between.
  const today = localDay(new Date(), 'Europe/London')
  expect(response.headers()['content-disposition']).toBe(
    `attachment; filename="glemser-export-${today}.json"`,
  )
  expect(response.headers()['cache-control']).toContain('no-store')

  const file = await response.json()

  expect(file.format).toBe('glemser-export')
  expect(file.timeZone).toBe('Europe/London')
  expect(file.counts.cards).toBe(3)
  expect(file.unmatchedReviews).toEqual([])
  expect(file.subjects).toEqual([
    { name: 'Databases', examDate: null },
    { name: 'Programming', examDate: '2026-12-14' },
  ])

  const base = file.cards.find(
    (card: { question: string }) => card.question === 'What does a base case do?',
  )
  expect(base).toBeDefined()
  expect(base.subject).toBe('Programming')
  expect(base.chapter).toBe('Chapter one')
  expect(base.answer).toBe('Stops the recursion.')
  expect(base.schedule).not.toBeNull()
  // The fixture's `covered` card has one scheduled review at Good.
  expect(base.reviews).toHaveLength(1)
  expect(base.reviews[0].mode).toBe('scheduled')
  expect(base.reviews[0].grade).toBe(3)

  // A suspended card is still the learner's, and still exported.
  const suspended = file.cards.find((card: { suspended: boolean }) => card.suspended)
  expect(suspended.question).toBe('What is a stack frame?')
  expect(suspended.reviews).toEqual([])
})

test('the export holds one learner and not the other', async ({ page, context, browser }) => {
  await signedInLearner(context, DECK)

  const other = await browser.newContext()
  const otherLearner = await signedInLearner(other, [
    {
      name: 'Algorithmics',
      examDate: null,
      cards: [{ question: 'Someone else card', answer: 'Not mine.' }],
    },
  ])

  const mine = await (await page.request.get('/api/export')).json()
  expect(mine.cards.map((card: { question: string }) => card.question)).not.toContain(
    'Someone else card',
  )
  expect(mine.subjects.map((subject: { name: string }) => subject.name)).not.toContain(
    'Algorithmics',
  )

  const theirPage = await other.newPage()
  const theirs = await (await theirPage.request.get('/api/export')).json()
  expect(theirs.counts.cards).toBe(1)
  expect(theirs.cards[0].question).toBe('Someone else card')

  // The same account on a second device exports the same deck.
  const secondDevice = await browser.newContext()
  await signInAs(secondDevice, otherLearner.credentials)
  const secondPage = await secondDevice.newPage()
  const again = await (await secondPage.request.get('/api/export')).json()
  expect(again.counts.cards).toBe(1)

  await other.close()
  await secondDevice.close()
})

test('a request with no session is refused rather than redirected', async ({ request }) => {
  // A redirect to the sign-in screen would be saved as the download.
  const response = await request.get('/api/export')
  expect(response.status()).toBe(401)
  expect(await response.json()).toEqual({ error: 'Not signed in' })
})

test('settings offers the export as a download', async ({ page, context }) => {
  await signedInLearner(context, DECK)

  await page.goto('/settings')
  const link = page.getByTestId('export-link')
  await expect(link).toBeVisible()

  const download = page.waitForEvent('download')
  await link.click()
  const today = localDay(new Date(), 'Europe/London')
  expect((await download).suggestedFilename()).toBe(`glemser-export-${today}.json`)
})
