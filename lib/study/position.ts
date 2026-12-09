/**
 * Where a session had got to (FR-139).
 *
 * A pass is an arrangement of card ids, and this is that arrangement written
 * down: which pass, which cards are in it, and what has been graded in it so
 * far. `lib/scheduler/piles.ts` still decides everything about how a pass
 * behaves; this module only says how one is stored and how it is picked back
 * up, and it is pure for the same reason piles.ts is.
 *
 * Two things are deliberately *not* stored.
 *
 * The index is not, because `index === grades.length` is an invariant of the
 * runner: a pass is graded strictly in order, one grade per card, so storing
 * both would be storing the same fact twice and inviting them to disagree.
 *
 * The pass boundary is not, because `decideNextPass` derives it from the pass's
 * grades, which are stored beside it. A stored decision would be a second copy
 * of something already determined.
 */

import { z } from 'zod'
import type { Grade } from '@/lib/scheduler/scheduler'
import type { GradedCard } from '@/lib/scheduler/piles'

/**
 * Generous but bounded. A subject is hundreds of cards at the outside, and
 * `reviewIds` grows by one per grade including every repeat across passes, so
 * it outgrows the pass rather than matching it.
 */
const MAX_CARDS = 5000

export type StoredPosition = {
  /** 1 for the opening pass. */
  passNumber: number
  /** The cards of the pass in progress, in the order they are met. */
  cardIds: string[]
  /** This pass's grades, in the order they were given. */
  grades: GradedCard[]
  /**
   * Every grade of this session, by the client review id it was minted with.
   * The end-of-session summary asks the server which of these it stored, so
   * they must survive an interruption or a resumed session would under-report
   * itself (FR-143 is the same argument applied to readiness).
   */
  reviewIds: string[]
}

export const positionSchema: z.ZodType<StoredPosition> = z.object({
  passNumber: z.number().int().min(1).max(MAX_CARDS),
  cardIds: z.array(z.uuid()).max(MAX_CARDS),
  grades: z
    .array(
      z.object({
        cardId: z.uuid(),
        grade: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
      }),
    )
    .max(MAX_CARDS),
  reviewIds: z.array(z.uuid()).max(MAX_CARDS),
})

/** The opening pass of a new session: every card, nothing graded. */
export function freshPosition(cardIds: readonly string[]): StoredPosition {
  return { passNumber: 1, cardIds: [...cardIds], grades: [], reviewIds: [] }
}

export type ResumedPosition = {
  /** The pass's cards, less any that have left the deck. */
  pass: string[]
  passNumber: number
  /** The grades of cards still in the pass, in order. */
  grades: GradedCard[]
  reviewIds: string[]
}

/**
 * Pick the session back up against the queue as it stands now.
 *
 * A card can leave between sittings — suspended on another device, or dropped
 * by a curator's re-import — so the stored pass is filtered against the cards
 * actually on offer. Nothing is repaired and nothing is announced: the pass is
 * simply one card shorter, which is what the desk would look like.
 *
 * Filtering preserves order, and a pass is graded in order, so the invariant
 * that the index is the number of grades survives a card being removed from
 * the middle of a pass that was already partly graded. Dropping that card's
 * grade along with it is what keeps it true.
 *
 * `reviewIds` are *not* filtered. They are keys into `reviews`, which is
 * append-only and the record of what happened; a card leaving the deck does
 * not un-grade it.
 */
export function resumePosition(
  stored: StoredPosition,
  available: readonly string[],
): ResumedPosition {
  const offered = new Set(available)
  const pass = stored.cardIds.filter((cardId) => offered.has(cardId))
  const inPass = new Set(pass)

  return {
    pass,
    passNumber: stored.passNumber,
    grades: stored.grades.filter((graded) => inPass.has(graded.cardId)),
    reviewIds: [...stored.reviewIds],
  }
}

/**
 * Whether a stored session holds any work to pick up.
 *
 * Opening a subject stores a session before a single card is graded, so that
 * the readiness baseline is measured at the one moment it can honestly be
 * measured. That row is not worth resuming: nothing has happened in it, and
 * resuming it would pin the queue as it stood when the page was merely
 * *visited*. A card put back in the queue from `/settings` would then be shut
 * out of the next session opened, which is the opposite of what that button
 * says it does.
 *
 * The opening pass is the whole of the exception. A later pass with nothing
 * graded in it yet is real work — the passes before it sorted the pile — and
 * discarding it would throw the sitting away.
 *
 * Read from the stored grades rather than the resumed ones, so a grade whose
 * card has since left the deck still counts as work done.
 */
export function worthResuming(stored: StoredPosition): boolean {
  return stored.passNumber > 1 || stored.grades.length > 0
}

/**
 * Whether a stored session is this sitting (FR-141).
 *
 * A session belongs to the local day it was worked. Yesterday's pile is not
 * resumed: the due dates beneath it have moved, and the streak and coverage
 * both key on the same boundary. A row dated ahead of today is refused too —
 * it cannot honestly be this sitting, and a clock that has gone backwards is
 * better answered with a fresh session than with someone else's arrangement.
 */
export function resumable(row: { day: string }, today: string): boolean {
  return row.day === today
}

/** The grade scale, re-stated for callers that hold a number from the wire. */
export type { Grade }
