import { describe, expect, it } from 'vitest'
import { PRACTICAL_DAILY_CEILING, subjectPace } from '@/lib/scheduler/pace'

const TZ = 'Europe/London'
const NOW = new Date('2026-11-13T09:00:00.000Z')
const opts = { now: NOW, timeZone: TZ }

describe('subjectPace', () => {
  it('spreads the uncovered cards over the days remaining', () => {
    // 53 COMP0066 cards, 31 days to 14 December: two a day covers it.
    const pace = subjectPace({ subjectId: 'prog', examDate: '2026-12-14', uncovered: 53 }, opts)
    expect(pace.daysLeft).toBe(31)
    expect(pace.requiredPace).toBe(2)
    expect(pace.shortfall).toBe(false)
  })

  it('has no pace to report when the subject has no exam date', () => {
    const pace = subjectPace({ subjectId: 'algo', examDate: null, uncovered: 26 }, opts)
    expect(pace.daysLeft).toBeNull()
    expect(pace.requiredPace).toBeNull()
    expect(pace.shortfall).toBe(false)
  })

  it('needs no pace once everything is covered', () => {
    const pace = subjectPace({ subjectId: 'prog', examDate: '2026-12-14', uncovered: 0 }, opts)
    expect(pace.requiredPace).toBe(0)
    expect(pace.shortfall).toBe(false)
  })

  it('never divides by zero on the day of the exam', () => {
    const pace = subjectPace({ subjectId: 'prog', examDate: '2026-11-13', uncovered: 10 }, opts)
    expect(pace.daysLeft).toBe(1)
    expect(pace.requiredPace).toBe(10)
  })

  it('reports a shortfall when the required pace is beyond what a person can sustain', () => {
    const pace = subjectPace({ subjectId: 'prog', examDate: '2026-11-15', uncovered: 500 }, opts)
    expect(pace.requiredPace).toBeGreaterThan(PRACTICAL_DAILY_CEILING)
    expect(pace.shortfall).toBe(true)
  })

  it('rounds up, because a fraction of a card is still a card', () => {
    const pace = subjectPace({ subjectId: 'prog', examDate: '2026-11-23', uncovered: 11 }, opts)
    expect(pace.daysLeft).toBe(10)
    expect(pace.requiredPace).toBe(2)
  })
})
