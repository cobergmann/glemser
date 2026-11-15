import type { Metadata } from 'next'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireLearner } from '@/lib/auth/session'
import { getReadiness, getChapterReadiness } from '@/lib/actions/getReadiness'
import { getSessionQueue } from '@/lib/actions/getSessionQueue'
import { StudySession } from '../session'

export const metadata: Metadata = { title: 'Drill · Glemser' }

/**
 * Fast-tracking a chapter or a subject (T052, FR-029).
 *
 * One route in three states, chosen by the query string: pick a subject, pick
 * what to drill within it, drill. It is built from plain links and a GET form
 * because that makes the scope shareable, reloadable and back-button-safe at
 * no cost — and because a drill is the one session the learner reaches for
 * under exam pressure, where a screen that needs JavaScript to answer a
 * question is a screen that can fail to.
 *
 * The scope itself is never trusted: the queue is assembled server-side from
 * the learner's own rows under RLS, so an edited query string can only ever
 * name cards they already own.
 */
type Search = {
  subjectId?: string
  chapterId?: string
  notConfident?: string
  start?: string
}

export default async function DrillPage({
  searchParams,
}: {
  // Async since Next 15, and awaiting it is required in Next 16.
  searchParams: Promise<Search>
}) {
  await requireLearner()

  const { subjectId, chapterId, notConfident, start } = await searchParams
  const notConfidentOnly = notConfident === '1'

  if (!subjectId) return <SubjectPicker />
  if (!start) return <ScopePicker subjectId={subjectId} />

  const queue = await getSessionQueue({ mode: 'drill', subjectId, chapterId, notConfidentOnly })

  if (queue.length === 0) {
    return (
      <Shell heading="Nothing to drill">
        <p className="text-sm opacity-70">
          {notConfidentOnly
            ? 'Every card in that scope is already confident.'
            : 'That scope has no cards in it.'}
        </p>
        <Link
          href={`/study/drill?subjectId=${encodeURIComponent(subjectId)}`}
          className="text-sm underline underline-offset-4"
        >
          Pick something else
        </Link>
      </Shell>
    )
  }

  return <StudySession initialQueue={queue} mode="drill" />
}

function Shell({ heading, children }: { heading: string; children: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-4 py-10">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold tracking-tight">{heading}</h1>
        <p className="text-sm opacity-70">
          A drill is cramming: every card in the scope, due or not, and nothing it does changes your
          schedule.
        </p>
      </div>
      {children}
    </main>
  )
}

async function SubjectPicker() {
  const subjects = await getReadiness()

  return (
    <Shell heading="Drill">
      {subjects.length === 0 ? (
        <p className="text-sm opacity-70">
          No cards yet.{' '}
          <Link href="/import" className="underline underline-offset-4">
            Import a CSV
          </Link>{' '}
          to get started.
        </p>
      ) : (
        <ul className="flex flex-col gap-2" aria-label="Subjects">
          {subjects.map((subject) => (
            <li key={subject.subjectId}>
              <Link
                href={`/study/drill?subjectId=${encodeURIComponent(subject.subjectId)}`}
                className="flex min-h-12 items-center justify-between gap-3 rounded-lg border border-black/15 px-4 text-sm dark:border-white/20"
              >
                <span className="font-medium">{subject.subject}</span>
                <span className="text-xs opacity-50">
                  {subject.confident} of {subject.total} confident
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <Link href="/" className="text-sm underline underline-offset-4 opacity-70">
        Back to the start
      </Link>
    </Shell>
  )
}

async function ScopePicker({ subjectId }: { subjectId: string }) {
  const { subject, chapters } = await getChapterReadiness(subjectId)

  // RLS makes another learner's subject invisible rather than forbidden, so
  // "no rows" is the only answer this page can give either way.
  if (!subject) notFound()

  return (
    <Shell heading={subject.subject}>
      {/*
       * A GET form, so each submit button carries its own scope and the
       * checkbox applies to whichever one is pressed. No state, no client
       * component, and the resulting URL is the scope.
       */}
      <form action="/study/drill" method="get" className="flex flex-col gap-4">
        <input type="hidden" name="subjectId" value={subjectId} />
        <input type="hidden" name="start" value="1" />

        <label className="flex items-center gap-3 text-sm">
          <input
            type="checkbox"
            name="notConfident"
            value="1"
            className="size-4"
            data-testid="not-confident-only"
          />
          Only cards I am not yet confident with
        </label>

        <button
          type="submit"
          className="min-h-12 rounded-lg border border-black/15 px-4 text-sm font-medium dark:border-white/20"
        >
          Drill the whole subject ({subject.total} cards)
        </button>

        <fieldset className="flex flex-col gap-2">
          <legend className="pb-2 text-xs opacity-60">Or one chapter</legend>
          {chapters.map((chapter) => (
            <button
              key={chapter.chapterId}
              type="submit"
              name="chapterId"
              value={chapter.chapterId}
              className="flex min-h-12 items-center justify-between gap-3 rounded-lg border border-black/15 px-4 text-sm dark:border-white/20"
            >
              <span>{chapter.chapter}</span>
              <span className="text-xs opacity-50">
                {chapter.confident} of {chapter.total} confident
              </span>
            </button>
          ))}
        </fieldset>
      </form>

      <Link href="/study/drill" className="text-sm underline underline-offset-4 opacity-70">
        Another subject
      </Link>
    </Shell>
  )
}
