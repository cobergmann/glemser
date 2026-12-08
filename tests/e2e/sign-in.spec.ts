/**
 * T132 — signing in (User Story 1, FR-080 to FR-083).
 *
 * This is the one suite that drives the sign-in screen itself, and it is new
 * because it could not exist before: the screen offered Google, and Playwright
 * cannot drive Google. Every other suite is handed a session by
 * `helpers/learner.ts`, which is faster and keeps a change to this screen from
 * failing all of them.
 *
 * What is worth proving here is the whole of the handover spec 022 is for:
 * someone is given an address and a password, types them in, and is in — with
 * no provider to choose, no mail to wait for, and no form that would create an
 * account for anyone who found the URL.
 */

import { expect, test } from '@playwright/test'
import { closeDb, newAccount, timezoneFor } from './helpers/learner'

test.afterAll(async () => {
  await closeDb()
})

async function submit(
  page: import('@playwright/test').Page,
  email: string,
  password: string,
): Promise<void> {
  await page.getByLabel('Email address').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in' }).click()
}

test('an address and a password are enough to be in', async ({ page }) => {
  const account = await newAccount()

  // Nothing has been written for this account yet: it was created in the
  // dashboard's place and has never opened the application.
  expect(await timezoneFor(account.id)).toBeNull()

  await page.goto('/sign-in')
  await submit(page, account.email, account.password)

  // The entry screen, in one submission (SC-019).
  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible()

  // FR-083: the day boundary is defined for them from this first page, so the
  // streak and the daily target have a timezone to count in.
  expect(await timezoneFor(account.id)).toBe('Europe/London')
})

test('a wrong password and an unknown address are answered the same way', async ({ page }) => {
  const account = await newAccount()

  await page.goto('/sign-in')
  await submit(page, account.email, 'not the password')

  const error = page.getByTestId('sign-in-error')
  await expect(error).toBeVisible()
  const wrongPassword = await error.textContent()
  await expect(page).toHaveURL(/\/sign-in/)

  // FR-082: which of the two it was is exactly what someone working through a
  // list of addresses wants to know, and no learner needs to be told.
  await page.goto('/sign-in')
  await submit(page, 'nobody-at-all@example.test', 'not the password')
  await expect(error).toBeVisible()
  expect(await error.textContent()).toBe(wrongPassword)
})

test('signing in lands on the page that was asked for', async ({ page }) => {
  const account = await newAccount()

  // Signed out, so the proxy redirects before the page renders and carries
  // where it was going.
  await page.goto('/settings')
  await expect(page).toHaveURL(/\/sign-in\?next=%2Fsettings/)

  await submit(page, account.email, account.password)
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
})

test('there is no way to make an account from the screen', async ({ page }) => {
  await page.goto('/sign-in')

  // FR-081: accounts are created out of band and handed over. A form here
  // would hand the shared deck to anyone who found the URL.
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await expect(page.getByRole('link', { name: /sign up|create|register|forgot/i })).toHaveCount(0)
  await expect(page.getByRole('button', { name: /sign up|create|register|forgot/i })).toHaveCount(0)
})
