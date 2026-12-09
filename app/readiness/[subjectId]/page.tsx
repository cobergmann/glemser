import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireLearner } from '@/lib/auth/session'
import { getChapterReadiness } from '@/lib/actions/getReadiness'
import { StackMeter } from '@/components/StackMeter'
import { ExamCountdown } from '@/components/ExamCountdown'

export const metadata: Metadata = { title: 'Subject readiness · Glemser' }

export default async function SubjectReadinessPage({
  params,
}: {
  // Async since Next 15, and awaiting it is required in Next 16.
  params: Promise<{ subjectId: string }>
}) {
  await requireLearner()

  const { subjectId } = await params
  const { subject, chapters } = await getChapterReadiness(subjectId)

  // RLS makes another learner's subject invisible rather than forbidden, so
  // "no rows" is the only answer this page can give either way.
  if (!subject) notFound()

  return (
    <main className="mx-auto flex w-full grow max-w-xl flex-col gap-8 px-4 py-10">
      <div className="flex flex-col gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{subject.subject}</h1>
        <StackMeter confident={subject.confident} total={subject.total} />
        <ExamCountdown
          examDate={subject.examDate}
          daysLeft={subject.daysLeft}
          requiredPace={subject.requiredPace}
          shortfall={subject.shortfall}
          examined={subject.examined}
        />
      </div>

      <section aria-label="Chapters" className="flex flex-col gap-5">
        <h2 className="text-xs font-medium uppercase tracking-wide opacity-50">Chapters</h2>
        <ul className="flex flex-col gap-5">
          {chapters.map((chapter) => (
            <li key={chapter.chapterId} className="flex flex-col gap-2" data-testid="chapter">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-sm font-medium">{chapter.chapter}</span>
                {chapter.mastered && (
                  <span
                    className="text-xs text-emerald-700 dark:text-emerald-500"
                    data-testid="mastered"
                  >
                    Mastered
                  </span>
                )}
              </div>
              <StackMeter confident={chapter.confident} total={chapter.total} />
            </li>
          ))}
        </ul>
      </section>

      <Link href="/readiness" className="text-sm underline underline-offset-4">
        All subjects
      </Link>
    </main>
  )
}
