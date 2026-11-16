/**
 * T054 — the streak, before the screen that shows it.
 *
 * The two cases that matter are the spec's own acceptance scenarios: a run of
 * consecutive days counts, and a missed day resets it to zero with nothing
 * offered to repair it (FR-040, FR-041).
 */

import { describe, expect, it } from 'vitest'
import { streak } from '@/lib/activity/streak'

describe('streak', () => {
  it('counts consecutive days ending today', () => {
    const run = streak(['2026-11-14', '2026-11-15', '2026-11-16'], '2026-11-16')

    expect(run.days).toBe(3)
    expect(run.countsToday).toBe(true)
  })

  it('is one on the first day studied', () => {
    expect(streak(['2026-11-16'], '2026-11-16')).toEqual({ days: 1, countsToday: true })
  })

  it('keeps a run that ended yesterday, and says today is not in it', () => {
    // The day is still in progress. Reporting zero here would be wrong, and
    // counting today would claim work that has not been done.
    const run = streak(['2026-11-14', '2026-11-15'], '2026-11-16')

    expect(run.days).toBe(2)
    expect(run.countsToday).toBe(false)
  })

  it('resets to zero after a missed day', () => {
    // Studied up to the 14th, nothing on the 15th: by the 16th it is gone,
    // and no freeze or rest day brings it back (FR-041).
    expect(streak(['2026-11-13', '2026-11-14'], '2026-11-16')).toEqual({
      days: 0,
      countsToday: false,
    })
  })

  it('starts again at one when today breaks a silence', () => {
    const run = streak(['2026-11-10', '2026-11-16'], '2026-11-16')

    expect(run.days).toBe(1)
    expect(run.countsToday).toBe(true)
  })

  it('is zero with no history at all', () => {
    expect(streak([], '2026-11-16')).toEqual({ days: 0, countsToday: false })
  })

  it('crosses a month boundary', () => {
    const run = streak(['2026-10-30', '2026-10-31', '2026-11-01'], '2026-11-01')

    expect(run.days).toBe(3)
  })

  it('crosses a clock change without losing a day', () => {
    // The UK moved off BST on 25 October 2026.
    const run = streak(['2026-10-24', '2026-10-25', '2026-10-26'], '2026-10-26')

    expect(run.days).toBe(3)
  })

  it('ignores a day dated ahead of today', () => {
    // A device clock an hour fast can date a review into tomorrow. It must
    // not pad the run.
    const run = streak(['2026-11-15', '2026-11-16', '2026-11-17'], '2026-11-16')

    expect(run.days).toBe(2)
  })

  it('is unmoved by duplicates and disorder', () => {
    const run = streak(['2026-11-16', '2026-11-15', '2026-11-16'], '2026-11-16')

    expect(run.days).toBe(2)
  })
})
