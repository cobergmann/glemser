import { describe, expect, it } from 'vitest'
import {
  chapterReadiness,
  subjectReadiness,
  type CardRow,
  type ComputeOptions,
} from '@/lib/readiness/compute'
import { PRACTICAL_DAILY_CEILING } from '@/lib/scheduler/pace'

const NOW = new Date('2026-11-20T09:00:00.000Z')

function options(overrides: Partial<ComputeOptions> = {}): ComputeOptions {
  return {
    now: NOW,
    timeZone: 'Europe/London',
    confident: new Set<string>(),
    covered: new Set<string>(),
    ...overrides,
  }
}

function card(id: string, over: Partial<CardRow> = {}): CardRow {
  return {
    cardId: id,
    subjectId: 'subject-1',
    subject: 'Programming',
    chapterId: 'chapter-1',
    chapter: 'Recursion',
    examDate: '2026-12-14',
    suspended: false,
    ...over,
  }
}

describe('subject readiness', () => {
  it('splits the stack into confident and remaining', () => {
    const rows = [card('a'), card('b'), card('c'), card('d')]

    const [subject] = subjectReadiness(rows, options({ confident: new Set(['a', 'b']) }))

    expect(subject.total).toBe(4)
    expect(subject.confident).toBe(2)
  })

  it('counts the days until the exam', () => {
    // 20 November to 14 December.
    const [subject] = subjectReadiness([card('a')], options())

    expect(subject.daysLeft).toBe(24)
    expect(subject.examined).toBe(false)
  })

  it('asks for the pace that covers every uncovered card in time', () => {
    // 48 uncovered cards, 24 days: two a day.
    const rows = Array.from({ length: 48 }, (_, index) => card(`card-${index}`))

    const [subject] = subjectReadiness(rows, options())

    expect(subject.requiredPace).toBe(2)
    expect(subject.shortfall).toBe(false)
  })

  it('counts a suspended card as not confident but keeps it in the total', () => {
    // FR-008. Its interval would otherwise make it confident.
    const rows = [card('a', { suspended: true }), card('b')]

    const [subject] = subjectReadiness(rows, options({ confident: new Set(['a', 'b']) }))

    expect(subject.total).toBe(2)
    expect(subject.confident).toBe(1)
  })

  it('leaves a suspended card out of the pace, because it is not work the exam demands', () => {
    const live = Array.from({ length: 24 }, (_, index) => card(`live-${index}`))
    const set_aside = Array.from({ length: 240 }, (_, index) =>
      card(`suspended-${index}`, { suspended: true }),
    )

    const [subject] = subjectReadiness([...live, ...set_aside], options())

    // 24 uncovered over 24 days, not 264 over 24.
    expect(subject.requiredPace).toBe(1)
  })

  it('states a shortfall when the required pace is beyond what anyone can do', () => {
    const rows = Array.from({ length: PRACTICAL_DAILY_CEILING * 24 + 24 }, (_, index) =>
      card(`card-${index}`),
    )

    const [subject] = subjectReadiness(rows, options())

    expect(subject.requiredPace).toBeGreaterThan(PRACTICAL_DAILY_CEILING)
    expect(subject.shortfall).toBe(true)
  })

  it('shows a subject with no exam date without a countdown or a pace', () => {
    const [subject] = subjectReadiness([card('a', { examDate: null })], options())

    expect(subject.daysLeft).toBeNull()
    expect(subject.requiredPace).toBeNull()
    expect(subject.shortfall).toBe(false)
    expect(subject.examined).toBe(false)
  })

  it('marks a passed exam as examined and asks nothing more of it', () => {
    const [subject] = subjectReadiness([card('a', { examDate: '2026-11-01' })], options())

    expect(subject.examined).toBe(true)
    expect(subject.daysLeft).toBe(-19)
    expect(subject.requiredPace).toBeNull()
    expect(subject.shortfall).toBe(false)
  })

  it('treats the day of the exam as still ahead', () => {
    const [subject] = subjectReadiness([card('a', { examDate: '2026-11-20' })], options())

    expect(subject.examined).toBe(false)
    expect(subject.daysLeft).toBe(0)
    // The floor of one day keeps the work asked for rather than dividing by zero.
    expect(subject.requiredPace).toBe(1)
  })

  it('orders subjects the way the queue does: nearest exam, then undated, then examined', () => {
    const rows = [
      card('a', { subjectId: 's1', subject: 'Later', examDate: '2027-05-01' }),
      card('b', { subjectId: 's2', subject: 'Passed', examDate: '2026-10-01' }),
      card('c', { subjectId: 's3', subject: 'Undated', examDate: null }),
      card('d', { subjectId: 's4', subject: 'Soonest', examDate: '2026-12-14' }),
    ]

    const order = subjectReadiness(rows, options()).map((subject) => subject.subject)

    expect(order).toEqual(['Soonest', 'Later', 'Undated', 'Passed'])
  })
})

