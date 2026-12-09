import type { Metadata } from 'next'
import Link from 'next/link'
import { requireLearner } from '@/lib/auth/session'
import { getReadiness } from '@/lib/actions/getReadiness'
import { getForecast } from '@/lib/actions/getForecast'
import { StackMeter } from '@/components/StackMeter'
import { ExamCountdown } from '@/components/ExamCountdown'

export const metadata: Metadata = { title: 'Readiness · Glemser' }

export default async function ReadinessPage() {
  // The auth boundary sits next to the data, not in a layout.
  await requireLearner()

  const [subjects, forecast] = await Promise.all([getReadiness(), getForecast()])

  return (
    <main className="mx-auto flex w-full grow max-w-xl flex-col gap-8 px-4 py-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">Readiness</h1>
        <p className="text-sm opacity-70">
          Confident means a card is scheduled 21 days or more ahead and was not failed last time.
        </p>
      </div>

      {subjects.length === 0 ? (
        <p className="text-sm opacity-70">
          No cards yet.{' '}
          <Link href="/import" className="underline underline-offset-4">
            Import a CSV
          </Link>{' '}
          to get started.
        </p>
      ) : (
        <ul className="flex flex-col gap-6">
          {subjects.map((subject) => (
            <li key={subject.subjectId} className="flex flex-col gap-2">
              <div className="flex items-baseline justify-between gap-3">
                <Link
                  href={`/readiness/${subject.subjectId}`}
                  className="text-base font-medium underline-offset-4 hover:underline"
                >
                  {subject.subject}
                </Link>
                <span className="text-xs opacity-50">{subject.total} cards</span>
              </div>

              <StackMeter confident={subject.confident} total={subject.total} />
              {/* Mastery per chapter is FR-044; the count is here so the list
                  shows what the subject's own page shows chapter by chapter. */}
              <p className="text-xs opacity-60" data-testid="chapters-mastered">
                {subject.chaptersMastered} of {subject.chapters}{' '}
                {subject.chapters === 1 ? 'chapter' : 'chapters'} mastered
              </p>
              <ExamCountdown
                examDate={subject.examDate}
                daysLeft={subject.daysLeft}
                requiredPace={subject.requiredPace}
                shortfall={subject.shortfall}
                examined={subject.examined}
              />
            </li>
          ))}
        </ul>
      )}

      <Forecast days={forecast} />

      <Link href="/" className="text-sm underline underline-offset-4">
        Back to the start
      </Link>
    </main>
  )
}

/**
 * The next seven days (FR-027). Drawn rather than tabulated, for the same
 * reason the stack is: the shape of the week is the information, and a column
 * of numbers hides a Thursday with sixty cards in it.
 */
function Forecast({ days }: { days: { day: string; count: number }[] }) {
  const busiest = Math.max(1, ...days.map((day) => day.count))

  return (
    <section aria-label="Forecast" className="flex flex-col gap-3" data-testid="forecast">
      <h2 className="text-xs font-medium uppercase tracking-wide opacity-50">
        Due over the next seven days
      </h2>
      <ol className="flex items-end gap-2">
        {days.map((day) => (
          <li key={day.day} className="flex flex-1 flex-col items-center gap-1">
            <span className="text-xs opacity-70">{day.count}</span>
            <div
              className="w-full rounded-t bg-black/15 dark:bg-white/25"
              style={{ height: `${Math.max(2, (day.count / busiest) * 48)}px` }}
            />
            <span className="text-[10px] opacity-50">
              {new Date(`${day.day}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'narrow' })}
            </span>
          </li>
        ))}
      </ol>
    </section>
  )
}
