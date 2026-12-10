import { describe, expect, it } from 'vitest'
import { subjectStack, type SubjectCard, type StackScope } from '@/lib/scheduler/queue'

const TZ = 'Europe/London'
const NOW = new Date('2026-11-14T09:00:00.000Z')
const EXAM = '2026-12-14'

/**
 * A card already learned and resting: recalled on three separate days, not
 * failed, and not due for months. Every case below is this card with one
 * thing changed, so what each test is about is the override and nothing else.
 */
function subjectCard(
  partial: Partial<SubjectCard> & { cardId: string; externalId: number },
): SubjectCard {
  return {
    subjectId: 'prog',
    chapterId: 'collections',
    chapter: 'Collections',
    dueAt: '2027-06-01T09:00:00.000Z',
    state: 2,
    lastGrade: 3,
    suspended: false,
    atCriterion: true,
    failedDays: 0,
    ...partial,
  }
}

/** In the stack: short of criterion, so its due date is beside the point. */
function working(
  partial: Partial<SubjectCard> & { cardId: string; externalId: number },
): SubjectCard {
  return subjectCard({ atCriterion: false, ...partial })
}

function scope(partial: Partial<StackScope> = {}): StackScope {
  return { subjectId: 'prog', examDate: EXAM, now: NOW, timeZone: TZ, ...partial }
}

describe('ordering by prospect (FR-144)', () => {
  it('opens with what was failed last time, then unseen, then held, then stubborn', () => {
    const stack = subjectStack(
      [
        working({ cardId: 'held', externalId: 1, lastGrade: 3 }),
        working({ cardId: 'stubborn', externalId: 2, lastGrade: 1, failedDays: 3 }),
        working({ cardId: 'unseen', externalId: 3, state: 0, lastGrade: null, dueAt: null }),
        working({ cardId: 'shaky', externalId: 4, lastGrade: 1 }),
      ],
      scope(),
    )
    expect(stack.cards.map((card) => card.cardId)).toEqual(['shaky', 'unseen', 'held', 'stubborn'])
  })

  it('counts a card graded Hard as one that was missed', () => {
    const stack = subjectStack(
      [
        working({ cardId: 'good', externalId: 1, lastGrade: 3 }),
        working({ cardId: 'hard', externalId: 2, lastGrade: 2 }),
      ],
      scope(),
    )
    expect(stack.cards[0].cardId).toBe('hard')
  })

  it('sends a card failed on three separate days to the back, even failed last', () => {
    const stack = subjectStack(
      [
        working({ cardId: 'stubborn', externalId: 1, lastGrade: 1, failedDays: 4 }),
        working({ cardId: 'shaky', externalId: 2, lastGrade: 1, failedDays: 2 }),
      ],
      scope(),
    )
    expect(stack.cards.map((card) => card.cardId)).toEqual(['shaky', 'stubborn'])
  })

  it('keeps deck order inside a band, so related cards stay together', () => {
    const stack = subjectStack(
      [
        working({ cardId: 'g1', externalId: 9, chapterId: 'generics', chapter: 'Generics' }),
        working({ cardId: 'c2', externalId: 2 }),
        working({ cardId: 'c1', externalId: 1 }),
      ],
      scope(),
    )
    expect(stack.cards.map((card) => card.cardId)).toEqual(['c1', 'c2', 'g1'])
  })

  it('orders deterministically when two cards share an external id', () => {
    const cards = [working({ cardId: 'b', externalId: 1 }), working({ cardId: 'a', externalId: 1 })]
    expect(subjectStack(cards, scope()).cards.map((card) => card.cardId)).toEqual(['a', 'b'])
    expect(subjectStack([...cards].reverse(), scope()).cards.map((c) => c.cardId)).toEqual([
      'a',
      'b',
    ])
  })
})

