import { describe, expect, it } from 'vitest'
import {
  calendarDaysBetween,
  daysUntilLocalDay,
  endOfLocalDay,
  localDay,
  startOfLocalDay,
} from '@/lib/day'

const LONDON = 'Europe/London'
const NEW_YORK = 'America/New_York'

describe('localDay', () => {
  it('uses the given timezone, not the host clock', () => {
    // 01:30 UTC on 14 Nov is still 13 Nov in New York.
    const instant = new Date('2026-11-14T01:30:00.000Z')
    expect(localDay(instant, LONDON)).toBe('2026-11-14')
    expect(localDay(instant, NEW_YORK)).toBe('2026-11-13')
  })

  it('handles British Summer Time', () => {
    // 23:30 UTC in June is 00:30 the next day in London.
    expect(localDay(new Date('2026-06-15T23:30:00.000Z'), LONDON)).toBe('2026-06-16')
  })

  it('treats midnight as the start of the new day, not the end of the old one', () => {
    expect(localDay(new Date('2026-11-14T00:00:00.000Z'), LONDON)).toBe('2026-11-14')
  })
})

describe('startOfLocalDay', () => {
  it('resolves to midnight UTC when London is on GMT', () => {
    expect(startOfLocalDay('2026-11-14', LONDON).toISOString()).toBe('2026-11-14T00:00:00.000Z')
  })

  it('resolves to 23:00 the previous day when London is on BST', () => {
    expect(startOfLocalDay('2026-06-16', LONDON).toISOString()).toBe('2026-06-15T23:00:00.000Z')
  })

  it('resolves correctly for a timezone behind UTC', () => {
    expect(startOfLocalDay('2026-11-14', NEW_YORK).toISOString()).toBe('2026-11-14T05:00:00.000Z')
  })
})

describe('endOfLocalDay', () => {
  it('is the last millisecond of the local day', () => {
    const end = endOfLocalDay(new Date('2026-11-14T09:00:00.000Z'), LONDON)
    expect(end.toISOString()).toBe('2026-11-14T23:59:59.999Z')
  })

  it('is always after the instant it is derived from', () => {
    const instant = new Date('2026-06-15T23:30:00.000Z')
    expect(endOfLocalDay(instant, LONDON).getTime()).toBeGreaterThan(instant.getTime())
  })
})

describe('daysUntilLocalDay', () => {
  it('counts whole and fractional days to the start of the target day', () => {
    const now = new Date('2026-11-13T09:00:00.000Z')
    // Start of 14 Nov London is 15 hours away.
    expect(daysUntilLocalDay(now, '2026-11-14', LONDON)).toBeCloseTo(15 / 24, 5)
  })

  it('is 31 days from 13 November to the COMP0066 exam on 14 December', () => {
    const now = new Date('2026-11-13T00:00:00.000Z')
    expect(Math.floor(daysUntilLocalDay(now, '2026-12-14', LONDON))).toBe(31)
  })

  it('goes negative once the target day has started', () => {
    const now = new Date('2026-12-14T10:00:00.000Z')
    expect(daysUntilLocalDay(now, '2026-12-14', LONDON)).toBeLessThan(0)
  })
})

describe('calendarDaysBetween', () => {
  it('counts calendar days regardless of the time of day', () => {
    // The planning figure the readiness view uses: 13 November to 14 December
    // is 31 days whether it is computed at breakfast or at midnight.
    expect(calendarDaysBetween('2026-11-13', '2026-12-14')).toBe(31)
    expect(calendarDaysBetween('2026-11-13', '2026-12-15')).toBe(32)
  })

  it('is zero for the same day and negative once the day has passed', () => {
    expect(calendarDaysBetween('2026-11-13', '2026-11-13')).toBe(0)
    expect(calendarDaysBetween('2026-12-20', '2026-12-14')).toBe(-6)
  })

  it('is unaffected by a daylight saving transition in between', () => {
    // British Summer Time ends on 25 October 2026.
    expect(calendarDaysBetween('2026-10-24', '2026-10-26')).toBe(2)
  })
})
