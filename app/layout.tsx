import type { Metadata, Viewport } from 'next'
import type { ReactNode } from 'react'
import { NavBar } from '@/components/NavBar'
import { RegisterServiceWorker } from '@/components/RegisterServiceWorker'
import { isCurator } from '@/lib/auth/curator'
import { navItemsFor } from '@/lib/nav/items'
import './globals.css'

export const metadata: Metadata = {
  title: 'Glemser',
  description: 'Exam-driven spaced repetition flashcards',
  // iOS ignores the manifest for the home-screen icon and wants this instead.
  icons: { icon: '/icon-192.png', apple: '/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Glemser', statusBarStyle: 'black-translucent' },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // The grade bar is thumb-anchored to the bottom of the viewport (FR-033),
  // so the layout must not be resized by a pinch zoom mid-session.
  maximumScale: 1,
  // Without this, `env(safe-area-inset-*)` resolves to zero and the insets in
  // the nav bar and the grade bar do nothing. Installed on iOS that matters:
  // `black-translucent` above puts the status bar over the page, and the home
  // indicator sits over the bottom of it, so both bars need the real figures.
  // Portrait-locked by the manifest, so the side insets are not in play.
  viewportFit: 'cover',
  themeColor: '#0a0a0a',
}

/**
 * The one thing this layout reads is which items the bar should carry, because
 * Import is a curator's screen (FR-092). That is presentation and nothing else:
 * the auth boundary is still `requireLearner()` next to the data in each page,
 * for the reasons lib/auth/session.ts gives, and the deck's own policies are
 * what refuse a write. A signed-out request costs no query — `isCurator()`
 * answers false from the session alone.
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const items = navItemsFor({ curator: await isCurator() })

  return (
    <html lang="en">
      {/* A column, so the page below the bar can grow to fill what is left of
          the viewport. Each page's <main> is `grow` rather than `min-h-dvh`
          for the same reason: a full-height page plus a bar above it would be
          taller than the screen and scroll for no reason.

          Because this is a flex column, every <main> in it is a flex item, and
          an `mx-auto` on a flex item cancels the default cross-axis stretch:
          the column then takes its width from its content, up to `max-w-xl`.
          That is why each one also carries `w-full`. Without it the measure
          changes with whatever is on screen — a card visibly widened when its
          answer was revealed. */}
      <body className="flex min-h-dvh flex-col antialiased">
        <NavBar items={items} />
        {children}
        <RegisterServiceWorker />
      </body>
    </html>
  )
}
