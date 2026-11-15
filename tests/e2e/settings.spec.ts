/**
 * T046 — the settings screen.
 *
 * The gap this closes is specific: before it, an exam date could be set when
 * an import created the subject and never changed afterwards without SQL.
 * The spec leaves COMP0070 and COMP0178 undated until May is published, so
 * "set a date on a subject that already exists" is the case that matters most.
 */

import { expect, test } from '@playwright/test'
import { cardFlags, closeDb, examDateFor, signedInLearner, timezoneFor } from './helpers/learner'

const CARD = { question: 'A question', answer: 'An answer' }

test.afterAll(async () => {
  await closeDb()
})

test('an exam date can be set on a subject that already exists', async ({ page, context }) => {
  const learner = await signedInLearner(context, [
    { name: 'Algorithmics', examDate: null, cards: [CARD] },
  ])

  expect(await examDateFor(learner.id, 'Algorithmics')).toBeNull()

  await page.goto('/settings')
  await page.getByLabel('Exam date for Algorithmics').fill('2027-05-12')
  await page.getByTestId('subject-Algorithmics').getByRole('button', { name: 'Save' }).click()

  await expect(page.getByTestId('subject-Algorithmics').getByTestId('saved')).toBeVisible()
  expect(await examDateFor(learner.id, 'Algorithmics')).toBe('2027-05-12')
})

test('an exam date can be changed and cleared', async ({ page, context }) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: '2026-12-14', cards: [CARD] },
  ])

  await page.goto('/settings')

  await page.getByLabel('Exam date for Programming').fill('2026-12-15')
  await page.getByTestId('subject-Programming').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByTestId('subject-Programming').getByTestId('saved')).toBeVisible()
  expect(await examDateFor(learner.id, 'Programming')).toBe('2026-12-15')

  // Not the "Saved" badge here — it is still showing from the save above, so
  // it would pass before the clear had happened. The button disappearing is
  // the signal, and it also proves the server component re-read the row.
  const clear = page.getByTestId('subject-Programming').getByRole('button', { name: 'Clear' })
  await clear.click()
  await expect(clear).toBeHidden()
  expect(await examDateFor(learner.id, 'Programming')).toBeNull()
})

test('the timezone can be changed, and is stored for a learner who had no row', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: null, cards: [CARD] },
  ])

  await page.goto('/settings')
  await page.getByTestId('timezone').getByLabel('Timezone').selectOption('Europe/Berlin')
  await page.getByTestId('timezone').getByRole('button', { name: 'Save' }).click()

  await expect(page.getByTestId('timezone').getByTestId('saved')).toBeVisible()
  expect(await timezoneFor(learner.id)).toBe('Europe/Berlin')
})

test('a suspended card is listed and can be put back in the queue', async ({ page, context }) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: '2026-12-14',
      cards: [
        { question: 'Set aside question', answer: 'A', suspended: true },
        { question: 'Ordinary question', answer: 'B' },
      ],
    },
  ])
  const suspended = learner.subjects[0].cards[0]

  // Not in the session while suspended.
  await page.goto('/study')
  await expect(page.getByText('1 of 1')).toBeVisible()
  await expect(page.getByText('Ordinary question')).toBeVisible()

  await page.goto('/settings')
  const card = page.getByTestId('set-aside-card').filter({ hasText: 'Set aside question' })
  await expect(card).toBeVisible()
  await card.getByRole('button', { name: 'Put back in the queue' }).click()
  // The row leaves the list: it is no longer suspended or flagged, so it is
  // no longer a card that has been set aside. That is the confirmation.
  await expect(card).toBeHidden()

  expect(await cardFlags(suspended.cardId)).toEqual({ suspended: false, flagged: false })

  // And back it comes.
  await page.goto('/study')
  await expect(page.getByText('1 of 2')).toBeVisible()
})

test('a flag can be cleared without touching suspension', async ({ page, context }) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: '2026-12-14',
      cards: [{ question: 'Flagged question', answer: 'A', flagged: true, suspended: true }],
    },
  ])
  const card = learner.subjects[0].cards[0]

  await page.goto('/settings')
  const row = page.getByTestId('set-aside-card').filter({ hasText: 'Flagged question' })
  const clearFlag = row.getByRole('button', { name: 'Clear the flag' })
  await clearFlag.click()
  // Still suspended, so the row stays — only the flag button goes.
  await expect(clearFlag).toBeHidden()
  await expect(row).toBeVisible()

  // Setting one flag must never silently rewrite the other.
  expect(await cardFlags(card.cardId)).toEqual({ suspended: true, flagged: false })
})

test('a deck with nothing set aside says so', async ({ page, context }) => {
  await signedInLearner(context, [{ name: 'Programming', examDate: '2026-12-14', cards: [CARD] }])

  await page.goto('/settings')

  await expect(page.getByTestId('none-set-aside')).toBeVisible()
  await expect(page.getByTestId('set-aside-card')).toHaveCount(0)
})
