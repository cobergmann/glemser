'use server'

/**
 * The end-of-session summary (FR-043, T056).
 *
 * Three figures and a comparison: how many cards were reviewed, how many were
 * recalled, and how the subjects touched moved towards being ready.
 *
 * Reviewed and accuracy are read back from `reviews` rather than counted on
 * the device. The session screen knows how many grades it collected, but a
 * grade still sitting in the buffer, or one the server rejected, has not
 * happened as far as the deck is concerned — and a summary that counted it
 * would overstate the session, which the constitution's fifth principle
 * forbids. The screen reports the unsaved and rejected counts separately, so
 * nothing is hidden by this: the summary is simply the part that is recorded.
 *
 * The `before` snapshot is the readiness the server rendered when the session
 * opened, carried through the page. This differs from the contract's
 * `getSessionSummary(clientSessionId)`, which assumed a stored session id, and
 * it is a deliberate trade. Reconstructing each card's confidence as it stood
 * before the session would mean re-deriving in TypeScript what the
 * `card_confidence` view defines in SQL — a second definition of "confident"
 * that would drift from the first, which is the one thing lib/readiness and
 * the view's own comment say must not happen. The snapshot's weakness is that
 * it travels through the browser, so a learner could tamper with the figures
 * on their own summary screen; nothing else reads it, and no stored data
 * depends on it.
 */

import { z } from 'zod'
import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { getReadiness } from '@/lib/actions/getReadiness'
import {
  accuracy,
  readinessMovement,
  type ReadinessMovement,
  type SubjectConfidence,
} from '@/lib/activity/summary'
import type { SessionMode } from '@/lib/review/submit'

export type SessionSummary = {
  mode: SessionMode
  /** Grades of this session that are stored. */
  reviewed: number
  /** Share graded Good or Easy, or null when nothing is stored yet. */
  accuracy: number | null
  subjectsTouched: string[]
  readinessDelta: ReadinessMovement[]
}

/** Matches the flush cap in `POST /api/grades`: one session, tens of cards. */
const MAX_IDS = 500

/** PostgREST takes the filter in the URL, so the ids go in survivable batches. */
const BATCH = 80

const input = z.object({
  mode: z.enum(['scheduled', 'drill']),
  clientReviewIds: z.array(z.uuid()).max(MAX_IDS),
  before: z
    .array(
      z.object({
        subjectId: z.uuid(),
        subject: z.string(),
        confident: z.number().int().min(0),
      }),
    )
    .max(200)
    .default([]),
})

export type SessionSummaryInput = z.input<typeof input>

type ReviewRow = { card_id: string; grade: number }
type CardRow = { id: string; subject_id: string; subjects: { name: string } }

function batches<T>(items: readonly T[]): T[][] {
  const out: T[][] = []
  for (let from = 0; from < items.length; from += BATCH) {
    out.push(items.slice(from, from + BATCH))
  }
  return out
}

export async function getSessionSummary(request: SessionSummaryInput): Promise<SessionSummary> {
  await requireLearner()

  const { mode, clientReviewIds, before } = input.parse(request)

  const empty: SessionSummary = {
    mode,
    reviewed: 0,
    accuracy: null,
    subjectsTouched: [],
    readinessDelta: [],
  }
  if (clientReviewIds.length === 0) return empty

  const { supabase } = await createClient()

  // No learner filter anywhere here: RLS scopes every read to the session's
  // own learner, so an id belonging to someone else matches nothing.
  const reviews: ReviewRow[] = []
  for (const batch of batches(clientReviewIds)) {
    const { data, error } = await supabase
      .from('reviews')
      .select('card_id, grade')
      .in('client_review_id', batch)
    if (error) throw new Error(error.message)
    reviews.push(...((data ?? []) as unknown as ReviewRow[]))
  }

  if (reviews.length === 0) return empty

  const cardIds = [...new Set(reviews.map((review) => review.card_id))]
  const cards: CardRow[] = []
  for (const batch of batches(cardIds)) {
    const { data, error } = await supabase
      .from('cards')
      .select('id, subject_id, subjects!inner(name)')
      .in('id', batch)
    if (error) throw new Error(error.message)
    cards.push(...((data ?? []) as unknown as CardRow[]))
  }

  const touched = new Set(cards.map((card) => card.subject_id))
  const subjectsTouched = [...new Set(cards.map((card) => card.subjects.name))].sort(
    (left, right) => left.localeCompare(right),
  )

  const summary: SessionSummary = {
    mode,
    reviewed: reviews.length,
    accuracy: accuracy(reviews.map((review) => review.grade)),
    subjectsTouched,
    readinessDelta: [],
  }

  // A drill writes history and nothing else (FR-030), so it cannot have moved
  // readiness. Reading readiness here anyway would credit the drill with any
  // scheduled review that happened meanwhile — on another device, or earlier
  // today — which is the overstatement this summary exists to avoid.
  if (mode === 'drill') return summary

  const after: SubjectConfidence[] = (await getReadiness()).map((subject) => ({
    subjectId: subject.subjectId,
    subject: subject.subject,
    confident: subject.confident,
  }))

  return { ...summary, readinessDelta: readinessMovement(before, after, touched) }
}
