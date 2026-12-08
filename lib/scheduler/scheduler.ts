/**
 * The scheduler: FSRS, with exam dates as the only constraint imposed on it.
 *
 * Exam awareness is not a second scheduler layered on FSRS. It is FSRS's own
 * `maximumInterval` policy, set per subject to the days remaining until that
 * subject's exam, so no interval the model can produce reaches past the exam
 * (constitution Principle I and III, FR-015, research R1).
 */

import { DefaultScheduler } from 'ts-fsrs'
import { daysUntilLocalDay } from '@/lib/day'

/** The four grades, matching FSRS's own rating scale (FR-012). */
export const Grades = { Again: 1, Hard: 2, Good: 3, Easy: 4 } as const

export type Grade = (typeof Grades)[keyof typeof Grades]

/** An FSRS card as it is stored in `card_states.fsrs_card`, i.e. through JSON. */
export type StoredFsrsCard = Record<string, unknown>

/**
 * FSRS-7 is pinned rather than left to the library default, so the card shape
 * this module stores and reloads is fixed by us and not by a future release.
 */
const FSRS_VERSION = 'FSRS-7' as const

type Scheduler = DefaultScheduler<typeof FSRS_VERSION>
type SchedulerCard = Parameters<Scheduler['review']>[0]['card']
type SchedulerGrade = Parameters<Scheduler['review']>[0]['grade']

/**
 * Fields ts-fsrs requires to be real Dates. A card read back from `jsonb` has
 * them as strings, and the library rejects it outright, so every card is
 * rehydrated before use.
 */
const DATE_FIELDS = ['dueAt', 'lastReviewAt', 'reviewTime'] as const

export function hydrateFsrsCard(stored: StoredFsrsCard): StoredFsrsCard {
  const card: StoredFsrsCard = { ...stored }
  for (const field of DATE_FIELDS) {
    const value = card[field]
    if (typeof value === 'string') card[field] = new Date(value)
  }
  return card
}

const UNCAPPED = 0
const schedulers = new Map<number, Promise<Scheduler>>()

function schedulerFor(maximumInterval: number | null): Promise<Scheduler> {
  const key = maximumInterval ?? UNCAPPED
  const existing = schedulers.get(key)
  if (existing) return existing

  const created = DefaultScheduler({
    version: FSRS_VERSION,
    desiredRetention: 0.9,
    // Fuzz would make the clamp non-deterministic and the tests
    // irreproducible, for no benefit to a single learner (research R3).
    enableFuzz: false,
    ...(maximumInterval === null ? {} : { maximumInterval }),
  })
  schedulers.set(key, created)
  return created
}

/**
 * The cap to hand FSRS for a card in this subject, in days, or null to leave
 * FSRS unconstrained.
 *
 * Null once the exam day has begun: at that point there is no "before the exam"
 * left to protect, so the model runs free again (FR-020).
 *
 * The floor of one day means that a card reviewed within 24 hours of the exam
 * starting will come due after it. That is the documented limit of the
 * guarantee, not an oversight — see SC-002.
 */
export function examMaximumInterval(
  now: Date,
  examDate: string | null,
  timeZone: string,
): number | null {
  if (!examDate) return null
  const daysRemaining = daysUntilLocalDay(now, examDate, timeZone)
  if (daysRemaining <= 0) return null
  return Math.max(1, Math.floor(daysRemaining))
}

export type ReviewInput = {
  fsrsCard: StoredFsrsCard
  grade: Grade
  now: Date
  examDate: string | null
  timeZone: string
}

export type ReviewOutput = {
  /** The new state to store, already JSON-serialisable. */
  fsrsCard: StoredFsrsCard
  revlog: Record<string, unknown>
  dueAt: Date
  scheduledDays: number
  /** True when the exam date actually shortened this interval. */
  clamped: boolean
  /** True for Again, which the session re-queues before it may end (FR-018). */
  repeatInSession: boolean
  state: number
  reps: number
  lapses: number
  lastGrade: Grade
}

/** A fresh, unseen card, due immediately: there is no new-card cap (FR-019). */
export async function newCardState(now: Date): Promise<StoredFsrsCard> {
  const scheduler = await schedulerFor(null)
  return scheduler.newCard({ now }) as StoredFsrsCard
}

/**
 * The instant a card is due, read off the card itself so `card_states.due` and
 * `fsrs_card` cannot disagree. The field is a Date before it goes through JSON
 * and a string after, so both are accepted.
 */
export function dueOf(card: StoredFsrsCard, fallback: Date): string {
  const value = card.dueAt
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  return fallback.toISOString()
}

export async function reviewCard({
  fsrsCard,
  grade,
  now,
  examDate,
  timeZone,
}: ReviewInput): Promise<ReviewOutput> {
  const card = hydrateFsrsCard(fsrsCard) as SchedulerCard
  const cap = examMaximumInterval(now, examDate, timeZone)
  const scheduler = await schedulerFor(cap)
  const reviewed = scheduler.review({ card, grade: grade as SchedulerGrade, now })

  // Whether the cap bit is reported honestly rather than inferred: ask FSRS
  // what it would have done unconstrained and compare.
  let clamped = false
  if (cap !== null) {
    const unconstrained = await schedulerFor(null)
    const natural = unconstrained.review({ card, grade: grade as SchedulerGrade, now })
    clamped = reviewed.card.scheduledDays < natural.card.scheduledDays - 1e-9
  }

  return {
    fsrsCard: reviewed.card as StoredFsrsCard,
    revlog: reviewed.revlog as unknown as Record<string, unknown>,
    dueAt: new Date(reviewed.card.dueAt),
    scheduledDays: reviewed.card.scheduledDays,
    clamped,
    repeatInSession: grade === Grades.Again,
    state: reviewed.card.state,
    reps: reviewed.card.reps,
    lapses: reviewed.card.lapses,
    lastGrade: grade,
  }
}
