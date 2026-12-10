/**
 * The stack: which cards this sitting holds, and in what order.
 *
 * A session is a subject (FR-136), and until spec 028 that meant every
 * unsuspended card in it, ordered by chapter and then by the id the CSV gave
 * it. The cards' due dates, last grades and FSRS state arrived here and were
 * discarded, so two sittings a day apart were identical whatever happened in
 * the first. This file is where that loop is closed.
 *
 * Two decisions, kept apart because they answer different questions:
 *
 *   - **What the stack holds** (FR-146). A card that has been recalled on
 *     three separate days may rest until FSRS asks for it again; a card short
 *     of that is in the stack whatever its due date says. "Learned" is the
 *     `card_criterion` view's word, not this file's — the view defines it, as
 *     `card_confidence` defines its own, and nothing here re-decides it.
 *   - **What order it comes in** (FR-144). By prospect: what was just missed,
 *     then what has never been seen, then what is being held, and last what
 *     has been failed on many separate days.
 *
 * The ordering is the application's one real editorial decision and it follows
 * the constitution's first principle: the exam, not the retention curve. The
 * day before a subject's exam nothing is held back at all (FR-147), because a
 * feature that improves long-term retention at the cost of exam-day coverage
 * loses.
 */

import { calendarDaysBetween, endOfLocalDay, localDay } from '@/lib/day'
import { pileFor } from '@/lib/scheduler/piles'
import type { Grade } from '@/lib/scheduler/scheduler'

const FSRS_STATE_NEW = 0

/**
 * Separate days of failure after which a card is worked last rather than
 * first (FR-144).
 *
 * A judgement, named here for the same reason `PASS_MINIMUM_LAG` is named
 * there: it is a number somebody chose, and it should be visible and in one
 * place rather than inlined into a comparison. Spec 024's FR-103 is the
 * reasoning — in the time before an exam, a card nearly recalled is a better
 * use of a minute than one that has been missed on three separate days, and
 * the stubborn card still gets its turn once the rest have had theirs.
 *
 * Separate days, not lapses: the piles re-present a failed card within a
 * sitting, so `card_states.lapses` would send a card failed three times in one
 * evening to the back. `card_criterion.failed_days` counts the other thing.
 */
export const STUBBORN_FAILED_DAYS = 3

export type QueueCard = {
  cardId: string
  subjectId: string
  /** Null for a card that has never been scheduled. */
  dueAt: string | null
  state: number
  lastGrade: number | null
  suspended: boolean
}

export type SubjectCard = QueueCard & {
  chapterId: string
  /** For ordering within a band: a pass should read in the chapter's order. */
  chapter: string
  /** The CSV's own id, which is the order the cards were written in. */
  externalId: number
  /** `card_criterion.at_criterion`: recalled on three separate days since its
   * last failure. Read, never re-derived. */
  atCriterion: boolean
  /** `card_criterion.failed_days`: separate days the card was missed on. */
  failedDays: number
}

export type StackScope = {
  subjectId: string
  chapterId?: string
  /** The subject's exam, for FR-147's last full day. Null when unpublished. */
  examDate: string | null
  now: Date
  timeZone: string
}

export type SubjectStack = {
  cards: SubjectCard[]
  /**
   * Cards in scope that are resting. Reported rather than silently subtracted:
   * spec 023 refused to serve part of a subject without saying so, and this is
   * the price of serving part of one (FR-148).
   */
  setAside: number
  /**
   * When the first resting card is due back, so a sitting with nothing left to
   * do can say when there will be. Null when nothing is resting.
   */
  returns: string | null
}

/** The four bands of FR-144, lowest first. */
const SHAKY = 0
const UNSEEN = 1
const HELD = 2
const STUBBORN = 3

function band(card: SubjectCard): number {
  if (card.failedDays >= STUBBORN_FAILED_DAYS) return STUBBORN
  if (card.lastGrade === null || card.state === FSRS_STATE_NEW) return UNSEEN
  // What counts as a miss is `pileFor`'s decision, so the band a card lands in
  // and the pile it was sorted into during the sitting cannot disagree.
  return pileFor(card.lastGrade as Grade) === 'again' ? SHAKY : HELD
}

/**
 * Is today the last full day before this subject's exam?
 *
 * Calendar days in the learner's own timezone, not hours: the question is
 * which day it is, and the device's clock is exactly what FR-039 says must not
 * decide that.
 */
function lastFullDay(examDate: string | null, now: Date, timeZone: string): boolean {
  if (!examDate) return false
  return calendarDaysBetween(localDay(now, timeZone), examDate) === 1
}

/**
 * The sitting's stack: every unsuspended card in scope that is not resting,
 * ordered by prospect.
 *
 * A card with no due date has never been scheduled, so it is never resting —
 * it cannot have reached criterion, and treating a missing date as "far away"
 * would hide an unseen card from the one sitting that should meet it.
 */
export function subjectStack(
  cards: readonly SubjectCard[],
  { subjectId, chapterId, examDate, now, timeZone }: StackScope,
): SubjectStack {
  const endOfToday = endOfLocalDay(now, timeZone).getTime()
  const everything = lastFullDay(examDate, now, timeZone)

  const inScope = cards.filter((card) => {
    if (card.suspended) return false
    if (card.subjectId !== subjectId) return false
    if (chapterId && card.chapterId !== chapterId) return false
    return true
  })

  const resting = (card: SubjectCard): boolean => {
    if (everything) return false
    if (!card.atCriterion) return false
    if (card.dueAt === null) return false
    return new Date(card.dueAt).getTime() > endOfToday
  }

  const working = inScope.filter((card) => !resting(card))
  const rested = inScope.filter(resting)

  const ordered = [...working].sort((left, right) => {
    const byBand = band(left) - band(right)
    if (byBand !== 0) return byBand

    if (left.chapter !== right.chapter) return left.chapter < right.chapter ? -1 : 1
    if (left.externalId !== right.externalId) return left.externalId - right.externalId
    // Deterministic, so the same deck always yields the same session.
    return left.cardId < right.cardId ? -1 : left.cardId > right.cardId ? 1 : 0
  })

  const returns = rested
    .map((card) => card.dueAt)
    .filter((due): due is string => due !== null)
    .sort()[0]

  return { cards: ordered, setAside: rested.length, returns: returns ?? null }
}
