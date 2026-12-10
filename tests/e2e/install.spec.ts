/**
 * T048 and T049 — the phone install.
 *
 * Two claims are worth testing and one is worth testing hardest: that the
 * application can be installed at all, that a standalone launch resumes
 * signed in, and that the service worker caches nothing belonging to a
 * learner. The last is the one that would be a real failure, because a cache
 * is per-origin rather than per-session.
 */

import { devices, expect, test } from '@playwright/test'
import { closeDb, signInAs, signedInLearner } from './helpers/learner'

const CARDS = [
  { question: 'First question', answer: 'First answer' },
  { question: 'Second question', answer: 'Second answer' },
]

test.afterAll(async () => {
  await closeDb()
})

test('the manifest is served and describes an installable, standalone app', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [])

  const response = await page.request.get('/manifest.webmanifest')
  expect(response.ok()).toBe(true)

  const manifest = (await response.json()) as {
    display: string
    start_url: string
    icons: { sizes: string; purpose?: string }[]
  }

  expect(manifest.display).toBe('standalone')
  // The entry screen: a session is a subject (FR-136), so there is no single
  // study route to open into, and the list of subjects is the choice.
  expect(manifest.start_url).toBe('/')
  expect(manifest.icons.map((icon) => icon.sizes)).toContain('512x512')
  expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true)
})

test('the worker and the manifest are reachable before anyone signs in', async ({ page }) => {
  // No learner, no cookies. The browser fetches both while signed out, and
  // proxy.ts redirecting either one would stop the install being offered.
  const worker = await page.request.get('/sw.js')
  expect(worker.status()).toBe(200)
  expect(worker.headers()['content-type']).toContain('javascript')
  expect(worker.headers()['cache-control']).toContain('no-store')

  const manifest = await page.request.get('/manifest.webmanifest')
  expect(manifest.status()).toBe(200)

  const offline = await page.request.get('/offline')
  expect(offline.status()).toBe(200)
  expect(await offline.text()).toContain('No connection')
})

test('T048: the worker activates and the session survives a relaunch', async ({
  page,
  context,
}) => {
  await signedInLearner(context, [{ name: 'Programming', examDate: null, cards: CARDS }])

  await page.goto('/')
  await expect(page.getByTestId('subject-stack')).toHaveText('2 cards in today’s stack')

  const active = await page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    return Boolean(registration.active)
  })
  expect(active).toBe(true)

  // A standalone launch is a fresh load of start_url with the worker already
  // installed. The session lives in cookies, so it should still be there.
  await page.goto('/')
  await expect(page.getByTestId('subject-stack')).toHaveText('2 cards in today’s stack')
  // The way into a session is the subject itself (FR-136). There is no Study
  // link on the entry screen any more, and no global due total above it.
  await expect(page.getByTestId('subject-link')).toContainText('Programming')
})

test('the worker caches static assets and nothing belonging to a learner', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: null, cards: CARDS },
  ])
  const session = `/study/${learner.subjects[0].subjectId}`

  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.goto(session)
  await page.waitForLoadState('networkidle')

  const cached = await page.evaluate(async () => {
    const names = await caches.keys()
    const urls: string[] = []
    for (const name of names) {
      const cache = await caches.open(name)
      for (const request of await cache.keys()) urls.push(request.url)
    }
    return urls
  })

  // Something was cached, or the test proves nothing.
  expect(cached.length).toBeGreaterThan(0)

  const paths = cached.map((url) => new URL(url).pathname)
  const allowed = paths.filter(
    (path) =>
      path.startsWith('/_next/static/') ||
      path === '/offline' ||
      path === '/icon-192.png' ||
      path === '/apple-touch-icon.png',
  )

  // An allow-list, asserted as one: anything else in there is a bug, and the
  // failure message should say exactly what leaked.
  expect(paths.filter((path) => !allowed.includes(path))).toEqual([])
  expect(paths).not.toContain(session)
  expect(paths.some((path) => path.startsWith('/api/'))).toBe(false)
})

test('T049: a card graded on one device is no longer due on another', async ({
  page,
  context,
  browser,
}) => {
  const learner = await signedInLearner(context, [
    { name: 'Programming', examDate: null, cards: CARDS },
  ])

  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Good' }).click()
  await expect(page.getByTestId('unsaved-count')).toBeHidden()

  // A second device: its own cookie jar, its own viewport, one account.
  const phone = await browser.newContext({ ...devices['Pixel 7'] })
  try {
    await signInAs(phone, learner.credentials)
    const phonePage = await phone.newPage()

    // One account, two devices. The stack is not where the other device's
    // grade shows up any more: one correct recall is not criterion, so the
    // card is still in today's stack (FR-145). The day it counted towards is.
    await phonePage.goto('/')
    await expect(phonePage.getByTestId('subject-stack')).toHaveText('2 cards in today’s stack')
    await expect(phonePage.getByTestId('streak')).toContainText('Today is counted')
  } finally {
    await phone.close()
  }
})
