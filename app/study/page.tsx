import type { Metadata } from 'next'
import Link from 'next/link'
import { requireLearner } from '@/lib/auth/session'
import { getSessionQueue } from '@/lib/actions/getSessionQueue'
import { StudySession } from './session'

export const metadata: Metadata = { title: 'Study · Glemser' }

export default async function StudyPage() {
  // The auth boundary sits next to the data, not in a layout.
  await requireLearner()

  const queue = await getSessionQueue({ mode: 'scheduled' })

  if (queue.length === 0) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-4">
        <h1 className="text-2xl font-semibold tracking-tight">Nothing due</h1>
        <p className="text-sm opacity-70">You are clear for today.</p>
        <Link href="/" className="text-sm underline underline-offset-4">
          Back to the start
        </Link>
      </main>
    )
  }

  return <StudySession initialQueue={queue} />
}
