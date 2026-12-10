import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { openSession } from '@/lib/review/session-store'
import { getSubjectQueue } from '@/lib/actions/getSessionQueue'
import { getReadiness } from '@/lib/actions/getReadiness'
import { StudySession } from '../session'

export const metadata: Metadata = { title: 'Study · Glemser' }

/** "on Friday" within the week, "on 1 December" beyond it. Dates, not counts:
 * a learner reads "in 3 days" and still has to work out which day that is. */
function backOn(dueAt: string, timeZone: string): string {
  const due = new Date(dueAt)
  const withinTheWeek = due.getTime() - Date.now() < 6 * 24 * 60 * 60 * 1000
  return `on ${due.toLocaleDateString('en-GB', {
    timeZone,
    ...(withinTheWeek ? { weekday: 'long' } : { day: 'numeric', month: 'long' }),
  })}`
}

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
  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)

  // Readiness as it stands before the first card is shown. The summary at the
  // end compares against this, so the movement it reports is this session's
  // and the "before" figure is one the server measured rather than one
  // reconstructed afterwards (FR-043). Since spec 026 it is measured once per
  // session and stored, not once per page view, so an interrupted session
  // still reports the whole sitting (FR-143).
  const [stack, readiness] = await Promise.all([getSubjectQueue({ subjectId }), getReadiness()])

  // A subject the learner cannot see is absent rather than forbidden, so "no
  // such subject" is the only answer this page can give either way.
  if (!readiness.some((subject) => subject.subjectId === subjectId)) notFound()

  // Two different empty stacks, and conflating them would be the dishonest
  // reading of either. Nothing set aside means there is nothing here; cards
  // set aside means the subject is learned for today and says when it is not
  // (FR-146, FR-148).
  if (stack.cards.length === 0) {
    return (
      <main className="mx-auto flex w-full grow max-w-xl flex-col justify-center gap-4 px-4">
        <h1 className="text-2xl font-semibold tracking-tight">
          {stack.setAside > 0 ? 'Nothing to study today' : 'Nothing to study'}
        </h1>
        <p className="text-sm opacity-70" data-testid="stack-empty">
          {stack.setAside > 0
            ? `${stack.setAside === 1 ? '1 card is' : `All ${stack.setAside} cards are`} resting` +
              `${stack.returns ? `, and the first comes back ${backOn(stack.returns, timeZone)}` : ''}.` +
              ' The day before the exam, every card comes back.'
            : 'Every card in this subject is suspended, or the subject has none yet.'}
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
  const { resume, baseline } = await openSession({
    supabase,
    timeZone,
    subjectId,
    queueIds: stack.cards.map((queued) => queued.cardId),
    baseline: measured,
  })

  return (
    <StudySession
      initialQueue={stack.cards}
      subjectId={subjectId}
      baseline={baseline}
      resume={resume}
      setAside={stack.setAside}
    />
  )
}
