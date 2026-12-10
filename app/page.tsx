import Link from 'next/link'
import { requireLearner } from '@/lib/auth/session'
import { getEntryState } from '@/lib/actions/getEntryState'
import { StackMeter } from '@/components/StackMeter'
import { StreakBadge } from '@/components/StreakBadge'

export default async function Home() {
  // The auth boundary. Every page that reads learner data calls this, rather
  // than relying on the layout or on proxy.ts.
  await requireLearner()

  const { subjects, streakDays, streakCountsToday, nextExam } = await getEntryState()

  return (
    <main className="mx-auto flex w-full grow max-w-xl flex-col justify-center gap-6 px-4">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Glemser</h1>
        {nextExam && (
          <p className="text-sm opacity-70">
            {nextExam.subject} in {nextExam.daysLeft === 1 ? '1 day' : `${nextExam.daysLeft} days`}
          </p>
        )}
      </div>

      {/*
       * A session is a subject (FR-136). The list is in `getReadiness`'s order —
       * nearest exam first — so the subject that matters most is the first
       * thing under the thumb and one tap from a card, which is what
       * Principle II's one tap means once there are four subjects to choose
       * between. Choosing one is not configuration; it is the only decision
       * there is, and the old global queue took it silently.
       */}
      {subjects.length === 0 ? (
        <p className="text-sm opacity-70">
          No cards yet.{' '}
          <Link href="/import" className="underline underline-offset-4">
            Import a CSV
          </Link>{' '}
          to get started.
        </p>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Subjects">
          {subjects.map((subject) => (
            <li key={subject.subjectId}>
              <Link
                href={`/study/${encodeURIComponent(subject.subjectId)}`}
                className="flex flex-col gap-2 rounded-lg border border-black/15 px-4 py-3 dark:border-white/20"
                data-testid="subject-link"
              >
                <span className="flex items-baseline justify-between gap-3">
                  <span className="text-sm font-medium">{subject.subject}</span>
                  <span className="text-xs opacity-50">
                    {subject.examined
                      ? 'examined'
                      : subject.daysLeft === null
                        ? 'no date yet'
                        : subject.daysLeft === 1
                          ? '1 day'
                          : `${subject.daysLeft} days`}
                  </span>
                </span>
                <StackMeter confident={subject.confident} total={subject.total} />
                {/* The stack this subject will serve, which is the number
                    worth having when choosing between subjects (FR-148). Not
                    "due today": a card short of criterion is studied whatever
                    its due date says, and a card that has reached it rests. */}
                <span className="text-xs opacity-60" data-testid="subject-stack">
                  {subject.stack === 0
                    ? 'nothing to study today'
                    : subject.stack === 1
                      ? '1 card in today\u2019s stack'
                      : `${subject.stack} cards in today’s stack`}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      {/* The whole of the motivation layer now: how many days in a row have
          been studied. The daily target went with FR-042 — the pile bar inside
          a session is the feedback it was standing in for. FR-046 rules out
          everything else. */}
      <section aria-label="Today">
        <StreakBadge days={streakDays} countsToday={streakCountsToday} />
      </section>

      <div className="flex flex-col gap-2">
        <Link href="/readiness" className="text-sm underline underline-offset-4 opacity-70">
          How ready am I?
        </Link>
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
