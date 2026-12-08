'use client'

/**
 * The navigation bar.
 *
 * At the top rather than the bottom, which on a phone is the unusual choice.
 * The bottom belongs to the grade bar: it is fixed there so a long answer
 * cannot push Easy under the thumb reaching for Again (FR-033), and a tab bar
 * underneath it would either cover it or move it. The top is free on every
 * screen, and leaving a page is something done once, not four times a card.
 *
 * Sticky, so a long readiness list cannot scroll the way out off the screen.
 *
 * `pt-[env(safe-area-inset-top)]` is what makes this work installed. iOS draws
 * a standalone window's status bar over the page — `black-translucent` in
 * app/layout.tsx asks for exactly that — so without the inset the first row of
 * the bar sits under the clock. The inset is only non-zero when the viewport
 * is `viewport-fit=cover`, which app/layout.tsx now sets.
 *
 * A client component for one reason: `usePathname`. The root layout does not
 * re-render on a client-side navigation, but this does, so the current item
 * keeps up with the route. Which items there are cannot change during a
 * session, so they are handed in by the layout rather than fetched here.
 */

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { isCurrent, showsNav, type NavItem } from '@/lib/nav/items'

export function NavBar({ items }: { items: readonly NavItem[] }) {
  const pathname = usePathname()

  if (!showsNav(pathname)) return null

  return (
    <nav
      aria-label="Main"
      data-testid="main-nav"
      className="sticky top-0 z-10 border-b border-black/10 bg-background pt-[env(safe-area-inset-top)] dark:border-white/15"
    >
      <ul className="mx-auto flex max-w-xl items-stretch px-2">
        {items.map((item) => {
          const current = isCurrent(item.href, pathname)
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                // The accessible statement of which page this is. The
                // underline is the same statement for everyone else, and it
                // is not colour alone.
                aria-current={current ? 'page' : undefined}
                className={`flex min-h-12 items-center px-2 text-sm ${
                  current ? 'font-medium underline underline-offset-4' : 'opacity-60'
                }`}
              >
                {item.label}
              </Link>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
