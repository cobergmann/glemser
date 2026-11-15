import { describe, expect, it } from 'vitest'
import {
  orderDrillQueue,
  orderDueQueue,
  type DrillCard,
  type QueueCard,
  type QueueSubject,
} from '@/lib/scheduler/queue'

const TZ = 'Europe/London'
const NOW = new Date('2026-11-14T09:00:00.000Z')

const subjects: QueueSubject[] = [
  { subjectId: 'prog', examDate: '2026-12-14' }, // nearest exam
  { subjectId: 'caos', examDate: '2026-12-15' },
  { subjectId: 'algo', examDate: null }, // May, date not yet published
  { subjectId: 'past', examDate: '2026-10-01' }, // already examined
]

function card(partial: Partial<QueueCard> & { cardId: string; subjectId: string }): QueueCard {
  return {
    dueAt: '2026-11-13T09:00:00.000Z',
    state: 2,
    lastGrade: 3,
    suspended: false,
    ...partial,
  }
}

describe('subject ordering', () => {
  it('serves the nearest future exam first', () => {
    const queue = orderDueQueue(
      [
        card({ cardId: 'a', subjectId: 'algo' }),
        card({ cardId: 'b', subjectId: 'caos' }),
        card({ cardId: 'c', subjectId: 'prog' }),
      ],
      subjects,
      { now: NOW, timeZone: TZ },
    )
    expect(queue.map((c) => c.subjectId)).toEqual(['prog', 'caos', 'algo'])
  })

  it('puts subjects with no exam date ahead of subjects already examined', () => {
    const queue = orderDueQueue(
      [card({ cardId: 'a', subjectId: 'past' }), card({ cardId: 'b', subjectId: 'algo' })],
      subjects,
      { now: NOW, timeZone: TZ },
    )
    expect(queue.map((c) => c.subjectId)).toEqual(['algo', 'past'])
  })
})

describe('ordering within a subject', () => {
  it('puts lapsed cards first, then longest overdue, then unseen', () => {
    const queue = orderDueQueue(
      [
        card({ cardId: 'unseen', subjectId: 'prog', state: 0, lastGrade: null, dueAt: null }),
        card({ cardId: 'recent', subjectId: 'prog', dueAt: '2026-11-14T08:00:00.000Z' }),
        card({ cardId: 'ancient', subjectId: 'prog', dueAt: '2026-10-20T09:00:00.000Z' }),
        card({ cardId: 'lapsed', subjectId: 'prog', lastGrade: 1 }),
      ],
      subjects,
      { now: NOW, timeZone: TZ },
    )
    expect(queue.map((c) => c.cardId)).toEqual(['lapsed', 'ancient', 'recent', 'unseen'])
  })

  it('is deterministic when two cards tie', () => {
    const cards = [
      card({ cardId: 'bbb', subjectId: 'prog' }),
      card({ cardId: 'aaa', subjectId: 'prog' }),
    ]
    const first = orderDueQueue(cards, subjects, { now: NOW, timeZone: TZ })
    const second = orderDueQueue([...cards].reverse(), subjects, { now: NOW, timeZone: TZ })
    expect(first.map((c) => c.cardId)).toEqual(['aaa', 'bbb'])
    expect(second.map((c) => c.cardId)).toEqual(['aaa', 'bbb'])
  })
})

describe('what the queue excludes', () => {
  it('excludes suspended cards', () => {
    const queue = orderDueQueue(
      [
        card({ cardId: 'live', subjectId: 'prog' }),
        card({ cardId: 'suspended', subjectId: 'prog', suspended: true }),
      ],
      subjects,
      { now: NOW, timeZone: TZ },
    )
    expect(queue.map((c) => c.cardId)).toEqual(['live'])
  })

  it('excludes cards not due until after today', () => {
    const queue = orderDueQueue(
      [
        card({ cardId: 'today', subjectId: 'prog', dueAt: '2026-11-14T22:00:00.000Z' }),
        card({ cardId: 'tomorrow', subjectId: 'prog', dueAt: '2026-11-15T07:00:00.000Z' }),
      ],
      subjects,
      { now: NOW, timeZone: TZ },
    )
    expect(queue.map((c) => c.cardId)).toEqual(['today'])
  })

  it('includes unseen cards, since there is no new-card cap', () => {
    const queue = orderDueQueue(
      [card({ cardId: 'unseen', subjectId: 'prog', state: 0, lastGrade: null, dueAt: null })],
      subjects,
      { now: NOW, timeZone: TZ },
    )
    expect(queue).toHaveLength(1)
  })

  it('ignores cards whose subject is unknown rather than throwing', () => {
    const queue = orderDueQueue([card({ cardId: 'orphan', subjectId: 'ghost' })], subjects, {
      now: NOW,
      timeZone: TZ,
    })
    expect(queue).toHaveLength(0)
  })
})

