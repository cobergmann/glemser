'use client'

/**
 * The session runner.
 *
 * The queue arrives whole and lives here, so moving to the next card is a
 * state change and not a request (contracts/server-actions.md).
 *
 * A grade is recorded in the buffer the moment it is given and the card
 * advances at once; saving happens behind that (FR-031). This is the one
 * place in the application where optimism is right: the learner has already
 * answered, the answer cannot be asked for again, and making them wait for a
 * round trip per card on a train is how grades get lost. What must not be
 * optimistic is the indicator — it says "unsaved" until the server has said
 * otherwise, never before.
 */

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { CardFace } from '@/components/CardFace'
import { GradeBar } from '@/components/GradeBar'
import type { QueuedCard } from '@/lib/actions/getSessionQueue'
import { getSessionSummary, type SessionSummary } from '@/lib/actions/getSessionSummary'
import type { SubjectConfidence } from '@/lib/activity/summary'
import type { SessionMode } from '@/lib/review/submit'
import {
  addGrade,
  emptyBuffer,
  flushOrder,
  isSettled,
  settle,
  type BufferState,
  type FlushResponse,
} from '@/lib/review/buffer'
import { Grades, type Grade } from '@/lib/scheduler/scheduler'

const GRADES_ENDPOINT = '/api/grades'

type Props = {
  initialQueue: QueuedCard[]
  /**
   * Scheduled review unless told otherwise. The runner is the same either
   * way — the queue arrives whole, Again re-presents, grades are buffered —
   * and the mode rides on each event so the server decides what it means.
   */
  mode?: SessionMode
  /**
   * Readiness as the server rendered it when this session opened — the
   * "before" half of FR-043's movement. Omitted for a drill, which cannot
   * move readiness at all.
   */
  baseline?: SubjectConfidence[]
}

