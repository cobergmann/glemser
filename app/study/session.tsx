'use client'

/**
 * The session runner.
 *
 * The queue arrives whole and lives here, so moving to the next card is a
 * state change and not a request (contracts/server-actions.md). The one thing
 * that does wait on the network is the grade itself: scenario 6 requires a
 * grade to be saved before the learner can close the application, so it is
 * awaited rather than fired and forgotten. T034 replaces that wait with a
 * buffer that survives a tunnel.
 */

import { useCallback, useState } from 'react'
import Link from 'next/link'
import { CardFace } from '@/components/CardFace'
import { GradeBar } from '@/components/GradeBar'
import { submitGrade } from '@/lib/actions/submitGrade'
import type { QueuedCard } from '@/lib/actions/getSessionQueue'
import { Grades, type Grade } from '@/lib/scheduler/scheduler'

type Props = { initialQueue: QueuedCard[] }

export function StudySession({ initialQueue }: Props) {
  const [queue, setQueue] = useState(initialQueue)
  const [index, setIndex] = useState(0)
  const [revealed, setRevealed] = useState(false)
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [reviewed, setReviewed] = useState(0)

  const card = queue[index]

  const grade = useCallback(
    async (value: Grade) => {
      if (!card || pending) return
      setPending(true)
      setFailed(false)

      try {
        const outcome = await submitGrade({
          clientReviewId: crypto.randomUUID(),
          cardId: card.cardId,
          grade: value,
          mode: 'scheduled',
          reviewedAt: new Date().toISOString(),
        })

        if (!outcome.ok) {
          setFailed(true)
          return
        }

        // Again puts the card back in this session before it can end (FR-018).
        // It goes to the end rather than a few places on, so a short session
        // does not simply show it again immediately.
        if (outcome.result.repeatInSession) {
          setQueue((current) => [...current, card])
        }

        setReviewed((count) => count + 1)
        setIndex((current) => current + 1)
        setRevealed(false)
      } catch {
        setFailed(true)
      } finally {
        setPending(false)
      }
    },
    [card, pending],
  )

  if (!card) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-4">
        <h1 className="text-2xl font-semibold tracking-tight">Session complete</h1>
        <p className="text-sm opacity-70">
          {reviewed === 1 ? '1 card reviewed' : `${reviewed} cards reviewed`}. Nothing else is due
          today.
        </p>
        <Link href="/" className="text-sm underline underline-offset-4">
          Back to the start
        </Link>
      </main>
    )
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col gap-6 px-4 pt-6 pb-28">
      <header className="flex items-baseline justify-between gap-3 text-xs opacity-60">
        <span>
          {card.subject} · {card.chapter}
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
        </button>
      )}

      {failed && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">
          That grade could not be saved. Check your connection and try again.
        </p>
      )}

      {revealed && <GradeBar onGrade={grade} disabled={pending} />}
    </main>
  )
}

export { Grades }
