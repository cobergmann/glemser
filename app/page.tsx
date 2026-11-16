import Link from 'next/link'
import { requireLearner } from '@/lib/auth/session'
import { getEntryState } from '@/lib/actions/getEntryState'
import { TargetRing } from '@/components/TargetRing'
import { StreakBadge } from '@/components/StreakBadge'

export default async function Home() {
  // The auth boundary. Every page that reads learner data calls this, rather
  // than relying on the layout or on proxy.ts.
  await requireLearner()

  const { dueCount, dailyTarget, reviewedToday, streakDays, streakCountsToday, nextExam } =
    await getEntryState()
  const clear = dueCount === 0

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-6 px-4">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Glemser</h1>
        {nextExam && (
          <p className="text-sm opacity-70">
            {nextExam.subject} in {nextExam.daysLeft === 1 ? '1 day' : `${nextExam.daysLeft} days`}
          </p>
        )}
      </div>

      {clear ? (
        // An empty screen is the one thing the all-clear state must not be
        // (FR-028). Drilling is the offer the spec makes here, and it is an
        // offer rather than more review: nothing is due, so the only honest
        // thing left to do is cram ahead of schedule.
        <div className="flex flex-col gap-3">
          <p className="text-lg">You are clear for today.</p>
          <p className="text-sm opacity-70">
            Nothing is due. You can drill a chapter ahead of schedule instead — it changes no
            schedules.
          </p>
          <Link
            href="/study/drill"
            className="flex min-h-12 items-center justify-center rounded-lg border border-black/15 px-4 text-sm font-medium dark:border-white/20"
          >
            Drill a chapter
          </Link>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <p className="text-lg" data-testid="due-count">
            {dueCount === 1 ? '1 card due' : `${dueCount} cards due`}
          </p>
          <Link
            href="/study"
            className="flex min-h-12 items-center justify-center rounded-lg border border-black/15 px-4 text-sm font-medium dark:border-white/20"
          >
            Study
          </Link>
        </div>
      )}

      {/* The whole of the motivation layer: what today asks for, and how many
          days in a row have been studied. FR-046 rules out everything else. */}
      <section aria-label="Today" className="flex flex-col gap-4">
        <TargetRing reviewed={reviewedToday} target={dailyTarget} />
        <StreakBadge days={streakDays} countsToday={streakCountsToday} />
      </section>

      <div className="flex flex-col gap-2">
        <Link href="/readiness" className="text-sm underline underline-offset-4 opacity-70">
          How ready am I?
        </Link>
        {/* FR-029 is not conditional on the queue being empty: cramming a
            chapter is something the learner may want with work still due. */}
        {!clear && (
          <Link href="/study/drill" className="text-sm underline underline-offset-4 opacity-70">
            Drill a chapter
          </Link>
        )}
        <Link href="/import" className="text-sm underline underline-offset-4 opacity-70">
          Import this week&rsquo;s cards
        </Link>
        <Link href="/settings" className="text-sm underline underline-offset-4 opacity-70">
          Settings
        </Link>
      </div>

      <form action="/auth/sign-out" method="post">
        <button type="submit" className="min-h-12 text-sm underline underline-offset-4 opacity-60">
          Sign out
        </button>
      </form>
    </main>
  )
}