export function StudySession({ initialQueue, mode = 'scheduled', baseline = [] }: Props) {
  const [queue, setQueue] = useState(initialQueue)
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [buffer, setBuffer] = useState<BufferState>(emptyBuffer)
  /**
   * The ids of the grades given, in order. The end-of-session summary is
   * built by asking the server which of these it actually stored, rather than
   * from a count kept here (FR-043).
   */
  const [graded, setGraded] = useState<string[]>([])
  const [summary, setSummary] = useState<SessionSummary | null>(null)
  const [summaryFailed, setSummaryFailed] = useState(false)
  const summaryRequested = useRef(false)
  const [, startSummary] = useTransition()

  // Handlers bound to window read this rather than closing over `buffer`,
  // which would freeze at the value from the render that registered them.
  // Synced in an effect, not during render: the listeners only ever read it
  // at event time, by which point the commit has happened.
  const bufferRef = useRef(buffer)
  const flushing = useRef(false)
  /** A flush was asked for while one was in flight, and still needs doing. */
  const flushAgain = useRef(false)
  const flushRef = useRef<() => void>(() => {})

  useEffect(() => {
    bufferRef.current = buffer
  }, [buffer])

  const card = queue[index]

  const flush = useCallback(async () => {
    const events = flushOrder(bufferRef.current)
    if (events.length === 0) return

    if (flushing.current) {
      // Do not simply drop this. A request made while offline can stay
      // pending rather than failing fast, so the `online` event often lands
      // mid-flight — and swallowing it leaves the backlog stuck for ever,
      // because a failed flush changes no state and so triggers nothing.
      flushAgain.current = true
      return
    }
    flushing.current = true

    try {
      const response = await fetch(GRADES_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ events }),
        keepalive: true,
      })
      if (!response.ok) return

      const result = (await response.json()) as FlushResponse
      setBuffer((current) => settle(current, result))
    } catch {
      // Offline, or the request died with the page. The events stay pending,
      // which is the entire point of holding them.
    } finally {
      flushing.current = false
      if (flushAgain.current) {
        flushAgain.current = false
        // After a tick, so a settle() from the flush just finished has been
        // committed and the buffer is read at its new value, not its old one.
        setTimeout(() => flushRef.current(), 0)
      }
    }
  }, [])

  useEffect(() => {
    flushRef.current = () => void flush()
  }, [flush])

  // Flushing is driven by the buffer changing, not by the grade handler.
  // Calling it inline there read the ref before React had committed the new
  // event, so the queue looked empty and nothing was sent until the next
  // reconnect — a bug the offline tests would still have passed.
  //
  // This sits after the ref sync above, and effects run in declaration order,
  // so `bufferRef.current` already holds the event being flushed.
  useEffect(() => {
    if (buffer.pending.length === 0) return
    void flush()
  }, [buffer, flush])

  // Coming back from a tunnel is the case this exists for.
  useEffect(() => {
    function onOnline() {
      void flush()
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [flush])

  // Leaving the page. `pagehide` and a hidden `visibilitychange` are the two
  // the browser actually guarantees on mobile; `beforeunload` is not fired
  // when a phone backgrounds the tab. sendBeacon is used because a normal
  // fetch is cancelled once the document goes away.
  useEffect(() => {
    function drain() {
      const events = flushOrder(bufferRef.current)
      if (events.length === 0) return
      const body = new Blob([JSON.stringify({ events })], { type: 'application/json' })
      navigator.sendBeacon(GRADES_ENDPOINT, body)
    }

    function onVisibility() {
      if (document.visibilityState === 'hidden') drain()
    }

    window.addEventListener('pagehide', drain)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', drain)
      document.removeEventListener('visibilitychange', onVisibility)
      // Leaving by the navigation bar is not leaving the page: a client-side
      // transition unmounts this and fires neither of the events above, so
      // anything still pending would go with it. With a navigation bar above
      // the card on every screen, that is the likely way out of a session
      // rather than a corner case. Replaying is free — a grade settles by its
      // client review id — so a beacon that duplicates an in-flight flush
      // costs nothing, and one that does not duplicate it saves the grade.
      drain()
    }
  }, [])

  // The summary is asked for once the queue is empty *and* the buffer has
  // settled, so it counts the whole session rather than the part that had
  // reached the server when the last card was graded. A rejected grade leaves
  // nothing pending, so a session with one does not wait for ever — it is
  // reported by the indicator and absent from the summary, which is the
  // honest pair of statements.
  const finished = card === undefined
  useEffect(() => {
    if (!finished || summaryRequested.current) return
    if (graded.length === 0 || !isSettled(buffer)) return

    summaryRequested.current = true
    startSummary(async () => {
      try {
        setSummary(await getSessionSummary({ mode, clientReviewIds: graded, before: baseline }))
      } catch {
        // The grades are saved either way; only the summary is missing, and
        // saying so is better than showing figures that might be wrong.
        setSummaryFailed(true)
      }
    })
  }, [finished, buffer, graded, mode, baseline, startSummary])

  const grade = useCallback(
    (value: Grade) => {
      if (!card) return

      const event = {
        clientReviewId: crypto.randomUUID(),
        cardId: card.cardId,
        grade: value,
        mode,
        reviewedAt: new Date().toISOString(),
      }

      setBuffer((current) => addGrade(current, event))

      // Again puts the card back in this session before it can end (FR-018).
      // Known from the grade itself, so it needs no answer from the server —
      // which is what lets the card advance without waiting.
      if (value === Grades.Again) {
        setQueue((current) => [...current, card])
      }

      setGraded((current) => [...current, event.clientReviewId])
      setIndex((current) => current + 1)
      setRevealed(false)
    },
    [card, mode],
  )

  // Space reveals the answer, so a desktop session is one hand and no mouse:
  // space, then 1-4 in the grade bar. Registered only while the answer is
  // hidden, so space never reaches a focused grade button and grades the card
  // the moment it is revealed.
  useEffect(() => {
    if (revealed) return

    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== ' ') return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      // Space is the page's scroll key; without this the card jumps as well
      // as opening.
      event.preventDefault()
      setRevealed(true)
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [revealed])

  const unsaved = buffer.pending.length
  const rejected = buffer.rejected.length

  const indicator = (
    <>
      {unsaved > 0 && (
        <p data-testid="unsaved-count" className="text-xs opacity-50" aria-live="polite">
          {unsaved === 1 ? '1 grade not yet saved' : `${unsaved} grades not yet saved`}
        </p>
      )}
      {rejected > 0 && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          {rejected === 1 ? '1 grade could not be saved' : `${rejected} grades could not be saved`}.
          Reload to see where those cards stand.
        </p>
      )}
    </>
  )

  const drilling = mode === 'drill'

  if (!card) {
    const reviewed = graded.length

    return (
      <main className="mx-auto flex grow max-w-xl flex-col justify-center gap-5 px-4 py-10">
        <h1 className="text-2xl font-semibold tracking-tight">
          {drilling ? 'Drill complete' : 'Session complete'}
        </h1>
        <p className="text-sm opacity-70" data-testid="session-mode">
          {reviewed === 1 ? '1 card reviewed' : `${reviewed} cards reviewed`}
          {drilling
            ? ' in a drill, not scheduled review. No schedule changed.'
            : '. Nothing else is due today.'}
        </p>
        {indicator}
        {reviewed > 0 && <Summary summary={summary} failed={summaryFailed} unsaved={unsaved > 0} />}
        <Link href="/" className="text-sm underline underline-offset-4">
          Back to the start
        </Link>
      </main>
    )
  }

  return (
    <main className="mx-auto flex grow max-w-xl flex-col gap-6 px-4 pt-6 pb-28">
      <header className="flex items-baseline justify-between gap-3 text-xs opacity-60">
        <span>
          {card.subject} · {card.chapter}
          {drilling && <span data-testid="drill-banner"> · drill, schedule untouched</span>}
        </span>
        <span aria-live="polite">
          {index + 1} of {queue.length}
        </span>
      </header>

      <CardFace label="Question">{card.question}</CardFace>

      {revealed ? (
        <CardFace label="Answer">{card.answer}</CardFace>
      ) : (
        <button
          type="button"
          onClick={() => setRevealed(true)}
          className="min-h-12 rounded-lg border border-black/15 text-sm font-medium dark:border-white/20"
        >
          Show answer
          <span aria-hidden className="ml-1 hidden opacity-40 sm:inline">
            space
          </span>
        </button>
      )}

      {indicator}

      {revealed && <GradeBar onGrade={grade} />}
    </main>
  )
}

