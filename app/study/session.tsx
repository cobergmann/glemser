'use client'

/**
 * The session runner.
 *
 * The queue arrives whole and lives here, so moving to the next card is a
 * state change and not a request (contracts/server-actions.md).
 *
 * The session runs in passes (spec 023). A pass shows each card in it once;
 * the grade sorts the card into the pile that is cleared or the pile going
 * again; the pile going again becomes the next pass, if it is still big enough
 * to space honestly. `lib/scheduler/piles.ts` decides all three of those, and
 * this file only arranges cards and draws the result.
 *
 * The arrangement is stored as well as the grades (spec 026). It travels in
 * the same request the grade does, so resuming costs no request per card, and
 * the session this file opens with is whatever was left behind — see
 * `lib/study/position.ts` for what is kept and why the index is not among it.
 *
 * A grade is recorded in the buffer the moment it is given and the card
 * advances at once; saving happens behind that (FR-031). This is the one
 * place in the application where optimism is right: the learner has already
 * answered, the answer cannot be asked for again, and making them wait for a
 * round trip per card on a train is how grades get lost. What must not be
 * optimistic is the indicator — it says "unsaved" until the server has said
 * otherwise, never before.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react'
import Link from 'next/link'
import { CardFace } from '@/components/CardFace'
import { GradeBar } from '@/components/GradeBar'
import { PileBar } from '@/components/PileBar'
import type { QueuedCard } from '@/lib/actions/getSessionQueue'
import { getSessionSummary, type SessionSummary } from '@/lib/actions/getSessionSummary'
import type { SubjectConfidence } from '@/lib/activity/summary'
import {
  decideNextPass,
  passTally,
  sortPass,
  type GradedCard,
  type PassDecision,
} from '@/lib/scheduler/piles'
import {
  addGrade,
  emptyBuffer,
  flushOrder,
  isSettled,
  settle,
  type BufferState,
  type FlushResponse,
} from '@/lib/review/buffer'
import type { Grade } from '@/lib/scheduler/scheduler'
import { finishSession } from '@/lib/actions/finishSession'
import type { ResumedPosition, StoredPosition } from '@/lib/study/position'

const GRADES_ENDPOINT = '/api/grades'

type Props = {
  initialQueue: QueuedCard[]
  /** The subject this session is (FR-136). The stored session is keyed on it. */
  subjectId: string
  /**
   * Readiness as it stood when this session opened — the "before" half of
   * FR-043's movement. Since spec 026 it comes from the stored session rather
   * than from this render, so an interrupted session reports the whole sitting
   * (FR-143).
   */
  baseline?: SubjectConfidence[]
  /**
   * What was left behind, or null to open on `initialQueue`. A resumed pass
   * has already been filtered against the cards still on offer.
   */
  resume?: ResumedPosition | null
  /**
   * Cards of this subject resting at criterion (FR-146). Stated before the
   * first card, because a stack that is quietly shorter than the subject is
   * the kind of claim spec 023 refused to make without saying so (FR-148).
   */
  setAside?: number
}

/** Every grade is a scheduled review now that the drill is gone (FR-138). */
const MODE = 'scheduled' as const

