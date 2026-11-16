/**
 * The streak (FR-040, FR-041, T054).
 *
 * A run of consecutive days on which at least one *scheduled* review was
 * completed, counted in the learner's own timezone. Drills are not in it: the
 * caller passes only days with scheduled reviews, which is what the
 * `daily_activity` view separates them for. Cramming is useful and it is not
 * the habit this number is about.
 *
 * Two rules the spec is explicit about, and both are easy to get wrong:
 *
 *   - There is no freeze, no rest day and no repair (FR-041). A missed day
 *     ends the run, full stop, and the only way to a long streak is to have
 *     studied on those days.
 *   - Today counts once a scheduled review has been completed, and until then
 *     it is neither counted nor held against the learner: the day is still
 *     in progress. So a run that ended yesterday is reported as it stands,
 *     with `countsToday` false so the interface can say which it is rather
 *     than implying today is done.
 *
 * That is not a recovery mechanism. Nothing is restored and no miss is
 * forgiven; the day simply has not finished yet.
 */

import { addCalendarDays } from '@/lib/day'

export type Streak = {
  /** Consecutive days studied, ending today or yesterday. Zero after a miss. */
  days: number
  /** A scheduled review has been completed today, so today is in the count. */
  countsToday: boolean
}

/**
 * `activeDays` are local calendar dates (`YYYY-MM-DD`) with at least one
 * scheduled review. Order and duplicates do not matter.
 */
export function streak(activeDays: Iterable<string>, today: string): Streak {
  const active = new Set(activeDays)
  const countsToday = active.has(today)

  let cursor = countsToday ? today : addCalendarDays(today, -1)
  let days = 0

  while (active.has(cursor)) {
    days += 1
    cursor = addCalendarDays(cursor, -1)
  }

  return { days, countsToday }
}
