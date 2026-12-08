'use client'

/**
 * Settings (T046): exam dates, the timezone, and the cards set aside.
 *
 * Each row saves on its own rather than the screen having one Save button.
 * These are unrelated facts, and a single submit would make changing a
 * timezone and an exam date one undoable act — and would quietly resubmit
 * values the learner never touched.
 */

import { useState, useTransition } from 'react'
import Link from 'next/link'
import { setExamDate } from '@/lib/actions/setExamDate'
import { setTimezone } from '@/lib/actions/setTimezone'
import { setCardFlags } from '@/lib/actions/setCardFlags'
import type { Settings } from '@/lib/actions/getSettings'

type Status = { kind: 'saved' } | { kind: 'failed'; reason: string }

export function SettingsForm({ settings }: { settings: Settings }) {
  return (
    <div className="flex flex-col gap-10">
      <ExamDates subjects={settings.subjects} curator={settings.curator} />
      <TimeZone current={settings.timeZone} zones={settings.timeZones} />
      <SetAside cards={settings.cards} />
      <YourData />

      <Link href="/" className="text-sm underline underline-offset-4">
        Back to the start
      </Link>
    </div>
  )
}

/**
 * The export (FR-038). A plain anchor, not a `Link`: this is a file to save,
 * and a client-side navigation to it would do nothing useful.
 *
 * It lives on the settings screen because that is where the learner already
 * goes to deal with the deck rather than to study it. A route with no link to
 * it would satisfy the requirement only for whoever knew the URL.
 */
function YourData() {
  return (
    <section aria-label="Your data" className="flex flex-col gap-3" data-testid="your-data">
      <h2 className="text-sm font-medium">Your data</h2>
      <p className="text-sm opacity-70">
        Every card and every review ever recorded, as one JSON file. The cards keep the five columns
        the weekly CSV uses, so they can be imported again anywhere.
      </p>
      <a
        href="/api/export"
        download
        className="self-start rounded border border-black/20 px-3 py-2 text-sm underline-offset-4 hover:underline dark:border-white/30"
        data-testid="export-link"
      >
        Download my cards and history
      </a>
    </section>
  )
}

function ExamDates({ subjects, curator }: { subjects: Settings['subjects']; curator: boolean }) {
  const [status, setStatus] = useState<Record<string, Status>>({})
  const [pending, startTransition] = useTransition()

  function save(subjectId: string, examDate: string | null) {
    startTransition(async () => {
      const result = await setExamDate(subjectId, examDate)
      setStatus((current) => ({
        ...current,
        [subjectId]: result.ok ? { kind: 'saved' } : { kind: 'failed', reason: result.reason },
      }))
    })
  }

  return (
    <section aria-label="Exam dates" className="flex flex-col gap-3" data-testid="exam-dates">
      <h2 className="text-sm font-medium">Exam dates</h2>
      <p className="text-sm opacity-70">
        A subject with no date schedules without a limit and queues behind every subject that has
        one. These dates are the timetable, so they are the same for everyone studying this deck.
      </p>

      {subjects.length === 0 && <p className="text-sm opacity-70">No subjects yet.</p>}

      {!curator && (
        <p className="text-sm opacity-70" data-testid="exam-dates-read-only">
          Set by whoever maintains the deck. Ask them if one of these is wrong.
        </p>
      )}

      {!curator &&
        subjects.map((subject) => (
          <p
            key={subject.subjectId}
            data-testid={`subject-${subject.subject}`}
            className="flex flex-wrap items-center gap-2 text-sm"
          >
            <span className="min-w-32 font-medium">{subject.subject}</span>
            <span className="opacity-70">{subject.examDate ?? 'No date yet'}</span>
          </p>
        ))}

      {curator &&
        subjects.map((subject) => (
          <form
            key={subject.subjectId}
            data-testid={`subject-${subject.subject}`}
            action={(formData) => {
              const value = String(formData.get('examDate') ?? '')
              save(subject.subjectId, value.length > 0 ? value : null)
            }}
            className="flex flex-wrap items-center gap-2"
          >
            <span className="min-w-32 text-sm font-medium">{subject.subject}</span>
            <input
              type="date"
              name="examDate"
              defaultValue={subject.examDate ?? ''}
              aria-label={`Exam date for ${subject.subject}`}
              className="min-h-10 rounded-lg border border-black/15 px-2 text-sm dark:border-white/20"
            />
            <button
              type="submit"
              disabled={pending}
              className="min-h-10 rounded-lg border border-black/15 px-3 text-sm disabled:opacity-50 dark:border-white/20"
            >
              Save
            </button>
            {subject.examDate !== null && (
              <button
                type="button"
                disabled={pending}
                onClick={() => save(subject.subjectId, null)}
                className="min-h-10 px-1 text-sm underline underline-offset-4 opacity-60 disabled:opacity-30"
              >
                Clear
              </button>
            )}
            <Outcome status={status[subject.subjectId]} />
          </form>
        ))}
    </section>
  )
}