/**
 * The drill queue (T051). FR-029: every unsuspended card in scope, due or not.
 */
function drillCard(
  partial: Partial<DrillCard> & { cardId: string; externalId: number },
): DrillCard {
  return {
    subjectId: 'prog',
    chapterId: 'collections',
    chapter: 'Collections',
    dueAt: '2027-06-01T09:00:00.000Z', // months away: nothing here is due
    state: 2,
    lastGrade: 3,
    suspended: false,
    confident: false,
    ...partial,
  }
}

describe('drill scope', () => {
  it('offers every card in the chapter regardless of due date', () => {
    const queue = orderDrillQueue(
      [
        drillCard({ cardId: 'a', externalId: 2 }),
        drillCard({ cardId: 'b', externalId: 1 }),
        drillCard({ cardId: 'c', externalId: 3, dueAt: null, state: 0, lastGrade: null }),
      ],
      { subjectId: 'prog', chapterId: 'collections' },
    )
    expect(queue.map((card) => card.cardId)).toEqual(['b', 'a', 'c'])
  })

  it('keeps to the chapter asked for', () => {
    const queue = orderDrillQueue(
      [
        drillCard({ cardId: 'in', externalId: 1 }),
        drillCard({ cardId: 'out', externalId: 2, chapterId: 'generics', chapter: 'Generics' }),
      ],
      { subjectId: 'prog', chapterId: 'collections' },
    )
    expect(queue.map((card) => card.cardId)).toEqual(['in'])
  })

  it('drills a whole subject in chapter order when no chapter is named', () => {
    const queue = orderDrillQueue(
      [
        drillCard({ cardId: 'g1', externalId: 9, chapterId: 'generics', chapter: 'Generics' }),
        drillCard({ cardId: 'c2', externalId: 2 }),
        drillCard({ cardId: 'c1', externalId: 1 }),
      ],
      { subjectId: 'prog' },
    )
    expect(queue.map((card) => card.cardId)).toEqual(['c1', 'c2', 'g1'])
  })

  it('leaves another subject out entirely', () => {
    const queue = orderDrillQueue(
      [
        drillCard({ cardId: 'mine', externalId: 1 }),
        drillCard({ cardId: 'theirs', externalId: 2, subjectId: 'caos' }),
      ],
      { subjectId: 'prog' },
    )
    expect(queue.map((card) => card.cardId)).toEqual(['mine'])
  })

  it('excludes suspended cards, as the due queue does', () => {
    const queue = orderDrillQueue(
      [
        drillCard({ cardId: 'live', externalId: 1 }),
        drillCard({ cardId: 'suspended', externalId: 2, suspended: true }),
      ],
      { subjectId: 'prog' },
    )
    expect(queue.map((card) => card.cardId)).toEqual(['live'])
  })

  it('restricts to cards not yet confident when asked', () => {
    const queue = orderDrillQueue(
      [
        drillCard({ cardId: 'shaky', externalId: 1 }),
        drillCard({ cardId: 'solid', externalId: 2, confident: true }),
      ],
      { subjectId: 'prog', notConfidentOnly: true },
    )
    expect(queue.map((card) => card.cardId)).toEqual(['shaky'])
  })

  it('includes confident cards when it is not asked', () => {
    const queue = orderDrillQueue(
      [
        drillCard({ cardId: 'shaky', externalId: 1 }),
        drillCard({ cardId: 'solid', externalId: 2, confident: true }),
      ],
      { subjectId: 'prog' },
    )
    expect(queue.map((card) => card.cardId)).toEqual(['shaky', 'solid'])
  })

  it('orders deterministically when two cards share an external id', () => {
    const queue = orderDrillQueue(
      [drillCard({ cardId: 'b', externalId: 1 }), drillCard({ cardId: 'a', externalId: 1 })],
      { subjectId: 'prog' },
    )
    expect(queue.map((card) => card.cardId)).toEqual(['a', 'b'])
  })
})
