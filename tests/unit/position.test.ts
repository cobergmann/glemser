import { describe, expect, it } from 'vitest'
import {
  freshPosition,
  positionSchema,
  resumable,
  resumePosition,
  worthResuming,
  type StoredPosition,
} from '@/lib/study/position'
import { Grades } from '@/lib/scheduler/scheduler'

const ids = (count: number, prefix = 'c') =>
  Array.from({ length: count }, (_, index) => `${prefix}${index}`)

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

describe('a fresh position', () => {
  it('opens on the first card of the first pass with nothing graded', () => {
    const position = freshPosition(ids(5))

    expect(position.passNumber).toBe(1)
    expect(position.cardIds).toEqual(ids(5))
    expect(position.grades).toEqual([])
    expect(position.reviewIds).toEqual([])
  })
})

describe('resuming a position', () => {
  it('returns the pass, its number and the grades given so far', () => {
    const stored: StoredPosition = {
      passNumber: 2,
      cardIds: ['a', 'b', 'c', 'd'],
      grades: [
        { cardId: 'a', grade: Grades.Good },
        { cardId: 'b', grade: Grades.Again },
      ],
      reviewIds: [uuid(1), uuid(2)],
    }

    const resumed = resumePosition(stored, ['a', 'b', 'c', 'd'])

    expect(resumed.pass).toEqual(['a', 'b', 'c', 'd'])
    expect(resumed.passNumber).toBe(2)
    expect(resumed.grades).toEqual(stored.grades)
    expect(resumed.reviewIds).toEqual(stored.reviewIds)
  })

  it('lands on the card after the last one graded', () => {
    const stored: StoredPosition = {
      passNumber: 1,
      cardIds: ids(30),
      grades: ids(15).map((cardId) => ({ cardId, grade: Grades.Good })),
      reviewIds: [],
    }

    const resumed = resumePosition(stored, ids(30))

    // The index is the count of grades, never stored beside them: a pass is
    // graded in order, so the two cannot disagree.
    expect(resumed.grades).toHaveLength(15)
    expect(resumed.pass[resumed.grades.length]).toBe('c15')
  })

  it('drops a card that has left the deck, shortening the pass', () => {
    const stored: StoredPosition = {
      passNumber: 1,
      cardIds: ['a', 'b', 'c', 'd'],
      grades: [{ cardId: 'a', grade: Grades.Good }],
      reviewIds: [],
    }

    // `c` suspended on another device since the session was left.
    const resumed = resumePosition(stored, ['a', 'b', 'd'])

    expect(resumed.pass).toEqual(['a', 'b', 'd'])
  })

  it('drops the grade of a card that has left, so the next card is still the right one', () => {
    const stored: StoredPosition = {
      passNumber: 1,
      cardIds: ['a', 'b', 'c', 'd'],
      grades: [
        { cardId: 'a', grade: Grades.Good },
        { cardId: 'b', grade: Grades.Good },
        { cardId: 'c', grade: Grades.Again },
      ],
      reviewIds: [],
    }

    const resumed = resumePosition(stored, ['a', 'b', 'd'])

    expect(resumed.pass).toEqual(['a', 'b', 'd'])
    expect(resumed.grades.map((graded) => graded.cardId)).toEqual(['a', 'b'])
    expect(resumed.pass[resumed.grades.length]).toBe('d')
  })

  it('keeps the review ids of grades already stored, whatever happened to the cards', () => {
    const stored: StoredPosition = {
      passNumber: 1,
      cardIds: ['a', 'b'],
      grades: [{ cardId: 'a', grade: Grades.Good }],
      reviewIds: [uuid(1)],
    }

    // The card is gone but the grade happened and the summary must still count
    // it: `reviews` is the record, and these are its keys.
    const resumed = resumePosition(stored, ['b'])

    expect(resumed.reviewIds).toEqual([uuid(1)])
  })

  it('reports a pass whose every card was graded, so the boundary can be derived', () => {
    const stored: StoredPosition = {
      passNumber: 1,
      cardIds: ['a', 'b'],
      grades: [
        { cardId: 'a', grade: Grades.Good },
        { cardId: 'b', grade: Grades.Again },
      ],
      reviewIds: [],
    }

    const resumed = resumePosition(stored, ['a', 'b'])

    expect(resumed.grades.length >= resumed.pass.length).toBe(true)
  })

  it('survives a pass whose cards have all left', () => {
    const stored: StoredPosition = {
      passNumber: 3,
      cardIds: ['a', 'b'],
      grades: [],
      reviewIds: [],
    }

    const resumed = resumePosition(stored, ['z'])

    expect(resumed.pass).toEqual([])
    expect(resumed.grades).toEqual([])
  })
})

describe('whether a stored session holds any work', () => {
  it('finds nothing to resume in an opening pass with nothing graded', () => {
    // Opening a subject stores a session before the first card is graded, to
    // measure the baseline. Resuming that would pin the queue to the moment
    // the page was visited — so a card put back in the queue meanwhile would
    // be shut out of the next session opened.
    expect(worthResuming(freshPosition(['a', 'b']))).toBe(false)
  })

  it('resumes an opening pass once a card has been graded', () => {
    expect(
      worthResuming({
        passNumber: 1,
        cardIds: ['a', 'b'],
        grades: [{ cardId: 'a', grade: Grades.Good }],
        reviewIds: [],
      }),
    ).toBe(true)
  })

  it('resumes a later pass even with nothing graded in it yet', () => {
    // The passes before it sorted the pile. Throwing this away would throw
    // the sitting away.
    expect(worthResuming({ passNumber: 2, cardIds: ['a'], grades: [], reviewIds: [] })).toBe(true)
  })
})

describe('whether a stored session may be resumed', () => {
  it('resumes a session worked today', () => {
    expect(resumable({ day: '2026-12-09' }, '2026-12-09')).toBe(true)
  })

  it('refuses one left on an earlier day', () => {
    expect(resumable({ day: '2026-12-08' }, '2026-12-09')).toBe(false)
  })

  it('refuses one dated ahead of today, which cannot honestly be this sitting', () => {
    expect(resumable({ day: '2026-12-10' }, '2026-12-09')).toBe(false)
  })
})

describe('the stored shape', () => {
  it('accepts a position the runner would write', () => {
    const parsed = positionSchema.safeParse({
      passNumber: 2,
      cardIds: [uuid(1)],
      grades: [{ cardId: uuid(1), grade: 3 }],
      reviewIds: [uuid(2)],
    })

    expect(parsed.success).toBe(true)
  })

  it('rejects a grade outside the FSRS scale', () => {
    const parsed = positionSchema.safeParse({
      passNumber: 1,
      cardIds: [uuid(1)],
      grades: [{ cardId: uuid(1), grade: 5 }],
      reviewIds: [],
    })

    expect(parsed.success).toBe(false)
  })

  it('rejects a pass number below one', () => {
    expect(
      positionSchema.safeParse({ passNumber: 0, cardIds: [], grades: [], reviewIds: [] }).success,
    ).toBe(false)
  })

  it('rejects a card id that is not a uuid', () => {
    expect(
      positionSchema.safeParse({
        passNumber: 1,
        cardIds: ['not-a-uuid'],
        grades: [],
        reviewIds: [],
      }).success,
    ).toBe(false)
  })
})
