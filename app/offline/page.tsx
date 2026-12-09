import type { Metadata } from 'next'

export const metadata: Metadata = { title: 'Offline · Glemser' }

/**
 * What the service worker serves when a navigation fails.
 *
 * Public, and deliberately static: it is fetched at install time, before
 * anyone has signed in, and it must say the same thing to everyone. It names
 * the limitation rather than implying a retry will work.
 */
export default function OfflinePage() {
  return (
    <main className="mx-auto flex w-full grow max-w-sm flex-col justify-center gap-4 px-4">
      <h1 className="text-2xl font-semibold tracking-tight">No connection</h1>
      <p className="text-sm opacity-70">
        Glemser needs a connection to start a session: your cards and their schedules live on the
        server, and nothing about them is kept on this device.
      </p>
      <p className="text-sm opacity-70">
        Grades you already gave during a session are held on the device and will be saved as soon as
        you are back.
      </p>
    </main>
  )
}
