import type { Metadata } from 'next'
import { requireLearner } from '@/lib/auth/session'
import { ImportForm } from './uploader'

export const metadata: Metadata = { title: 'Import · Glemser' }

export default async function ImportPage() {
  // The auth boundary sits next to the data, not in a layout.
  await requireLearner()

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-4 py-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Import cards</h1>
        <p className="text-sm opacity-70">
          The weekly file contains only new cards. Importing the same file twice changes nothing, so
          it is always safe to try.
        </p>
      </div>

      <ImportForm />
    </main>
  )
}