describe('chapter readiness', () => {
  it('splits each chapter separately', () => {
    const rows = [
      card('a', { chapterId: 'c1', chapter: 'One' }),
      card('b', { chapterId: 'c1', chapter: 'One' }),
      card('c', { chapterId: 'c2', chapter: 'Two' }),
    ]

    const chapters = chapterReadiness(rows, options({ confident: new Set(['a']) }))

    expect(chapters).toHaveLength(2)
    expect(chapters[0]).toMatchObject({ chapter: 'One', total: 2, confident: 1, mastered: false })
    expect(chapters[1]).toMatchObject({ chapter: 'Two', total: 1, confident: 0 })
  })

  it('marks a chapter mastered when every unsuspended card is confident (FR-044)', () => {
    const rows = [card('a'), card('b'), card('c', { suspended: true })]

    const [chapter] = chapterReadiness(rows, options({ confident: new Set(['a', 'b']) }))

    expect(chapter.mastered).toBe(true)
    // The suspended card is still in the total, as FR-008 requires.
    expect(chapter.total).toBe(3)
    expect(chapter.confident).toBe(2)
  })

  it('does not call a chapter of nothing but suspended cards mastered', () => {
    const rows = [card('a', { suspended: true }), card('b', { suspended: true })]

    const [chapter] = chapterReadiness(rows, options({ confident: new Set(['a', 'b']) }))

    // Mastery is a claim about work done, and no work was done.
    expect(chapter.mastered).toBe(false)
  })
})

describe('chapter mastery in the subject view', () => {
  it('counts the chapters whose unsuspended cards are all confident', () => {
    // 'Recursion' is finished; 'Lists' has one card still not confident.
    const rows = [
      card('a', { chapterId: 'recursion', chapter: 'Recursion' }),
      card('b', { chapterId: 'recursion', chapter: 'Recursion' }),
      card('c', { chapterId: 'lists', chapter: 'Lists' }),
      card('d', { chapterId: 'lists', chapter: 'Lists' }),
    ]

    const [subject] = subjectReadiness(rows, options({ confident: new Set(['a', 'b', 'c']) }))

    expect(subject.chapters).toBe(2)
    expect(subject.chaptersMastered).toBe(1)
  })

  it('agrees with the chapter view it summarises', () => {
    const rows = [
      card('a', { chapterId: 'recursion', chapter: 'Recursion' }),
      card('b', { chapterId: 'lists', chapter: 'Lists' }),
      card('c', { chapterId: 'graphs', chapter: 'Graphs' }),
    ]
    const opts = options({ confident: new Set(['a', 'c']) })

    const [subject] = subjectReadiness(rows, opts)
    const mastered = chapterReadiness(rows, opts).filter((chapter) => chapter.mastered)

    expect(subject.chaptersMastered).toBe(mastered.length)
    expect(subject.chapters).toBe(3)
  })

  it('does not master a chapter whose only cards are suspended', () => {
    const rows = [card('a', { chapterId: 'set-aside', chapter: 'Set aside', suspended: true })]

    const [subject] = subjectReadiness(rows, options({ confident: new Set(['a']) }))

    expect(subject.chaptersMastered).toBe(0)
  })
})

describe('uncovered cards', () => {
  it('is the unsuspended cards with no successful scheduled review', () => {
    const rows = [card('a'), card('b'), card('c', { suspended: true })]

    const [subject] = subjectReadiness(rows, options({ covered: new Set(['a']) }))

    // 'a' is covered, 'b' is not, and the suspended 'c' is not work the exam
    // demands — which is also what the required pace is divided over.
    expect(subject.uncovered).toBe(1)
    expect(subject.requiredPace).toBe(1)
  })
})
