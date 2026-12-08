/**
 * The pass: one walk through a pile, and what the piles become next.
 *
 * This is the stack of cards on the desk (Principle II). A pass shows each
 * card in it once; grading sorts the card into the pile that is cleared or the
 * pile going again; the pile going again is the next pass. Nothing here knows
 * about dates, FSRS or the network — a pass is an arrangement of card ids, and
 * it is unit-tested as one.
 *
 * Why a card is never re-shown inside a pass, and why that is the honest
 * reading of FR-131 rather than a dodge: a repeat inside a pass would have to
 * come after some number of intervening cards, and the number available
 * shrinks as the pass is worked through. The physical method does not do this
 * either — a card goes onto the left pile and is not drawn again until the
 * pile is picked up. So the lag between a card's two sightings is decided at
 * the pass boundary, by `decideNextPass`, which is the one place it can be
 * guaranteed.
 */

import { Grades, type Grade } from '@/lib/scheduler/scheduler'

/**
 * The fewest other cards that must come between one sighting of a card and
 * the next.
 *
 * A judgement, not a derived quantity, which is why it is named and lives
 * here alone — the precedent is `PRACTICAL_DAILY_CEILING`. Ten is chosen
 * against Karpicke and Roediger (2007), whose schedules used lags of one,
 * five and nine intervening items and whose massed condition — a lag of zero —
 * came last at every retention interval they tested, below even a single
 * spaced test. Ten clears their longest tested lag by one.
 */
export const PASS_MINIMUM_LAG = 10

export type Pile = 'cleared' | 'again'

/**
 * Which pile a grade sorts into.
 *
 * Good and Easy clear; Again and Hard go again. This is the whole of the
 * sort, and it is derived from the grade rather than chosen by the learner
 * (FR-128) — there is no "I know this" control, because when learners decide
 * for themselves which cards to drop, the measured benefit of retrieval
 * practice disappears.
 */
export function pileFor(grade: Grade): Pile {
  return grade >= Grades.Good ? 'cleared' : 'again'
}

export type GradedCard = {
  cardId: string
  grade: Grade
}

export type PassOutcome = {
  cleared: string[]
  /** In the order they were graded: this is the next pass, unchanged. */
  again: string[]
}

/**
 * The two piles a finished pass leaves.
 *
 * The order cards were failed in is kept, and kept deliberately. A card
 * failed early in a pass has the rest of that pass between it and its next
 * sighting; a card failed last has the whole of the next pass. Preserving the
 * order is therefore what makes the lag guarantee in `decideNextPass`
 * true for every card and not merely for the average one.
 */
export function sortPass(graded: readonly GradedCard[]): PassOutcome {
  const cleared: string[] = []
  const again: string[] = []

  for (const card of graded) {
    if (pileFor(card.grade) === 'cleared') cleared.push(card.cardId)
    else again.push(card.cardId)
  }

  return { cleared, again }
}

/** Why a session ended: the pile emptied, or it got too small to space. */
export type StopReason = 'cleared' | 'too-few'

export type PassDecision =
  { next: 'run'; cards: string[] } | { next: 'stop'; reason: StopReason; carried: string[] }

/**
 * Whether the pile going again may be worked again now, or carries (FR-132).
 *
 * With the failure order preserved, the worst-placed card in a pass of `n` is
 * the one failed last, which is shown last again: `n - 1` other cards come
 * between its two sightings. So a pass of `PASS_MINIMUM_LAG + 1` is the
 * smallest that keeps the guarantee for every card, and anything smaller is
 * the massed condition arriving by degrees. The session stops there and the
 * remainder opens the next one, which is also the arrangement the evidence
 * prefers: one correct recall in each of three sittings beats three in one.
 *
 * The opening pass is not decided here, and runs whatever its size — a
 * six-card subject repeats nothing within its first pass, so there is no lag
 * to protect yet.
 */
export function decideNextPass(again: readonly string[]): PassDecision {
  if (again.length === 0) return { next: 'stop', reason: 'cleared', carried: [] }
  if (again.length <= PASS_MINIMUM_LAG) {
    return { next: 'stop', reason: 'too-few', carried: [...again] }
  }
  return { next: 'run', cards: [...again] }
}

export type PassTally = {
  cleared: number
  again: number
  /** Cards in this pass not yet reached. */
  untouched: number
  total: number
}

/**
 * The three segments of the pile bar, for the pass in progress (FR-129).
 *
 * Counts rather than a percentage: the constitution asks for a stack or a
 * proportion, and a stack is what the learner is replacing.
 */
export function passTally(passSize: number, graded: readonly Grade[]): PassTally {
  let cleared = 0
  let again = 0

  for (const grade of graded) {
    if (pileFor(grade) === 'cleared') cleared += 1
    else again += 1
  }

  return {
    cleared,
    again,
    // Clamped: a grade buffered for a card no longer in the pass would
    // otherwise drive this below zero and invert the bar.
    untouched: Math.max(0, passSize - cleared - again),
    total: passSize,
  }
}