function TimeZone({ current, zones }: { current: string; zones: string[] }) {
  const [status, setStatus] = useState<Status | undefined>()
  const [pending, startTransition] = useTransition()

  return (
    <section aria-label="Timezone" className="flex flex-col gap-3" data-testid="timezone">
      <h2 className="text-sm font-medium">Timezone</h2>
      <p className="text-sm opacity-70">
        Midnight here is where one day of study ends and the next begins, on every device.
      </p>

      <form
        action={(formData) => {
          const zone = String(formData.get('timeZone') ?? '')
          startTransition(async () => {
            const result = await setTimezone(zone)
            setStatus(result.ok ? { kind: 'saved' } : { kind: 'failed', reason: result.reason })
          })
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <select
          name="timeZone"
          defaultValue={current}
          aria-label="Timezone"
          className="min-h-10 rounded-lg border border-black/15 px-2 text-sm dark:border-white/20"
        >
          {zones.map((zone) => (
            <option key={zone} value={zone}>
              {zone}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={pending}
          className="min-h-10 rounded-lg border border-black/15 px-3 text-sm disabled:opacity-50 dark:border-white/20"
        >
          Save
        </button>
        <Outcome status={status} />
      </form>
    </section>
  )
}

/**
 * On success the row leaves this list, because `refresh()` re-reads it and
 * the list is only cards that are suspended or flagged. That disappearance is
 * the confirmation — an earlier version also kept a "Done" state per row,
 * which could never be seen, since the refresh unmounted the row first.
 */
function SetAside({ cards }: { cards: Settings['cards'] }) {
  const [status, setStatus] = useState<Record<string, Status>>({})
  const [pending, startTransition] = useTransition()

  function change(cardId: string, flags: { suspended?: boolean; flagged?: boolean }) {
    startTransition(async () => {
      const result = await setCardFlags(cardId, flags)
      if (!result.ok) {
        setStatus((current) => ({
          ...current,
          [cardId]: { kind: 'failed', reason: result.reason },
        }))
      }
    })
  }

  return (
    <section
      aria-label="Suspended and flagged cards"
      className="flex flex-col gap-3"
      data-testid="set-aside"
    >
      <h2 className="text-sm font-medium">Suspended and flagged cards</h2>
      <p className="text-sm opacity-70">
        A suspended card leaves the queue but still counts as not confident, so a subject never
        looks more finished than it is.
      </p>

      {cards.length === 0 && (
        <p className="text-sm opacity-70" data-testid="none-set-aside">
          Nothing is suspended or flagged.
        </p>
      )}

      <ul className="flex flex-col gap-3">
        {cards.map((card) => (
          <li key={card.cardId} data-testid="set-aside-card" className="flex flex-col gap-1">
            <span className="text-sm">{card.question}</span>
            <span className="text-xs opacity-50">
              {card.subject} · {card.chapter}
              {card.suspended && ' · suspended'}
              {card.flagged && ' · flagged'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              {card.suspended && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => change(card.cardId, { suspended: false })}
                  className="min-h-9 rounded-lg border border-black/15 px-3 text-xs disabled:opacity-40 dark:border-white/20"
                >
                  Put back in the queue
                </button>
              )}
              {card.flagged && (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => change(card.cardId, { flagged: false })}
                  className="min-h-9 rounded-lg border border-black/15 px-3 text-xs disabled:opacity-40 dark:border-white/20"
                >
                  Clear the flag
                </button>
              )}
              <Outcome status={status[card.cardId]} />
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Outcome({ status }: { status?: Status }) {
  if (!status) return null
  if (status.kind === 'saved') {
    return (
      <span className="text-sm opacity-60" data-testid="saved">
        Saved
      </span>
    )
  }
  return (
    <span role="alert" className="text-sm text-red-700 dark:text-red-400">
      {status.reason}
    </span>
  )
}
