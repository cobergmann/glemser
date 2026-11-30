/**
 * T060: the export's shape.
 *
 * Two things are worth proving about a file whose whole purpose is to be read
 * somewhere else: that the cards in it go back in through the import unchanged,
 * and that nothing it was given goes missing without being named.
 */

import { describe, expect, it } from 'vitest'
import { buildExport, type ExportInput } from '@/lib/export/shape'
import { CSV_HEADER, parseCardCsv } from '@/lib/import/parse'

const EXPORTED_AT = new Date('2026-11-16T09:30:00Z')

function input(overrides: Partial<ExportInput> = {}): ExportInput {
  return {
    exportedAt: EXPORTED_AT,
    timeZone: 'Europe/London',
    subjects: [{ id: 'subject-1', name: 'Programming', examDate: '2026-12-14' }],
    chapters: [{ id: 'chapter-1', name: 'Recursion' }],
    cards: [
      {
        id: 'card-1',
        externalId: 17,
        subjectId: 'subject-1',
        chapterId: 'chapter-1',
        question: 'What does a base case do?',
        answer: 'Stops the recursion.',
        suspended: false,
        flagged: false,
      },
    ],
    schedules: [
      {
        cardId: 'card-1',
        due: '2026-12-01T08:00:00Z',
        scheduledDays: 15,
        reps: 3,
        lapses: 1,
        lastGrade: 3,
        lastReview: '2026-11-16T08:00:00Z',
        clamped: true,
      },
    ],
    reviews: [
      {
        cardId: 'card-1',
        clientReviewId: '11111111-1111-4111-8111-111111111111',
        grade: 3,
        mode: 'scheduled',
        reviewedAt: '2026-11-16T08:00:00Z',
        scheduledDays: 15,
      },
    ],
    ...overrides,
  }
}

describe('the exported card', () => {
  it('opens with the CSV columns, in the CSV order', () => {
    const [card] = buildExport(input()).cards
    expect(Object.keys(card).slice(0, CSV_HEADER.length)).toEqual([...CSV_HEADER])
  })

  it('carries the CSV id, not the database uuid', () => {
    const [card] = buildExport(input()).cards
    expect(card.id).toBe(17)
  })

  it('round-trips back through the import parser', () => {
    const { cards } = buildExport(input())

    const quote = (value: string | number) => `"${String(value).replaceAll('"', '""')}"`
    const csv = [
      CSV_HEADER.join(','),
      ...cards.map((card) =>
        [card.id, card.subject, card.chapter, card.question, card.answer].map(quote).join(','),
      ),
    ].join('\n')

    const parsed = parseCardCsv(csv)
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    expect(parsed.rejected).toEqual([])
    expect(parsed.cards).toEqual([
      {
        externalId: 17,
        // The export carries its own ids, so nothing is derived on the way
        // back in: the round trip preserves identity exactly.
        idSource: 'file',
        subject: 'Programming',
        chapter: 'Recursion',
        question: 'What does a base case do?',
        answer: 'Stops the recursion.',
      },
    ])
  })

  it('keeps the flags and the whole schedule', () => {
    const [card] = buildExport(
      input({
        cards: [
          {
            id: 'card-1',
            externalId: 17,
            subjectId: 'subject-1',
            chapterId: 'chapter-1',
            question: 'A question',
            answer: 'An answer',
            suspended: true,
            flagged: true,
          },
        ],
      }),
    ).cards

    expect(card.suspended).toBe(true)
    expect(card.flagged).toBe(true)
    expect(card.schedule).toEqual({
      due: '2026-12-01T08:00:00Z',
      scheduledDays: 15,
      reps: 3,
      lapses: 1,
      lastGrade: 3,
      lastReview: '2026-11-16T08:00:00Z',
      clamped: true,
    })
  })

  it('reports no schedule for a card that has never been scheduled', () => {
    const [card] = buildExport(input({ schedules: [] })).cards
    expect(card.schedule).toBeNull()
  })

  it('names a subject whose row is missing rather than leaving it blank', () => {
    // A blank subject would re-import as a subject called "", which is worse
    // than a file that says what it could not resolve.
    const [card] = buildExport(input({ subjects: [] })).cards
    expect(card.subject).toContain('unknown subject')
    expect(card.subject).toContain('subject-1')
  })

  it('sorts cards by their CSV id', () => {
    const base = input()
    const second = {
      ...base.cards[0],
      id: 'card-2',
      externalId: 4,
      question: 'Earlier id',
    }

    const { cards } = buildExport({ ...base, cards: [base.cards[0], second] })
    expect(cards.map((card) => card.id)).toEqual([4, 17])
  })
})

