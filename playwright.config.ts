import { defineConfig, devices } from '@playwright/test'
import { localStack } from './tests/e2e/helpers/local-stack'

/**
 * The end-to-end suite runs the application against the local Supabase stack,
 * never the hosted project. Two things enforce that:
 *
 *   - the dev server is started with the local URL and key in its environment,
 *     and `process.env` is first in Next's env load order, so `.env.local`
 *     cannot put the hosted project back;
 *   - it listens on its own port and `reuseExistingServer` is off, so a
 *     `pnpm dev` already running against the hosted project is never adopted
 *     by a test run. That mistake would be silent and would write real data.
 *
 * One test at a time. Since spec 022 there is one deck for everybody: subject
 * names are unique across it and the entry screen counts every card in it, so
 * a fixture cannot write its subjects beside another test's and then assert on
 * a total. `seedDeck` empties the deck before writing, which two tests at once
 * would do to each other mid-assertion. The suite is a couple of minutes
 * either way, and a shared fixture that is honest about being shared is worth
 * more than the parallelism.
 */
const E2E_PORT = 3100
const stack = localStack()

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: process.env.NEXT_PUBLIC_SITE_URL ?? `http://localhost:${E2E_PORT}`,
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    // Short sessions happen one-handed on a phone, so the mobile viewport
    // is a first-class target, not an afterthought.
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: {
    command: `pnpm exec next dev --port ${E2E_PORT}`,
    url: `http://localhost:${E2E_PORT}`,
    reuseExistingServer: false,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: stack.apiUrl,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: stack.anonKey,
    },
  },
})
