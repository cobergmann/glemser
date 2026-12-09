import type { Metadata } from 'next'
import { requireLearner } from '@/lib/auth/session'
import { isCurator } from '@/lib/auth/curator'
import { ImportForm } from './uploader'

export const metadata: Metadata = { title: 'Import · Glemser' }

/**
 * Importing writes the deck, and the deck is shared, so only a curator may do
 * it (FR-090). Anyone else is told why rather than shown an uploader that
 * would fail (FR-092) — the bar leaves this page out for them, so arriving
 * here at all means a bookmark or a typed URL, and an unexplained refusal
 * would read as a fault.
 */

export default async function ImportPage() {
  // The auth boundary sits next to the data, not in a layout.
  await requireLearner()
  const curator = await isCurator()

  return (
    <main className="mx-auto flex w-full grow max-w-xl flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Import cards</h1>
        {curator ? (
          <p className="text-sm opacity-70">
            The weekly file contains only new cards. Importing the same file twice changes nothing,
            so it is always safe to try. Everyone studying this deck gets the new cards; nobody has
            to import anything themselves.
          </p>
        ) : (
          <p className="text-sm opacity-70" data-testid="not-curator">
            There is one deck, and one person maintains it. New cards arrive for everyone when they
            are imported, so there is nothing to do here and nothing you are missing — ask whoever
            looks after the deck if a card is wrong or absent.
          </p>
        )}
      </div>

      {curator && <ImportForm />}
    </main>
  )
}