/**
 * What the session came to (FR-043).
 *
 * Every figure here is one the server confirmed it had stored. Until it has,
 * the panel says it is waiting rather than showing a provisional number that
 * would then change under the learner.
 */
function Summary({
  summary,
  failed,
  unsaved,
}: {
  summary: SessionSummary | null
  failed: boolean
  unsaved: boolean
}) {
  if (failed) {
    return (
      <p className="text-sm opacity-70" data-testid="summary-error">
        The summary could not be loaded. Your grades are saved; reload to see where the cards stand.
      </p>
    )
  }

  if (!summary) {
    return (
      <p className="text-sm opacity-70" aria-live="polite" data-testid="summary-pending">
        {unsaved ? 'Saving the last grades, then the summary…' : 'Working out the summary…'}
      </p>
    )
  }

  const { reviewed, accuracy, subjectsTouched, readinessDelta } = summary

  return (
    <section aria-label="Summary" className="flex flex-col gap-3" data-testid="summary">
      <p className="text-sm" data-testid="summary-recorded">
        {reviewed === 1 ? '1 grade recorded' : `${reviewed} grades recorded`}
        {accuracy !== null && (
          <>
            {' · '}
            <span data-testid="summary-accuracy">{Math.round(accuracy * 100)}% recalled</span>
          </>
        )}
      </p>

      {/* "Recalled" is Good or Easy. Hard counts as a miss, because the card
          was not recalled cleanly and FSRS has shortened its interval. */}
      <p className="text-xs opacity-60">Recalled means graded Good or Easy.</p>

      {readinessDelta.length > 0 && (
        <ul className="flex flex-col gap-1" data-testid="readiness-movement">
          {readinessDelta.map((movement) => (
            <li key={movement.subject} className="text-sm">
              {movement.subject}:{' '}
              {movement.confidentAfter === movement.confidentBefore ? (
                <span>
                  still {movement.confidentBefore} confident — nothing crossed the line this session
                </span>
              ) : (
                <span>
                  {movement.confidentBefore} → {movement.confidentAfter} confident
                </span>
              )}
            </li>
          ))}
        </ul>
      )}

      {summary.mode === 'drill' && subjectsTouched.length > 0 && (
        <p className="text-sm opacity-70" data-testid="summary-drill-subjects">
          Drilled {subjectsTouched.join(', ')}. A drill moves no schedule, so readiness is
          unchanged.
        </p>
      )}
    </section>
  )
}
