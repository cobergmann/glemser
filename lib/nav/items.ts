/**
 * The navigation model (Principle II, FR-032).
 *
 * The application installs to a home screen and opens with no browser chrome
 * (FR-037), which means the back button is not on the screen: leaving a page
 * is an edge swipe or nothing. In a session that read as a trap — a card, four
 * grades, and no way out that anyone would find. FR-032 already says a session
 * may be abandoned, and grades are persisted as they are given (FR-013), so
 * the behaviour was there and only the control was missing.
 *
 * So: one bar, every top-level destination in it, on every signed-in screen
 * including a session. Pure here and rendered in components/NavBar.tsx,
 * because which item is current is the only logic worth testing and it should
 * not need a browser to test it.
 *
 * There is deliberately no Study item. The entry screen is what says whether
 * a session is worth starting, and a nav link straight into a card would skip
 * the due count — the same reason `start_url` is `/` and not `/study`
 * (app/manifest.ts). Study is one tap from Home, which is in the bar.
 */

export type NavItem = {
  href: string
  label: string
}

/**
 * Every page a learner can reach on purpose, in the order they are met: the
 * day's work, how it is going, cramming, feeding the deck, the dates it all
 * hangs on. Five fits one row at 375px, which is the narrowest phone worth
 * caring about; a sixth would not, and nothing here is worth a menu.
 */
export const NAV_ITEMS: readonly NavItem[] = [
  { href: '/', label: 'Home' },
  { href: '/readiness', label: 'Readiness' },
  { href: '/study/drill', label: 'Drill' },
  { href: '/import', label: 'Import' },
  { href: '/settings', label: 'Settings' },
]

/**
 * Pages that carry no navigation.
 *
 * Sign-in has nowhere to go: every link in the bar would bounce straight back
 * to it. Offline has nowhere to go either — a navigation is the one thing the
 * service worker never serves from a cache, so a bar full of links that all
 * fail would be a lie about what this device can do right now.
 */
const WITHOUT_NAV: readonly string[] = ['/sign-in', '/offline', '/auth']

export function showsNav(pathname: string): boolean {
  return !WITHOUT_NAV.some((path) => pathname === path || pathname.startsWith(`${path}/`))
}

/** Items only a deck curator has any use for (FR-092, spec 022). */
const CURATOR_ONLY: readonly string[] = ['/import']

/**
 * The bar for this learner.
 *
 * Import writes the shared deck, so only a curator can do anything there
 * (FR-090). Leaving the link in for everyone else would put a locked door in
 * the one bar every screen carries; the page behind it still explains itself
 * to anyone who arrives by URL, because this is presentation and not the
 * enforcement.
 */
export function navItemsFor({ curator }: { curator: boolean }): readonly NavItem[] {
  if (curator) return NAV_ITEMS
  return NAV_ITEMS.filter((item) => !CURATOR_ONLY.includes(item.href))
}

/**
 * Whether an item is the page being looked at.
 *
 * A section marks its own subpages — `/readiness/comp0066` is still Readiness
 * — so the bar agrees with where the learner thinks they are. Home is exact,
 * or it would be current everywhere. `/study` itself matches nothing, which
 * is correct: a session is not a destination in the bar.
 */
export function isCurrent(href: string, pathname: string): boolean {
  if (href === '/') return pathname === '/'
  return pathname === href || pathname.startsWith(`${href}/`)
}
