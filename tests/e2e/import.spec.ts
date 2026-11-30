/**
 * T036 — User Story 2 end to end.
 *
 * The deck must keep up with the course, and an import that damaged history
 * would destroy the product. So the assertions are about what did *not*
 * happen as much as what did: a second import of the same file must add
 * nothing, and a malformed header must leave the deck exactly as it was.
 */

import { expect, test } from '@playwright/test'
import { cardCount, cardStateCount, closeDb, examDateFor, signedInLearner } from './helpers/learner'

const HEADER = 'id,subject,chapter,question,answer'

function csv(rows: string[]): string {
  return [HEADER, ...rows].join('\n')
}

/** A file whose answer contains commas inside quotes, as the real deck does. */
const WEEK_ONE = csv([
  '101,Programming,Recursion,What is a base case?,"The case that returns without recursing, ending the chain."',
  '102,Programming,Recursion,What is tail recursion?,A call in tail position that needs no frame of its own.',
  '103,Databases,Normalisation,What is 3NF?,"No transitive dependencies, so no non-key attribute depends on another."',
])

async function upload(page: import('@playwright/test').Page, name: string, body: string) {
  // The label renders with a typographic apostrophe, so the match is loose
  // about which apostrophe it is rather than depending on the entity.
  await page.getByLabel(/week.s CSV/).setInputFiles({
    name,
    mimeType: 'text/csv',
    buffer: Buffer.from(body, 'utf8'),
  })
  await page.getByRole('button', { name: 'Import' }).click()
}

test.afterAll(async () => {
  await closeDb()
})

test('scenario 1: a fresh file adds every row and says how many', async ({ page, context }) => {
  const learner = await signedInLearner(context, [])

  await page.goto('/import')
  await upload(page, 'week-one.csv', WEEK_ONE)

  await expect(page.getByTestId('added')).toHaveText('3 cards added')
  await expect(page.getByTestId('skipped')).toHaveText('0 cards were already in the deck')
  await expect(page.getByTestId('rejected')).toHaveText('0 rows rejected')

  expect(await cardCount(learner.id)).toBe(3)
  // Every card has a scheduling state, or it could never be graded.
  expect(await cardStateCount(learner.id)).toBe(3)
})

test('scenario 2: importing the same file again changes nothing (SC-006)', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [])

  await page.goto('/import')
  await upload(page, 'week-one.csv', WEEK_ONE)
  await expect(page.getByTestId('added')).toHaveText('3 cards added')

  await page.goto('/import')
  await upload(page, 'week-one.csv', WEEK_ONE)

  await expect(page.getByTestId('added')).toHaveText('0 cards added')
  await expect(page.getByTestId('skipped')).toHaveText('3 cards were already in the deck')

  expect(await cardCount(learner.id)).toBe(3)
})

test('scenario 3: a bad row is rejected and reported, the rest are imported', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [])

  await page.goto('/import')
  await upload(
    page,
    'mixed.csv',
    csv([
      '201,Programming,Loops,What is an invariant?,Something true before and after each pass.',
      '202,Programming,Loops,,An answer with no question.',
      '203,Programming,Loops,A question with no answer.,',
      '201,Programming,Loops,A duplicate id within one file.,Rejected.',
    ]),
  )

  await expect(page.getByTestId('added')).toHaveText('1 card added')
  await expect(page.getByTestId('rejected')).toHaveText('3 rows rejected')

  // Reported against the id, so the learner can find the row in the file.
  await expect(page.getByText('id 202')).toBeVisible()
  await expect(page.getByText(/duplicate id 201/)).toBeVisible()

  expect(await cardCount(learner.id)).toBe(1)
})

test('scenario 4: a malformed header rejects the whole file', async ({ page, context }) => {
  const learner = await signedInLearner(context, [])

  await page.goto('/import')
  await upload(
    page,
    'wrong-header.csv',
    ['id,topic,chapter,question,answer', '301,Programming,Loops,A question,An answer.'].join('\n'),
  )

  await expect(page.getByTestId('whole-file-rejection')).toContainText(
    'The header must be exactly "id,subject,chapter,question,answer"',
  )

  // Nothing applied, not even the valid-looking row.
  expect(await cardCount(learner.id)).toBe(0)
})

test('a file with no id column is imported, and importing it twice adds nothing', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [])

  // No ids anywhere in the file: the application supplies them.
  const body = [
    'subject,chapter,question,answer',
    'Programming,Recursion,What is a base case?,"The case that returns without recursing, ending the chain."',
    'Programming,Recursion,What is tail recursion?,A call in tail position that needs no frame of its own.',
    'Databases,Normalisation,What is 3NF?,"No transitive dependencies, so no non-key attribute depends on another."',
  ].join('\n')

  await page.goto('/import')
  await upload(page, 'flashcards.csv', body)

  await expect(page.getByTestId('added')).toHaveText('3 cards added')
  await expect(page.getByTestId('rejected')).toHaveText('0 rows rejected')
  // The learner is told the ids were derived, and what that costs them.
  await expect(page.getByTestId('derived-ids')).toContainText('3 cards had no id')
  expect(await cardCount(learner.id)).toBe(3)
  expect(await cardStateCount(learner.id)).toBe(3)

  // The guarantee the derivation exists for: a second import is a no-op, even
  // though the file never said which card was which (FR-003, SC-006).
  await page.goto('/import')
  await upload(page, 'flashcards.csv', body)

  await expect(page.getByTestId('added')).toHaveText('0 cards added')
  await expect(page.getByTestId('skipped')).toHaveText('3 cards were already in the deck')
  expect(await cardCount(learner.id)).toBe(3)
})

test('scenario 5: a new subject prompts for its exam date (FR-021)', async ({ page, context }) => {
  const learner = await signedInLearner(context, [])

  await page.goto('/import')
  await upload(page, 'week-one.csv', WEEK_ONE)

  const prompt = page.getByTestId('new-subjects')
  await expect(prompt).toBeVisible()
  await expect(prompt.getByText('Programming')).toBeVisible()
  await expect(prompt.getByText('Databases')).toBeVisible()

  expect(await examDateFor(learner.id, 'Programming')).toBeNull()

  await prompt.getByLabel('Exam date for Programming').fill('2026-12-14')
  await prompt
    .locator('form')
    .filter({ hasText: 'Programming' })
    .getByRole('button', { name: 'Save' })
    .click()

  await expect(
    prompt
      .locator('form')
      .filter({ hasText: 'Programming' })
      .getByRole('button', { name: 'Saved' }),
  ).toBeVisible()

  expect(await examDateFor(learner.id, 'Programming')).toBe('2026-12-14')
  // Only the subject that was saved.
  expect(await examDateFor(learner.id, 'Databases')).toBeNull()
})

test('an import into a deck with history leaves that history alone', async ({ page, context }) => {
  const learner = await signedInLearner(context, [
    {
      name: 'Programming',
      examDate: '2026-12-14',
      cards: [{ question: 'Existing question', answer: 'Existing answer', lastGrade: 3 }],
    },
  ])

  const before = await cardCount(learner.id)

  await page.goto('/import')
  await upload(page, 'week-one.csv', WEEK_ONE)

  await expect(page.getByTestId('added')).toHaveText('3 cards added')
  expect(await cardCount(learner.id)).toBe(before + 3)

  // The subject already existed with a date, so it is not offered again.
  await expect(page.getByTestId('new-subjects')).toContainText('Databases')
  await expect(page.getByTestId('new-subjects')).not.toContainText('Programming')
  expect(await examDateFor(learner.id, 'Programming')).toBe('2026-12-14')
})
