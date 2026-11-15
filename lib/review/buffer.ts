/**
 * The grade buffer (FR-031).
 *
 * A grade is the only thing in this application that cannot be asked for
 * again. The learner answered; if the Underground swallows the request, the
 * answer is gone and the schedule is wrong. So a grade is recorded in memory
 * the moment it is given, and the network is a separate concern that catches
 * up afterwards.
 *
 * This module is deliberately pure — no fetch, no timers, no window. It owns
 * the one thing worth testing: which events are still outstanding after a
 * flush that partly succeeded, or failed, or was answered twice.
 */

import type { GradeEvent } from '@/lib/review/submit'

/** The response shape POST /api/grades returns, per the contract. */
export type FlushResponse = {
  applied: string[]
  alreadyApplied: string[]
  failed: { clientReviewId: string; reason: string }[]
}

export type BufferState = {
  /** Events not yet known to be stored, oldest first. */
  pending: readonly GradeEvent[]
  /** Events the server rejected outright, which retrying will not fix. */
  rejected: readonly { event: GradeEvent; reason: string }[]
}

export const emptyBuffer: BufferState = { pending: [], rejected: [] }

export function addGrade(state: BufferState, event: GradeEvent): BufferState {
  // Replaying the same clientReviewId is the server's problem to absorb, but
  // queueing it twice is ours, and it would double the apparent backlog.
  if (state.pending.some((queued) => queued.clientReviewId === event.clientReviewId)) {
    return state
  }
  return { ...state, pending: [...state.pending, event] }
}

/**
 * Events to send, oldest first. `reviewedAt` order is what the contract
 * requires: the server applies them in the order the learner gave them, not
 * the order the network happened to deliver.
 */
export function flushOrder(state: BufferState): GradeEvent[] {
  return [...state.pending].sort(
    (left, right) => new Date(left.reviewedAt).getTime() - new Date(right.reviewedAt).getTime(),
  )
}

/**
 * Apply a server response.
 *
 * `alreadyApplied` clears an event just as `applied` does — that is the whole
 * point of the client review id. Anything the server did not mention stays
 * pending: a truncated or partial response must leave the grade queued rather
 * than assume the best.
 */
export function settle(state: BufferState, response: FlushResponse): BufferState {
  const stored = new Set([...response.applied, ...response.alreadyApplied])
  const failures = new Map(
    response.failed.map((failure) => [failure.clientReviewId, failure.reason]),
  )

  const pending: GradeEvent[] = []
  const rejected = [...state.rejected]

  for (const event of state.pending) {
    if (stored.has(event.clientReviewId)) continue

    const reason = failures.get(event.clientReviewId)
    if (reason !== undefined) {
      // A rejection is a verdict, not a hiccup. Retrying a card the learner
      // does not own, or a malformed grade, would retry for ever.
      rejected.push({ event, reason })
      continue
    }

    pending.push(event)
  }

  return { pending, rejected }
}

/** Nothing left to save. The indicator is hidden only when this is true. */
export function isSettled(state: BufferState): boolean {
  return state.pending.length === 0
}
