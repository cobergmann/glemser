/**
 * T056 — the session summary's arithmetic, before the screen that shows it.
 */

import { describe, expect, it } from 'vitest'
import {
  accuracy,
  pileOutcome,
  readinessMovement,
  type SubjectConfidence,
} from '@/lib/activity/summary'

function subject(subjectId: string, name: string, confident: number): SubjectConfidence {
  return { subjectId, subject: name, confident }
}

describe('accuracy', () => {
  it('is the share graded Good or Easy', () => {
    expect(accuracy([3, 4, 1, 2])).toBe(0.5)
  })

  it('counts Hard as wrong, because the card was not recalled cleanly', () => {
    expect(accuracy([2, 2])).toBe(0)
  })

  it('is null when nothing was recorded, not zero', () => {
    // A session whose grades never reached the database has no accuracy to
    // report. Nought per cent would read as having got everything wrong.
    expect(accuracy([])).toBeNull()
  })

  it('is one when every grade was Good or better', () => {
    expect(accuracy([3, 4, 3])).toBe(1)
  })
})

describe('readinessMovement', () => {
  const before = [subject('prog', 'Programming', 4), subject('algo', 'Algorithmics', 9)]

  it('reports before and after for the subjects the session touched', () => {
    const after = [subject('prog', 'Programming', 7), subject('algo', 'Algorithmics', 9)]

    expect(readinessMovement(before, after, new Set(['prog']))).toEqual([
      { subject: 'Programming', confidentBefore: 4, confidentAfter: 7 },
    ])
  })

  it('reports a subject that did not move rather than dropping it', () => {
    const after = [subject('prog', 'Programming', 4)]

    expect(readinessMovement(before, after, new Set(['prog']))).toEqual([
      { subject: 'Programming', confidentBefore: 4, confidentAfter: 4 },
    ])
  })

  it('reports a fall as it stands', () => {
    // A lapse can take a card back out of confident. The summary says so.
    const after = [subject('prog', 'Programming', 2)]

    expect(readinessMovement(before, after, new Set(['prog']))).toEqual([
      { subject: 'Programming', confidentBefore: 4, confidentAfter: 2 },
    ])
  })

  it('treats a subject that did not exist at the start as starting from zero', () => {
    const after = [subject('stats', 'Statistics', 1)]

    expect(readinessMovement(before, after, new Set(['stats']))).toEqual([
      { subject: 'Statistics', confidentBefore: 0, confidentAfter: 1 },
    ])
  })

  it('keeps the order of the readiness view', () => {
    const after = [subject('prog', 'Programming', 4), subject('algo', 'Algorithmics', 10)]

    expect(
      readinessMovement(before, after, new Set(['algo', 'prog'])).map((row) => row.subject),
    ).toEqual(['Programming', 'Algorithmics'])
  })

  it('is empty when the session touched nothing', () => {
    expect(readinessMovement(before, before, new Set())).toEqual([])
  })
})

/** Spec 023: which pile each card finished the session in (FR-135). */
describe('pileOutcome', () => {
  it('counts a card once, by its last grade', () => {
    // Failed in pass one, cleared in pass two: cleared, and not both.
    expect(
      pileOutcome([
        { cardId: 'a', grade: 1 },
        { cardId: 'b', grade: 3 },
        { cardId: 'a', grade: 3 },
      ]),
    ).toEqual({ cleared: 2, carried: 0 })
  })

  it('carries a card whose last grade still sends it back', () => {
    expect(
      pileOutcome([
        { cardId: 'a', grade: 3 },
        { cardId: 'a', grade: 2 },
      ]),
    ).toEqual({ cleared: 0, carried: 1 })
  })

  it('counts Hard as carried, matching how the pile sorts it', () => {
    expect(pileOutcome([{ cardId: 'a', grade: 2 }])).toEqual({ cleared: 0, carried: 1 })
  })

  it('reports nothing for a session whose grades never reached the database', () => {
    expect(pileOutcome([])).toEqual({ cleared: 0, carried: 0 })
  })
})
