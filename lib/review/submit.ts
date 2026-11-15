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
 * Both session modes come through here as well. A scheduled review advances
 * the card; a drill is written to history and changes nothing (FR-030). That
 * difference is expressed as the presence or absence of a `state` to persist,
 * not as a flag the store is trusted to honour.
 */

import { Grades, reviewCard, type Grade, type StoredFsrsCard } from '@/lib/scheduler/scheduler'

export type SessionMode = 'scheduled' | 'drill'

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
  /**
   * Where the card already stands. A scheduled review replaces this; a drill
   * reports it back unchanged, which is the only honest answer when the drill
   * is forbidden to move it (FR-030).
   */
  standing: StandingSchedule
}

/** The stored schedule, as `card_states` holds it. */
export type StandingSchedule = {
  dueAt: string
  scheduledDays: number
  clamped: boolean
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
  /**
   * Null for a drill, and null is the whole of FR-030: the store is handed no
   * new schedule, so there is no `card_states` write for it to make. A flag
   * saying "don't write" would leave the values sitting there, one forgotten
   * branch away from being written anyway.
   */
  state: StateAdvance | null
  /** Null for a drill, which produces no interval to log one for. */
  revlog: Record<string, unknown> | null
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

  // A drill is logged and nothing else (FR-030). FSRS is not consulted at
  // all: a drill has no interval to compute, and computing one anyway — then
  // discarding it — is how the schedule eventually gets written by mistake.
  if (event.mode === 'drill') {
    const result: GradeResult = {
      cardId: event.cardId,
      nextDueAt: card.standing.dueAt,
      scheduledDays: card.standing.scheduledDays,
      clamped: card.standing.clamped,
      // FR-018 is about the session, and a drill is a session.
      repeatInSession: event.grade === Grades.Again,
    }

    await store.persist({ event, reviewedAt, state: null, revlog: null, result })

    return { ok: true, result, alreadyApplied: false }
  }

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