export function StudySession({
  initialQueue,
  subjectId,
  baseline = [],
  resume,
  setAside = 0,
}: Props) {
  // Every card of the subject, so a later pass can be rebuilt from the ids
  // `sortPass` returns without another request — and so a resumed pass can be
  // rebuilt from the ids that were stored. A memo rather than a ref: the
  // opening state is derived from it during render, which a ref may not be.
  const byId = useMemo(
    () => new Map(initialQueue.map((queued) => [queued.cardId, queued])),
    [initialQueue],
  )

  /** The cards of the pass in progress, in the order they are met. */
  const [pass, setPass] = useState<QueuedCard[]>(() =>
    resume ? resume.pass.flatMap((cardId) => byId.get(cardId) ?? []) : initialQueue,
  )
  const [passNumber, setPassNumber] = useState(resume?.passNumber ?? 1)
  /** This pass's grades, in order: the pile bar and the sort both read them. */
  const [passGrades, setPassGrades] = useState<GradedCard[]>(resume?.grades ?? [])
  /**
   * Null while the pass is running; set the moment its last card is graded.
   *
   * Seeded on resume rather than stored. A pass whose every card was graded
   * before the interruption is a pass at its boundary, and `decideNextPass`
   * derives that from the grades beside it — storing the decision too would be
   * a second copy of something already determined.
   *
   * A resumed pass with nothing left in it — every one of its cards suspended
   * or dropped from the deck meanwhile — satisfies this too, and lands on the
   * end screen. That matters because the end screen is what forgets the stored
   * session: without it the subject would resume into an empty pass until
   * midnight, with no way to study it again today.
   */
  const [decision, setDecision] = useState<PassDecision | null>(() =>
    resume && resume.grades.length >= resume.pass.length
      ? decideNextPass(sortPass(resume.grades).again)
      : null,
  )
  const [revealed, setRevealed] = useState(false)
  const [buffer, setBuffer] = useState<BufferState>(emptyBuffer)
  /**
   * The ids of the grades given, in order. The end-of-session summary is
   * built by asking the server which of these it actually stored, rather than
   * from a count kept here (FR-043).
   */
  const [graded, setGraded] = useState<string[]>(resume?.reviewIds ?? [])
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

  /**
   * Where the session stands, for the next flush to carry (FR-140).
   *
   * A ref for the same reason `bufferRef` is one: the handlers bound to
   * `window` and the flush itself read it at event time, long after the render
   * that registered them. Synced in an effect declared *above* the flush
   * effect, because effects run in declaration order — so by the time a buffer
   * change triggers a flush, this already holds the grade that caused it.
   */
  const sessionRef = useRef<{ subjectId: string; position: StoredPosition }>({
    subjectId,
    position: {
      passNumber,
      cardIds: pass.map((queued) => queued.cardId),
      grades: passGrades,
      reviewIds: graded,
    },
  })

  useEffect(() => {
    bufferRef.current = buffer
  }, [buffer])

  useEffect(() => {
    sessionRef.current = {
      subjectId,
      position: {
        passNumber,
        cardIds: pass.map((queued) => queued.cardId),
        grades: passGrades,
        reviewIds: graded,
      },
    }
  }, [subjectId, passNumber, pass, passGrades, graded])

  /**
   * How far through the pass the learner is.
   *
   * Derived, not held. A pass is graded strictly in order, one grade per card,
   * so the count of grades *is* the position — and keeping it as state as well
   * would be two facts that could disagree, including across the stored
   * session that now has to reproduce them.
   */
  const index = passGrades.length

  const card = pass[index]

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
        body: JSON.stringify({ events, session: sessionRef.current }),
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
      const body = new Blob([JSON.stringify({ events, session: sessionRef.current })], {
        type: 'application/json',
      })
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
  const finished = decision?.next === 'stop'
  useEffect(() => {
    if (!finished || summaryRequested.current) return
    if (graded.length === 0 || !isSettled(buffer)) return

    summaryRequested.current = true
    startSummary(async () => {
      try {
        setSummary(
          await getSessionSummary({
            mode: MODE,
            passes: passNumber,
            clientReviewIds: graded,
            before: baseline,
          }),
        )
      } catch {
        // The grades are saved either way; only the summary is missing, and
        // saying so is better than showing figures that might be wrong.
        setSummaryFailed(true)
      }
    })
  }, [finished, buffer, graded, passNumber, baseline, startSummary])

  // A session that has ended has nothing to resume, so the stored row goes.
  // Without this, re-entering the subject later the same day would resume the
  // end screen instead of starting a sitting (spec 026).
  const finishRequested = useRef(false)
  useEffect(() => {
    if (!finished || finishRequested.current) return
    finishRequested.current = true
    void finishSession({ subjectId }).catch(() => {
      // The session is over and nothing depends on this; the row is replaced
      // the next time the subject is opened in any case.
    })
  }, [finished, subjectId])

  const grade = useCallback(
    (value: Grade) => {
      if (!card) return

      const event = {
        clientReviewId: crypto.randomUUID(),
        cardId: card.cardId,
        grade: value,
        mode: MODE,
        reviewedAt: new Date().toISOString(),
      }

      setBuffer((current) => addGrade(current, event))

      // A card graded Again comes back in a later pass, never immediately
      // (FR-134). FR-018's "before the session can end" is honoured by the
      // pass it carries into, which is also the only arrangement in which the
      // lag between its two sightings can be guaranteed.
      const sorted: GradedCard[] = [...passGrades, { cardId: card.cardId, grade: value }]
      setPassGrades(sorted)

      if (index + 1 >= pass.length) {
        setDecision(decideNextPass(sortPass(sorted).again))
      }

      setGraded((current) => [...current, event.clientReviewId])
      setRevealed(false)
    },
    [card, index, pass.length, passGrades],
  )

  /** Pick the pile up: the cards going again, in the order they were failed. */
  const nextPass = useCallback(() => {
    if (decision?.next !== 'run') return

    setPass(decision.cards.flatMap((cardId) => byId.get(cardId) ?? []))
    setPassNumber((current) => current + 1)
    setPassGrades([])
    setDecision(null)
    setRevealed(false)
  }, [decision, byId])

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

  const subject = initialQueue[0]?.subject ?? 'this subject'
  const tally = passTally(
    pass.length,
    passGrades.map((graded) => graded.grade),
  )

  // Between two passes: the pile the learner would physically pick up, stated
  // before they pick it up (FR-130). A full screen rather than a line on the
  // next card, because this is the moment the session has something to show.
  if (decision?.next === 'run') {
    return (
      <main className="mx-auto flex w-full grow max-w-xl flex-col justify-center gap-5 px-4 py-10">
        <p className="text-sm opacity-70">
          Pass {passNumber} of {subject}
        </p>
        <p className="text-4xl font-semibold tracking-tight" data-testid="pass-cleared">
          {tally.cleared}
          <span className="text-lg font-normal opacity-60"> cleared</span>
        </p>
        <p className="text-base" data-testid="pass-again">
          {decision.cards.length} going again.
        </p>
        <PileBar cleared={tally.cleared} again={tally.again} total={tally.total} />
        {indicator}
        <button
          type="button"
          onClick={nextPass}
          className="min-h-12 rounded-lg border border-black/15 text-sm font-medium dark:border-white/20"
          data-testid="next-pass"
        >
          Pick up the {decision.cards.length}
        </button>
      </main>
    )
  }

  if (!card || decision?.next === 'stop') {
    const reviewed = graded.length
    const carried = decision?.next === 'stop' ? decision.carried.length : 0
    const tooFew = decision?.next === 'stop' && decision.reason === 'too-few'

    return (
      <main className="mx-auto flex w-full grow max-w-xl flex-col justify-center gap-5 px-4 py-10">
        <h1 className="text-2xl font-semibold tracking-tight" data-testid="session-end">
          {tooFew
            ? carried === 1
              ? 'Stopped at 1 card'
              : `Stopped at ${carried} cards`
            : `${subject} is through for this sitting`}
        </h1>
        {/* FR-132: which of the two ended it, said plainly. An early stop is a
            decision about method, not a failure, and it is worded as one —
            grinding the last few cards is the massed condition the evidence
            ranks below a single spaced test. */}
        <p className="text-sm opacity-70" data-testid="session-stop-reason">
          {tooFew
            ? carried === 1
              ? `Too few left to space it honestly. It opens your next ${subject} session.`
              : `Too few left to space them honestly. They open your next ${subject} session.`
            : 'Every card came back cleared.'}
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
    <main className="mx-auto flex w-full grow max-w-xl flex-col gap-6 px-4 pt-6 pb-28">
      <header className="flex flex-col gap-3">
        <PileBar cleared={tally.cleared} again={tally.again} total={tally.total} />
        <div className="flex items-baseline justify-between gap-3 text-xs opacity-60">
          <span>
            {card.subject} · {card.chapter}
          </span>
          <span aria-live="polite">
            {index + 1} of {pass.length}
            {passNumber > 1 && <span data-testid="pass-number"> · pass {passNumber}</span>}
          </span>
        </div>
        {passNumber === 1 && setAside > 0 && (
          <p className="text-xs opacity-60" data-testid="stack-set-aside">
            {initialQueue.length} in today&rsquo;s stack ·{' '}
            {setAside === 1 ? '1 card resting' : `${setAside} cards resting`}
          </p>
        )}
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

  const { reviewed, accuracy, passes, cleared, carried, readinessDelta } = summary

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

      {/* FR-135. Cleared and carried are counted from the grades the server
          stored, by each card's last one, so a card failed in pass one and
          cleared in pass two appears once and on the right side. */}
      <p className="text-sm" data-testid="summary-piles">
        {passes === 1 ? '1 pass' : `${passes} passes`} · {cleared} cleared ·{' '}
        {carried === 0 ? 'nothing carried' : `${carried} carried to the next session`}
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
    </section>
  )
}