describe('what the stack holds back (FR-146)', () => {
  it('sets aside a card at criterion that is not due, and counts it', () => {
    const stack = subjectStack(
      [
        subjectCard({ cardId: 'resting', externalId: 1 }),
        working({ cardId: 'working', externalId: 2 }),
      ],
      scope(),
    )
    expect(stack.cards.map((card) => card.cardId)).toEqual(['working'])
    expect(stack.setAside).toBe(1)
  })

  it('keeps a card at criterion that is due today', () => {
    const stack = subjectStack(
      [subjectCard({ cardId: 'due', externalId: 1, dueAt: '2026-11-14T22:00:00.000Z' })],
      scope(),
    )
    expect(stack.cards.map((card) => card.cardId)).toEqual(['due'])
    expect(stack.setAside).toBe(0)
  })

  it('keeps a card short of criterion however far off its due date is', () => {
    const stack = subjectStack([working({ cardId: 'unlearned', externalId: 1 })], scope())
    expect(stack.cards).toHaveLength(1)
    expect(stack.setAside).toBe(0)
  })

  it('returns a card to the first band once it is failed again', () => {
    // What the view does on a failure — the count restarts — seen from here.
    const stack = subjectStack(
      [
        working({ cardId: 'relapsed', externalId: 9, lastGrade: 1, failedDays: 1 }),
        subjectCard({ cardId: 'resting', externalId: 1 }),
        working({ cardId: 'held', externalId: 2 }),
      ],
      scope(),
    )
    expect(stack.cards.map((card) => card.cardId)).toEqual(['relapsed', 'held'])
    expect(stack.setAside).toBe(1)
  })

  it('holds nothing back on the day before the exam (FR-147)', () => {
    const stack = subjectStack(
      [
        subjectCard({ cardId: 'resting', externalId: 1 }),
        working({ cardId: 'working', externalId: 2 }),
      ],
      scope({ now: new Date('2026-12-13T09:00:00.000Z') }),
    )
    // Same band, so deck order decides: the resting card is simply back in.
    expect(stack.cards.map((card) => card.cardId)).toEqual(['resting', 'working'])
    expect(stack.setAside).toBe(0)
  })

  it('holds cards back again two days out, and on the exam day itself', () => {
    const twoDays = subjectStack(
      [subjectCard({ cardId: 'resting', externalId: 1 })],
      scope({ now: new Date('2026-12-12T09:00:00.000Z') }),
    )
    const examDay = subjectStack(
      [subjectCard({ cardId: 'resting', externalId: 1 })],
      scope({ now: new Date('2026-12-14T09:00:00.000Z') }),
    )
    expect(twoDays.setAside).toBe(1)
    expect(examDay.setAside).toBe(1)
  })

  it('sets nothing aside in a subject with no exam date', () => {
    const stack = subjectStack(
      [subjectCard({ cardId: 'resting', externalId: 1 })],
      scope({ examDate: null }),
    )
    expect(stack.setAside).toBe(1)
    expect(stack.cards).toHaveLength(0)
  })
})

describe('what the stack excludes outright', () => {
  it('excludes suspended cards, and does not count them as set aside', () => {
    const stack = subjectStack(
      [
        working({ cardId: 'live', externalId: 1 }),
        working({ cardId: 'suspended', externalId: 2, suspended: true }),
      ],
      scope(),
    )
    expect(stack.cards.map((card) => card.cardId)).toEqual(['live'])
    expect(stack.setAside).toBe(0)
  })

  it('keeps to the chapter asked for', () => {
    const stack = subjectStack(
      [
        working({ cardId: 'in', externalId: 1 }),
        working({ cardId: 'out', externalId: 2, chapterId: 'generics', chapter: 'Generics' }),
      ],
      scope({ chapterId: 'collections' }),
    )
    expect(stack.cards.map((card) => card.cardId)).toEqual(['in'])
  })

  it('leaves another subject out entirely', () => {
    const stack = subjectStack(
      [
        working({ cardId: 'mine', externalId: 1 }),
        working({ cardId: 'theirs', externalId: 2, subjectId: 'caos' }),
      ],
      scope(),
    )
    expect(stack.cards.map((card) => card.cardId)).toEqual(['mine'])
  })
})

describe('when there is nothing left to do', () => {
  it('names the day the first resting card comes back', () => {
    const stack = subjectStack(
      [
        subjectCard({ cardId: 'later', externalId: 1, dueAt: '2026-12-01T09:00:00.000Z' }),
        subjectCard({ cardId: 'sooner', externalId: 2, dueAt: '2026-11-20T09:00:00.000Z' }),
      ],
      scope(),
    )
    expect(stack.cards).toHaveLength(0)
    expect(stack.setAside).toBe(2)
    expect(stack.returns).toBe('2026-11-20T09:00:00.000Z')
  })

  it('has no return date when nothing is resting', () => {
    const stack = subjectStack([working({ cardId: 'a', externalId: 1 })], scope())
    expect(stack.returns).toBeNull()
  })
})
