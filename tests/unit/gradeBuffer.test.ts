import { describe, expect, it } from 'vitest'
import {
  addGrade,
  emptyBuffer,
  flushOrder,
  isSettled,
  settle,
  type BufferState,
} from '@/lib/review/buffer'
import type { GradeEvent } from '@/lib/review/submit'

function event(overrides: Partial<GradeEvent> & { clientReviewId: string }): GradeEvent {
  return {
    cardId: 'card-1',
    grade: 3,
    mode: 'scheduled',
    reviewedAt: '2026-11-20T09:00:00.000Z',
    ...overrides,
  }
}

function withPending(...events: GradeEvent[]): BufferState {
  return events.reduce(addGrade, emptyBuffer)
}

describe('the grade buffer', () => {
  it('holds a grade the moment it is given', () => {
    const state = addGrade(emptyBuffer, event({ clientReviewId: 'a' }))

    expect(state.pending).toHaveLength(1)
    expect(isSettled(state)).toBe(false)
  })

  it('does not queue the same event twice', () => {
    const once = addGrade(emptyBuffer, event({ clientReviewId: 'a' }))
    const twice = addGrade(once, event({ clientReviewId: 'a' }))

    expect(twice.pending).toHaveLength(1)
  })

  it('sends grades in the order they were given, not the order they were queued', () => {
    const state = withPending(
      event({ clientReviewId: 'later', reviewedAt: '2026-11-20T09:05:00.000Z' }),
      event({ clientReviewId: 'earlier', reviewedAt: '2026-11-20T09:01:00.000Z' }),
    )

    expect(flushOrder(state).map((queued) => queued.clientReviewId)).toEqual(['earlier', 'later'])
  })

  it('clears events the server stored', () => {
    const state = withPending(event({ clientReviewId: 'a' }), event({ clientReviewId: 'b' }))

    const after = settle(state, { applied: ['a'], alreadyApplied: ['b'], failed: [] })

    expect(after.pending).toHaveLength(0)
    expect(isSettled(after)).toBe(true)
  })

  it('treats an already-applied event as saved, which is what the review id is for', () => {
    const state = withPending(event({ clientReviewId: 'a' }))

    const after = settle(state, { applied: [], alreadyApplied: ['a'], failed: [] })

    expect(after.pending).toHaveLength(0)
    expect(after.rejected).toHaveLength(0)
  })

  it('stops retrying an event the server rejected', () => {
    const state = withPending(event({ clientReviewId: 'a' }))

    const after = settle(state, {
      applied: [],
      alreadyApplied: [],
      failed: [{ clientReviewId: 'a', reason: 'Card not found' }],
    })

    expect(after.pending).toHaveLength(0)
    expect(after.rejected).toEqual([
      { event: expect.objectContaining({ clientReviewId: 'a' }), reason: 'Card not found' },
    ])
  })

  it('keeps an event the server did not mention', () => {
    // A truncated or partial response must leave the grade queued. Assuming
    // silence means success is how a grade disappears.
    const state = withPending(event({ clientReviewId: 'a' }), event({ clientReviewId: 'b' }))

    const after = settle(state, { applied: ['a'], alreadyApplied: [], failed: [] })

    expect(after.pending.map((queued) => queued.clientReviewId)).toEqual(['b'])
    expect(isSettled(after)).toBe(false)
  })

  it('survives a flush that answers nothing at all', () => {
    const state = withPending(event({ clientReviewId: 'a' }))

    const after = settle(state, { applied: [], alreadyApplied: [], failed: [] })

    expect(after.pending).toHaveLength(1)
  })
})