describe('the review history', () => {
  it('is attached to its card, oldest first', () => {
    const base = input()
    const reviews = [
      { ...base.reviews[0], clientReviewId: 'c', reviewedAt: '2026-11-16T10:00:00Z' },
      { ...base.reviews[0], clientReviewId: 'a', reviewedAt: '2026-11-14T10:00:00Z' },
      { ...base.reviews[0], clientReviewId: 'b', reviewedAt: '2026-11-15T10:00:00Z' },
    ]

    const [card] = buildExport({ ...base, reviews }).cards
    expect(card.reviews.map((review) => review.clientReviewId)).toEqual(['a', 'b', 'c'])
  })

  it('breaks a tie on the client review id, so the order is stable', () => {
    const base = input()
    const at = '2026-11-16T10:00:00Z'
    const reviews = [
      { ...base.reviews[0], clientReviewId: 'b', reviewedAt: at },
      { ...base.reviews[0], clientReviewId: 'a', reviewedAt: at },
    ]

    const [card] = buildExport({ ...base, reviews }).cards
    expect(card.reviews.map((review) => review.clientReviewId)).toEqual(['a', 'b'])
  })

  it('keeps drills, which are history even though they move nothing', () => {
    const base = input()
    const reviews = [{ ...base.reviews[0], mode: 'drill', scheduledDays: null }]

    const [card] = buildExport({ ...base, reviews }).cards
    expect(card.reviews).toEqual([
      {
        clientReviewId: '11111111-1111-4111-8111-111111111111',
        grade: 3,
        mode: 'drill',
        reviewedAt: '2026-11-16T08:00:00Z',
        scheduledDays: null,
      },
    ])
  })

  it('lists a review whose card is absent rather than dropping it', () => {
    const base = input()
    const orphan = { ...base.reviews[0], cardId: 'card-99', clientReviewId: 'orphan' }

    const file = buildExport({ ...base, reviews: [...base.reviews, orphan] })
    expect(file.cards[0].reviews).toHaveLength(1)
    expect(file.unmatchedReviews).toEqual([
      {
        cardId: 'card-99',
        clientReviewId: 'orphan',
        grade: 3,
        mode: 'scheduled',
        reviewedAt: '2026-11-16T08:00:00Z',
        scheduledDays: 15,
      },
    ])
  })
})

describe('the file header', () => {
  it('counts what the file holds, including an unmatched review', () => {
    const base = input()
    const orphan = { ...base.reviews[0], cardId: 'card-99', clientReviewId: 'orphan' }

    const file = buildExport({ ...base, reviews: [...base.reviews, orphan] })
    expect(file.counts).toEqual({ subjects: 1, chapters: 1, cards: 1, reviews: 2 })
  })

  it('records when it was written and in whose day', () => {
    const file = buildExport(input({ timeZone: 'Asia/Tokyo' }))
    expect(file.exportedAt).toBe('2026-11-16T09:30:00.000Z')
    expect(file.timeZone).toBe('Asia/Tokyo')
    expect(file.format).toBe('glemser-export')
    expect(file.schemaVersion).toBe(1)
  })

  it('lists the subjects with their exam dates, undated ones included', () => {
    const file = buildExport(
      input({
        subjects: [
          { id: 'subject-2', name: 'Databases', examDate: null },
          { id: 'subject-1', name: 'Programming', examDate: '2026-12-14' },
        ],
      }),
    )

    expect(file.subjects).toEqual([
      { name: 'Databases', examDate: null },
      { name: 'Programming', examDate: '2026-12-14' },
    ])
  })

  it('exports an empty deck as an empty deck', () => {
    const file = buildExport(
      input({ subjects: [], chapters: [], cards: [], schedules: [], reviews: [] }),
    )

    expect(file.cards).toEqual([])
    expect(file.counts).toEqual({ subjects: 0, chapters: 0, cards: 0, reviews: 0 })
  })
})
