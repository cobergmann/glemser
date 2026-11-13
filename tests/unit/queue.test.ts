import { describe, expect, it } from 'vitest'
import { orderDueQueue, type QueueCard, type QueueSubject } from '@/lib/scheduler/queue'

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
