import { describe, expect, it } from 'vitest'
import {
  PASS_MINIMUM_LAG,
  decideNextPass,
  pileFor,
  passTally,
  sortPass,
} from '@/lib/scheduler/piles'
import { Grades } from '@/lib/scheduler/scheduler'

const ids = (count: number, prefix = 'c') =>
  Array.from({ length: count }, (_, index) => `${prefix}${index}`)

describe('sorting a card by its grade', () => {
  it('puts Good and Easy in the cleared pile', () => {
    expect(pileFor(Grades.Good)).toBe('cleared')
    expect(pileFor(Grades.Easy)).toBe('cleared')
  })

  it('puts Again and Hard in the pile going again', () => {
    expect(pileFor(Grades.Again)).toBe('again')
    expect(pileFor(Grades.Hard)).toBe('again')
  })
})

describe('sorting a pass', () => {
  it('splits the graded cards into two piles, keeping the order they were graded', () => {
    const outcome = sortPass([
      { cardId: 'a', grade: Grades.Good },
      { cardId: 'b', grade: Grades.Again },
      { cardId: 'c', grade: Grades.Easy },
      { cardId: 'd', grade: Grades.Hard },
    ])

    expect(outcome.cleared).toEqual(['a', 'c'])
    expect(outcome.again).toEqual(['b', 'd'])
  })

  it('reports every card exactly once', () => {
    const graded = ids(7).map((cardId, index) => ({
      cardId,
      grade: index % 2 === 0 ? Grades.Good : Grades.Again,
    }))
    const outcome = sortPass(graded)

    expect(outcome.cleared.length + outcome.again.length).toBe(7)
  })
})

describe('deciding whether another pass may run', () => {
  it('stops because the subject is through when nothing is going again', () => {
    expect(decideNextPass([])).toEqual({ next: 'stop', reason: 'cleared', carried: [] })
  })

  it('runs another pass when the pile can still be spaced', () => {
    const again = ids(PASS_MINIMUM_LAG + 1)
    expect(decideNextPass(again)).toEqual({ next: 'run', cards: again })
  })

  it('stops rather than massing when the pile is down to the lag itself', () => {
    const again = ids(PASS_MINIMUM_LAG)
    expect(decideNextPass(again)).toEqual({
      next: 'stop',
      reason: 'too-few',
      carried: again,
    })
  })

  it('carries exactly the cards still going again', () => {
    const decision = decideNextPass(['x', 'y', 'z'])
    expect(decision).toEqual({ next: 'stop', reason: 'too-few', carried: ['x', 'y', 'z'] })
  })

  it('preserves the order cards were failed in, so a card failed late is seen late again', () => {
    const again = ids(PASS_MINIMUM_LAG + 1)
    const decision = decideNextPass(again)
    expect(decision.next === 'run' && decision.cards).toEqual(again)
  })
})

describe('the opening pass', () => {
  it('runs at any size, because nothing repeats inside a pass', () => {
    // A six-card subject is a legitimate first pass; it is only a *later*
    // pass below the lag that would mass.
    const outcome = sortPass(ids(6).map((cardId) => ({ cardId, grade: Grades.Good })))
    expect(outcome.cleared).toHaveLength(6)
    expect(decideNextPass(outcome.again)).toEqual({
      next: 'stop',
      reason: 'cleared',
      carried: [],
    })
  })
})

describe('the pile bar', () => {
  it('counts cleared, going again and not yet seen in this pass', () => {
    expect(passTally(10, [Grades.Good, Grades.Again, Grades.Easy])).toEqual({
      cleared: 2,
      again: 1,
      untouched: 7,
      total: 10,
    })
  })

  it('never reports a negative remainder when every card is graded', () => {
    expect(passTally(2, [Grades.Good, Grades.Hard])).toEqual({
      cleared: 1,
      again: 1,
      untouched: 0,
      total: 2,
    })
  })
})
