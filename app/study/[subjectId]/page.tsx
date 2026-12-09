import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { openSession } from '@/lib/review/session-store'
import { getSessionQueue } from '@/lib/actions/getSessionQueue'
import { getReadiness } from '@/lib/actions/getReadiness'
import { StudySession } from '../session'

export const metadata: Metadata = { title: 'Study · Glemser' }

/**
 * A session is a subject (FR-136).
 *
 * There is no longer a route that studies everything at once. The entry
 * screen orders the subjects by exam and the learner taps one, which is the
 * only decision a learner with four subjects actually has — and it is the
 * decision the old global queue made silently on their behalf, hiding which
 * subject was being studied.
 *
 * The scope is never trusted: the queue is assembled server-side from rows the
 * learner can see under RLS, so an edited URL can only ever name a subject of
 * the shared deck they already read.
 */
export default async function SubjectSessionPage({
  params,
}: {
  // Async since Next 15, and awaiting it is required in Next 16.
  params: Promise<{ subjectId: string }>
}) {
  await requireLearner()

  const { subjectId } = await params

  // Readiness as it stands before the first card is shown. The summary at the
  // end compares against this, so the movement it reports is this session's
  // and the "before" figure is one the server measured rather than one
  // reconstructed afterwards (FR-043). Since spec 026 it is measured once per
  // session and stored, not once per page view, so an interrupted session
  // still reports the whole sitting (FR-143).
  const [queue, readiness] = await Promise.all([
    getSessionQueue({ mode: 'subject', subjectId }),
    getReadiness(),
  ])

  // A subject the learner cannot see is absent rather than forbidden, so "no
  // such subject" is the only answer this page can give either way.
  if (!readiness.some((subject) => subject.subjectId === subjectId)) notFound()

  if (queue.length === 0) {
    return (
      <main className="mx-auto flex w-full grow max-w-xl flex-col justify-center gap-4 px-4">
        <h1 className="text-2xl font-semibold tracking-tight">Nothing to study</h1>
        <p className="text-sm opacity-70">
          Every card in this subject is suspended, or the subject has none yet.
        </p>
        <Link href="/" className="text-sm underline underline-offset-4">
          Back to the start
        </Link>
      </main>
    )
  }

  const measured = readiness.map((subject) => ({
    subjectId: subject.subjectId,
    subject: subject.subject,
    confident: subject.confident,
  }))

  // Opening the subject either picks up today's session or starts one. The
  // write happens here rather than on the first grade so that the baseline is
  // the readiness of a session that has not been graded yet — which is the
  // only moment it can honestly be measured.
  const { supabase } = await createClient()
  const { resume, baseline } = await openSession({
    supabase,
    timeZone: await learnerTimeZone(supabase),
    subjectId,
    queueIds: queue.map((queued) => queued.cardId),
    baseline: measured,
  })

  return (
    <StudySession initialQueue={queue} subjectId={subjectId} baseline={baseline} resume={resume} />
  )
}
