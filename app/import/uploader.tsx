'use client'

/**
 * The upload screen and the report it produces (T038, T039).
 *
 * The report is the point, not the upload. A learner who imports a file and
 * is told only "done" has no way to know whether this week's forty cards
 * arrived or whether thirty-nine of them were silently skipped, and the
 * constitution's fifth principle says progress may never be overstated. So
 * every row is accounted for: added, skipped, or rejected with its id and the
 * reason.
 */

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { importCsv, type ImportOutcome } from '@/lib/actions/importCsv'
import { setExamDate } from '@/lib/actions/setExamDate'

export function ImportForm() {
  const [pending, startTransition] = useTransition()
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null)

  function onSubmit(formData: FormData) {
    startTransition(async () => {
      setOutcome(await importCsv(formData))
    })
  }

  return (
    <div className="flex flex-col gap-6">
      <form action={onSubmit} className="flex flex-col gap-3">
        <label htmlFor="file" className="text-sm font-medium">
          This week&rsquo;s CSV
        </label>
        <input
          id="file"
          name="file"
          type="file"
          accept=".csv,text/csv"
          required
          className="text-sm file:mr-3 file:min-h-10 file:rounded-lg file:border file:border-black/15 file:bg-transparent file:px-3 file:text-sm dark:file:border-white/20"
        />
        <button
          type="submit"
          disabled={pending}
          className="min-h-12 rounded-lg border border-black/15 px-4 text-sm font-medium disabled:opacity-50 dark:border-white/20"
        >
          {pending ? 'Importing…' : 'Import'}
        </button>
      </form>

      {outcome && !outcome.ok && (
        <div role="alert" className="flex flex-col gap-1">
          <p className="text-sm font-medium text-red-700 dark:text-red-400">
            Nothing was imported.
          </p>
          {/* Whole-file rejection: the deck is untouched, and the learner is
              told which of the three reasons it was. */}
          <p className="text-sm opacity-70" data-testid="whole-file-rejection">
            {outcome.reason}
          </p>
        </div>
      )}

      {outcome?.ok && <Report report={outcome.report} />}
    </div>
  )
}

type ReportProps = { report: Extract<ImportOutcome, { ok: true }>['report'] }

function Report({ report }: ReportProps) {
  return (
    <section aria-label="Import report" className="flex flex-col gap-4">
      <ul className="flex flex-col gap-1 text-sm">
        <li data-testid="added">
          {report.added === 1 ? '1 card added' : `${report.added} cards added`}
        </li>
        <li data-testid="skipped" className="opacity-70">
          {report.skipped === 1
            ? '1 card was already in the deck'
            : `${report.skipped} cards were already in the deck`}
        </li>
        <li data-testid="rejected" className="opacity-70">
          {report.rejected.length === 1
            ? '1 row rejected'
            : `${report.rejected.length} rows rejected`}
        </li>
      </ul>

      {/* The file brought no ids, so the application derived them from each
          card's text. Said out loud rather than assumed: it changes what a
          later import of an edited file will do, and the learner is the only
          one who can decide whether that matters. */}
      {report.derivedIds > 0 && (
        <p data-testid="derived-ids" className="text-sm opacity-70">
          {report.derivedIds === 1
            ? 'One card had no id, so one was derived from its text. '
            : `${report.derivedIds} cards had no id, so ids were derived from their text. `}
          Re-importing this file changes nothing, but editing a card&rsquo;s wording in it will
          import that card again as a new one. Add an <code>id</code> column to keep edits attached
          to the same card.
        </p>
      )}

      {report.rejected.length > 0 && (
        <div className="flex flex-col gap-2">
          <h2 className="text-xs font-medium uppercase tracking-wide opacity-50">Rejected rows</h2>
          <ul className="flex flex-col gap-1 text-sm">
            {report.rejected.map((rejection) => (
              <li key={`${rejection.line}`} className="opacity-80">
                {/* The id where there is one, the line number where the id
                    itself was the problem (FR-006). */}
                <span className="font-medium">
                  {rejection.id === null ? `Line ${rejection.line}` : `id ${rejection.id}`}
                </span>
                {' — '}
                {rejection.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {report.newSubjectsNeedingExamDate.length > 0 && (
        <NewSubjects subjects={report.newSubjectsNeedingExamDate} />
      )}

      <Link href="/" className="text-sm underline underline-offset-4">
        Back to the start
      </Link>
    </section>
  )
}

/**
 * A subject this import invented has no exam date, and without one the
 * scheduler has nothing to bend around — its cards schedule unclamped and
 * rank behind every dated subject. So the learner is asked straight away
 * rather than discovering it later (FR-021).
 */
function NewSubjects({ subjects }: { subjects: { subjectId: string; subject: string }[] }) {
  const [saved, setSaved] = useState<Record<string, true>>({})
  const [failed, setFailed] = useState<Record<string, string>>({})
  const [pending, startTransition] = useTransition()

  function save(subjectId: string, formData: FormData) {
    const examDate = String(formData.get('examDate') ?? '')
    startTransition(async () => {
      const result = await setExamDate(subjectId, examDate.length > 0 ? examDate : null)
      if (result.ok) {
        setSaved((current) => ({ ...current, [subjectId]: true }))
      } else {
        setFailed((current) => ({ ...current, [subjectId]: result.reason }))
      }
    })
  }

  return (
    <div className="flex flex-col gap-3" data-testid="new-subjects">
      <h2 className="text-xs font-medium uppercase tracking-wide opacity-50">
        New {subjects.length === 1 ? 'subject' : 'subjects'} — when is the exam?
      </h2>
      <p className="text-sm opacity-70">
        Without a date these cards schedule unclamped and queue behind every subject that has one.
        You can set it later in settings.
      </p>

      {subjects.map((subject) => (
        <form
          key={subject.subjectId}
          action={(formData) => save(subject.subjectId, formData)}
          className="flex flex-wrap items-center gap-2"
        >
          <span className="text-sm font-medium">{subject.subject}</span>
          <input
            type="date"
            name="examDate"
            aria-label={`Exam date for ${subject.subject}`}
            className="min-h-10 rounded-lg border border-black/15 px-2 text-sm dark:border-white/20"
          />
          <button
            type="submit"
            disabled={pending || saved[subject.subjectId]}
            className="min-h-10 rounded-lg border border-black/15 px-3 text-sm disabled:opacity-50 dark:border-white/20"
          >
            {saved[subject.subjectId] ? 'Saved' : 'Save'}
          </button>
          {failed[subject.subjectId] && (
            <span role="alert" className="text-sm text-red-700 dark:text-red-400">
              {failed[subject.subjectId]}
            </span>
          )}
        </form>
      ))}
    </div>
  )
}
