import type { Metadata } from 'next'
import Link from 'next/link'
import { requireLearner } from '@/lib/auth/session'
import { getSessionQueue } from '@/lib/actions/getSessionQueue'
import { getReadiness } from '@/lib/actions/getReadiness'
import { StudySession } from './session'

export const metadata: Metadata = { title: 'Study · Glemser' }

export default async function StudyPage() {
  // The auth boundary sits next to the data, not in a layout.
  await requireLearner()

  // Readiness as it stands before the first card is shown. The summary at the
  // end compares against this, so the movement it reports is this session's
  // and the "before" figure is one the server measured rather than one
  // reconstructed afterwards (FR-043).
  const [queue, readiness] = await Promise.all([
    getSessionQueue({ mode: 'scheduled' }),
    getReadiness(),
  ])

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

  const baseline = readiness.map((subject) => ({
    subjectId: subject.subjectId,
    subject: subject.subject,
    confident: subject.confident,
  }))

  return <StudySession initialQueue={queue} baseline={baseline} />
}
