/**
 * The navigation bar.
 *
 * The bug it fixes is one of discoverability rather than capability: a session
 * could always be abandoned (FR-032) and the grades already given were already
 * safe (FR-013), but installed to a home screen there is no browser chrome and
 * so no visible way out of a card — only an edge swipe, which nobody has to
 * know about. These tests are about that: that there is a control, that it is
 * on every screen a signed-in learner can reach, that it is not on the two
 * where it would lie, and that leaving by it does not cost a grade.
 */

import { expect, test } from '@playwright/test'
import { closeDb, reviewCount, signedInLearner } from './helpers/learner'
import { NAV_ITEMS } from '@/lib/nav/items'

const CARDS = [
  { question: 'Nav one', answer: 'Answer one' },
  { question: 'Nav two', answer: 'Answer two' },
]

const DECK = [{ name: 'Programming', examDate: null, cards: CARDS }]

test.afterAll(async () => {
  await closeDb()
})

test('a session can be left by a button, not only by a swipe', async ({ page, context }) => {
  const learner = await signedInLearner(context, DECK)

  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await expect(page.getByText('Nav one')).toBeVisible()

  const nav = page.getByRole('navigation', { name: 'Main' })
  await expect(nav).toBeVisible()

  await nav.getByRole('link', { name: 'Home' }).click()

  await expect(page).toHaveURL('/')
  await expect(page.getByTestId('subject-link')).toBeVisible()
})

test('the bar is on every screen a signed-in learner can reach', async ({ page, context }) => {
  const learner = await signedInLearner(context, DECK)

  // A session is a subject now, so there is one study route and it is scoped
  // (FR-136). `/study` and `/study/drill` are both gone.
  for (const path of [
    '/',
    `/study/${learner.subjects[0].subjectId}`,
    '/readiness',
    '/import',
    '/settings',
  ]) {
    await page.goto(path)
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible()
  }
})

test('settings and import are no longer dead ends', async ({ page, context }) => {
  await signedInLearner(context, DECK)

  // Both screens had no link out of them at all before this change: the only
  // way back was the browser's own button, which an installed app does not
  // have.
  for (const path of ['/settings', '/import']) {
    await page.goto(path)
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click()
    await expect(page).toHaveURL('/')
  }
})

test('the bar says which page is being looked at', async ({ page, context }) => {
  await signedInLearner(context, DECK)

  const nav = page.getByRole('navigation', { name: 'Main' })

  await page.goto('/settings')
  await expect(nav.getByRole('link', { name: 'Settings' })).toHaveAttribute('aria-current', 'page')
  await expect(nav.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current', 'page')

  // A subject page is still Readiness, so the bar agrees with where the
  // learner thinks they are.
  await page.goto('/readiness')
  const subject = page.getByRole('link', { name: /Programming/ }).first()
  await subject.click()
  await expect(nav.getByRole('link', { name: 'Readiness' })).toHaveAttribute('aria-current', 'page')
})

test('the bar is absent where every link in it would fail', async ({ page }) => {
  // Signed out. Each of these is reachable without a session, and from
  // neither of them does the bar lead anywhere: sign-in would bounce every
  // link straight back, and offline is served from a cache the service worker
  // never fills with navigations.
  await page.goto('/sign-in')
  await expect(page.getByTestId('sign-in-form')).toBeVisible()
  await expect(page.getByTestId('main-nav')).toHaveCount(0)

  await page.goto('/offline')
  await expect(page.getByText('No connection')).toBeVisible()
  await expect(page.getByTestId('main-nav')).toHaveCount(0)
})

test('a grade given before an unflushed exit still lands', async ({ page, context }) => {
  const learner = await signedInLearner(context, DECK)

  // One failed flush and then no further trigger: no reconnection, no new
  // grade. Nothing but leaving the session can save this grade, and leaving
  // by the bar is a client-side transition, which fires neither pagehide nor
  // visibilitychange.
  let blockOnce = true
  await page.route('**/api/grades', async (route) => {
    if (blockOnce) {
      blockOnce = false
      await route.abort()
      return
    }
    await route.continue()
  })

  await page.goto(`/study/${learner.subjects[0].subjectId}`)
  await page.getByRole('button', { name: 'Show answer' }).click()
  await page.getByRole('button', { name: 'Good' }).click()

  await expect(page.getByTestId('unsaved-count')).toHaveText('1 grade not yet saved')
  expect(await reviewCount(learner.id)).toBe(0)

  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Home' }).click()

  await expect.poll(async () => reviewCount(learner.id), { timeout: 15_000 }).toBe(1)
})

test('the bar works installed: in scope, inside the safe area, thumb-sized', async ({
  page,
  context,
}) => {
  const learner = await signedInLearner(context, DECK)
  await page.goto(`/study/${learner.subjects[0].subjectId}`)

  // `env(safe-area-inset-*)` is zero unless the viewport covers the whole
  // screen, and iOS draws a standalone window's status bar over the page.
  // Without this the top row of the bar sits under the clock, and the grade
  // bar's own bottom inset does nothing either.
  const viewport = page.locator('meta[name="viewport"]')
  await expect(viewport).toHaveAttribute('content', /viewport-fit=cover/)

  const manifest = await page.request.get('/manifest.webmanifest')
  const { scope } = (await manifest.json()) as { scope: string }

  const nav = page.getByRole('navigation', { name: 'Main' })
  for (const item of NAV_ITEMS) {
    // A destination outside the manifest's scope would hand the learner back
    // to a browser tab, which is the opposite of a way around the app.
    expect(item.href.startsWith(scope)).toBe(true)

    const link = nav.getByRole('link', { name: item.label })
    const box = await link.boundingBox()
    // Comfortably past the 44px both platforms ask for.
    expect(box?.height ?? 0).toBeGreaterThanOrEqual(44)
  }

  // All of them fit the narrowest phone worth caring about, with nothing to
  // scroll sideways for.
  await page.setViewportSize({ width: 375, height: 667 })
  await expect(nav.getByRole('link', { name: 'Settings' })).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBe(0)
})
