/**
 * How many cards a day each exam actually demands, and when that is more than
 * a person can do.
 *
 * These figures are the honest ones the constitution's fifth principle
 * requires: they are derived from the deck and the calendar, and a shortfall is
 * reported rather than smoothed away (FR-025, FR-026, FR-042).
 */

import { calendarDaysBetween, localDay } from '@/lib/day'

/**
 * The most cards a day this application will claim is achievable. A judgement
 * about people, not a derived quantity, which is why it lives in one place.
 */
export const PRACTICAL_DAILY_CEILING = 40

export type SubjectPaceInput = {
  subjectId: string
  examDate: string | null
  /** Unsuspended cards with no successful scheduled review yet. */
  uncovered: number
}

export type SubjectPace = {
  subjectId: string
  daysLeft: number | null
  requiredPace: number | null
  shortfall: boolean
}

export type PaceOptions = {
  now: Date
  timeZone: string
}

export function subjectPace(
  { subjectId, examDate, uncovered }: SubjectPaceInput,
  { now, timeZone }: PaceOptions,
): SubjectPace {
  if (!examDate) {
    return { subjectId, daysLeft: null, requiredPace: null, shortfall: false }
  }

  // Never below one, so the day of the exam still asks for the work rather
  // than dividing by zero.
  const daysLeft = Math.max(1, calendarDaysBetween(localDay(now, timeZone), examDate))
  const requiredPace = Math.ceil(uncovered / daysLeft)

  return {
    subjectId,
    daysLeft,
    requiredPace,
    shortfall: requiredPace > PRACTICAL_DAILY_CEILING,
  }
}

/**
 * Today's target: the day's scheduled work, plus the share of still-unseen
 * cards each upcoming exam needs if it is to be covered in time.
 *
 * `scheduledToday` is the whole day's review load — what has been done today
 * as well as what is still outstanding — not merely what is left. A target
 * computed from the outstanding cards alone would shrink with every card
 * answered, and a goal that retreats as it is approached is no goal at all.
 */
export function dailyTarget(
  scheduledToday: number,
  subjects: readonly SubjectPaceInput[],
  options: PaceOptions,
): number {
  return subjects.reduce(
    (total, subject) => total + (subjectPace(subject, options).requiredPace ?? 0),
    scheduledToday,
  )
}
