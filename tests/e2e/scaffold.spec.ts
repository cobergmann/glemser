import { expect, test } from '@playwright/test'

// Placeholder proving the end-to-end harness reaches the app.
// Replaced by the real study journey in T026.
test('the app responds', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Glemser' })).toBeVisible()
})
