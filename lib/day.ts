/**
 * Day arithmetic in the learner's own timezone.
 *
 * The day boundary is midnight where the learner is, not where the server or
 * the device happens to be, so a laptop in London and a phone elsewhere agree
 * on what "today" means for due dates, streaks and targets (FR-039).
 */

export const DAY_MS = 86_400_000

type ZonedParts = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

function partsInZone(instant: Date, timeZone: string): ZonedParts {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  const found: Record<string, string> = {}
  for (const part of formatter.formatToParts(instant)) {
    if (part.type !== 'literal') found[part.type] = part.value
  }

  return {
    year: Number(found.year),
    month: Number(found.month),
    day: Number(found.day),
    // Some engines render midnight as hour 24 under an h23 request.
    hour: Number(found.hour) % 24,
    minute: Number(found.minute),
    second: Number(found.second),
  }
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/** The local calendar date of an instant, as `YYYY-MM-DD`. */
export function localDay(instant: Date, timeZone: string): string {
  const parts = partsInZone(instant, timeZone)
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`
}

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = partsInZone(instant, timeZone)
  const asIfUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )
  const whole = instant.getTime() - (instant.getTime() % 1000)
  return asIfUtc - whole
}

/** The instant at which a given local calendar date begins. */
export function startOfLocalDay(day: string, timeZone: string): Date {
  const [year, month, date] = day.split('-').map(Number)
  const naive = Date.UTC(year, month - 1, date, 0, 0, 0)

  // Two passes settle the offset even when the guess lands on the far side of
  // a daylight-saving transition.
  let instant = naive
  for (let pass = 0; pass < 2; pass += 1) {
    instant = naive - zoneOffsetMs(new Date(instant), timeZone)
  }
  return new Date(instant)
}

/** The instant at which the local day containing `instant` began. */
export function startOfLocalDayOf(instant: Date, timeZone: string): Date {
  return startOfLocalDay(localDay(instant, timeZone), timeZone)
}

/** The last millisecond of the local day containing `instant`. */
export function endOfLocalDay(instant: Date, timeZone: string): Date {
  const start = startOfLocalDayOf(instant, timeZone)
  // Midday tomorrow is safely inside the next local day whichever way the
  // clocks moved.
  const nextDay = localDay(new Date(start.getTime() + DAY_MS * 1.5), timeZone)
  return new Date(startOfLocalDay(nextDay, timeZone).getTime() - 1)
}

/**
 * Fractional days from `now` until a local day begins. Negative once that day
 * has started. This is the real time remaining, which is what the exam clamp
 * needs.
 */
export function daysUntilLocalDay(now: Date, day: string, timeZone: string): number {
  return (startOfLocalDay(day, timeZone).getTime() - now.getTime()) / DAY_MS
}

/**
 * The local calendar date `delta` days from `day`, as `YYYY-MM-DD`.
 *
 * Calendar arithmetic, done on the date parts in UTC so that a clock change
 * inside the span cannot add or drop a day. Walking a streak backwards needs
 * exactly this and nothing about instants.
 */
export function addCalendarDays(day: string, delta: number): string {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date + delta)).toISOString().slice(0, 10)
}

/**
 * Whole calendar days between two local dates, independent of the time of day
 * and immune to daylight saving. This is the planning figure the readiness view
 * reports, which is why it differs from `daysUntilLocalDay`.
 */
export function calendarDaysBetween(fromDay: string, toDay: string): number {
  const [fromYear, fromMonth, fromDate] = fromDay.split('-').map(Number)
  const [toYear, toMonth, toDate] = toDay.split('-').map(Number)
  const from = Date.UTC(fromYear, fromMonth - 1, fromDate)
  const to = Date.UTC(toYear, toMonth - 1, toDate)
  return Math.round((to - from) / DAY_MS)
}
