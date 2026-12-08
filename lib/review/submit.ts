/**
 * Applying one grading event.
 *
 * The session runner and the batched flush at `POST /api/grades` both come
 * through here, so there is one definition of what a grade does and the retry
 * semantics cannot drift between the two entry points. `ReviewStore` is the
 * port: the server action drives it over the learner's Supabase client, the
 * unit tests over an in-memory fake.
 *
 * This mirrors lib/import/persist.ts, which the seed command and the import
 * screen share for the same reason — one orchestration, several transports.
 *
 * Every grade is a scheduled review since spec 023. The drill — logged but
 * forbidden to advance the card (FR-030) — is gone, and with it the `standing`
 * schedule that existed only so a drill could report the schedule it had not
 * changed. A pile session grades cards for real (FR-138), so there is one path
 * through this file and no mode to branch on.
 *
 * `mode` stays on the event because the column stays on the row: the drill
 * reviews already in history remain valid and the derived views keep filtering
 * them out of coverage, which is how Principle VI's "migration, never a reset"
 * reads here.
 */

import { reviewCard, type Grade, type StoredFsrsCard } from '@/lib/scheduler/scheduler'

export type SessionMode = 'scheduled'

/** Minted on the device, one per grading event. See contracts/server-actions.md. */
export type GradeEvent = {
  clientReviewId: string
  cardId: string
  grade: Grade
  mode: SessionMode
  reviewedAt: string
}

export type GradeResult = {
  cardId: string
  nextDueAt: string
  scheduledDays: number
  /** The subject's exam date shortened this interval. */
  clamped: boolean
  /** True for Again, which the session re-queues before it may end (FR-018). */
  repeatInSession: boolean
}

export type CardForReview = {
  fsrsCard: StoredFsrsCard
  examDate: string | null
  timeZone: string
}

/** What a scheduled review advances `card_states` to. */
export type StateAdvance = {
  fsrsCard: StoredFsrsCard
  dueAt: Date
  scheduledDays: number
  reps: number
  lapses: number
  lastGrade: Grade
  clamped: boolean
}

export type PersistInput = {
  event: GradeEvent
  /** The event's own time, after the clock-skew check below. */
  reviewedAt: Date
  state: StateAdvance
  revlog: Record<string, unknown>
  result: GradeResult
}

export type ReviewStore = {
  /**
   * The stored result for an event already applied, or null. This is what
   * makes a replayed flush safe (FR-031).
   */
  findResultByClientReviewId(clientReviewId: string): Promise<GradeResult | null>
  loadCardForReview(cardId: string): Promise<CardForReview | null>
  /** `card_states` and `reviews` written in one transaction, or neither. */
  persist(input: PersistInput): Promise<void>
}

export type SubmitOutcome =
  { ok: true; result: GradeResult; alreadyApplied: boolean } | { ok: false; reason: string }

/**
 * How far ahead of the server a device clock may run before it is disbelieved.
 * A phone an hour fast would otherwise date a review into the future, and the
 * card would drop out of today's queue on a device whose clock is right.
 */
export const MAX_CLOCK_SKEW_MS = 60 * 60 * 1000

/**
 * The time to record for an event. A clock behind the server is left alone —
 * a grade given on the Underground is genuinely older than its flush — but one
 * running fast is clamped to server time, as the contract's error table
 * requires.
 */
export function clampReviewedAt(reviewedAt: string, now: Date): Date {
  const parsed = new Date(reviewedAt)
  if (Number.isNaN(parsed.getTime())) return now
  if (parsed.getTime() - now.getTime() > MAX_CLOCK_SKEW_MS) return now
  return parsed
}

const GRADES: readonly number[] = [1, 2, 3, 4]

export async function submitGradeWith({
  store,
  event,
  now = new Date(),
}: {
  store: ReviewStore
  event: GradeEvent
  now?: Date
}): Promise<SubmitOutcome> {
  if (!GRADES.includes(event.grade)) {
    return { ok: false, reason: `Grade must be 1, 2, 3 or 4; received ${String(event.grade)}` }
  }

  // Idempotence comes first, before any work: a replayed flush must not even
  // reach the scheduler, let alone the database.
  const existing = await store.findResultByClientReviewId(event.clientReviewId)
  if (existing) {
    return { ok: true, result: existing, alreadyApplied: true }
  }

  const card = await store.loadCardForReview(event.cardId)
  if (!card) {
    // RLS yields no row for a card the learner does not own, so this is both
    // "no such card" and "not yours" — deliberately indistinguishable.
    return { ok: false, reason: 'Card not found' }
  }

  const reviewedAt = clampReviewedAt(event.reviewedAt, now)

  const reviewed = await reviewCard({
    fsrsCard: card.fsrsCard,
    grade: event.grade,
    now: reviewedAt,
    examDate: card.examDate,
    timeZone: card.timeZone,
  })

  const result: GradeResult = {
    cardId: event.cardId,
    nextDueAt: reviewed.dueAt.toISOString(),
    scheduledDays: reviewed.scheduledDays,
    clamped: reviewed.clamped,
    repeatInSession: reviewed.repeatInSession,
  }

  await store.persist({
    event,
    reviewedAt,
    state: {
      fsrsCard: reviewed.fsrsCard,
      dueAt: reviewed.dueAt,
      scheduledDays: reviewed.scheduledDays,
      reps: reviewed.reps,
      lapses: reviewed.lapses,
      lastGrade: reviewed.lastGrade,
      clamped: reviewed.clamped,
    },
    revlog: reviewed.revlog,
    result,
  })

  return { ok: true, result, alreadyApplied: false }
}
