import { describe, expect, it } from 'vitest'
import { newCardState } from '@/lib/scheduler/scheduler'
import {
  MAX_CLOCK_SKEW_MS,
  submitGradeWith,
  type CardForReview,
  type GradeEvent,
  type GradeResult,
  type PersistInput,
  type ReviewStore,
} from '@/lib/review/submit'

/**
 * A fake store, so the replay rule is proven here rather than inferred from a
 * database run. The real store is a thin Supabase adapter over the same port;
 * what matters — that a repeated event never reaches the scheduler twice — is
 * decided by this module, not by the transport.
 */
class FakeStore implements ReviewStore {
  applied = new Map<string, GradeResult>()
  writes: PersistInput[] = []

  constructor(private readonly card: CardForReview | null) {}

  async findResultByClientReviewId(clientReviewId: string) {
    return this.applied.get(clientReviewId) ?? null
  }

  async loadCardForReview() {
    return this.card
  }

  async persist(input: PersistInput) {
    // The unique constraint on (learner_id, client_review_id) is the real
    // guarantee; this mirrors it so a double write fails loudly in tests too.
    if (this.applied.has(input.event.clientReviewId)) {
      throw new Error('client_review_id replayed into persist')
    }
    this.applied.set(input.event.clientReviewId, input.result)
    this.writes.push(input)
  }
}

const NOW = new Date('2026-11-20T09:00:00.000Z')

async function aCard(examDate: string | null = '2026-12-14'): Promise<CardForReview> {
  return {
    fsrsCard: await newCardState(new Date('2026-11-19T09:00:00.000Z')),
    examDate,
    timeZone: 'Europe/London',
    // Where the card stands before this review. A scheduled grade replaces it;
    // only a drill reads it back, which tests/unit/drill.test.ts covers.
    standing: { dueAt: NOW.toISOString(), scheduledDays: 0, clamped: false },
  }
}

function anEvent(overrides: Partial<GradeEvent> = {}): GradeEvent {
  return {
    clientReviewId: '6f1c2f3e-0000-4000-8000-000000000001',
    cardId: 'card-1',
    grade: 3,
    mode: 'scheduled',
    reviewedAt: NOW.toISOString(),
    ...overrides,
  }
}

describe('submitGradeWith', () => {
  it('applies a grade once and advances the card', async () => {
    const store = new FakeStore(await aCard())

    const outcome = await submitGradeWith({ store, event: anEvent(), now: NOW })

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.alreadyApplied).toBe(false)
    expect(store.writes).toHaveLength(1)
    expect(new Date(outcome.result.nextDueAt).getTime()).toBeGreaterThan(NOW.getTime())
  })

  it('returns the stored result for a replayed clientReviewId without advancing the card again', async () => {
    const store = new FakeStore(await aCard())
    const event = anEvent()

    const first = await submitGradeWith({ store, event, now: NOW })
    // A flush that the network duplicated: same id, replayed an hour later.
    const second = await submitGradeWith({
      store,
      event,
      now: new Date(NOW.getTime() + 60 * 60 * 1000),
    })

    expect(first.ok && second.ok).toBe(true)
    if (!first.ok || !second.ok) return

    expect(second.alreadyApplied).toBe(true)
    expect(second.result).toEqual(first.result)
    // The card advanced exactly once.
    expect(store.writes).toHaveLength(1)
  })

  it('distinguishes a genuine second review of the same card from a replay', async () => {
    const store = new FakeStore(await aCard())

    await submitGradeWith({ store, event: anEvent(), now: NOW })
    const again = await submitGradeWith({
      store,
      event: anEvent({ clientReviewId: '6f1c2f3e-0000-4000-8000-000000000002' }),
      now: NOW,
    })

    expect(again.ok && again.alreadyApplied).toBe(false)
    expect(store.writes).toHaveLength(2)
  })

  it('re-queues a card graded Again within the session', async () => {
    const store = new FakeStore(await aCard())

    const outcome = await submitGradeWith({ store, event: anEvent({ grade: 1 }), now: NOW })

    expect(outcome.ok && outcome.result.repeatInSession).toBe(true)
  })

  it('never schedules past the exam date', async () => {
    const store = new FakeStore(await aCard('2026-11-22'))

    const outcome = await submitGradeWith({ store, event: anEvent({ grade: 4 }), now: NOW })

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(new Date(outcome.result.nextDueAt).getTime()).toBeLessThanOrEqual(
      new Date('2026-11-22T23:59:59.999Z').getTime(),
    )
    expect(outcome.result.clamped).toBe(true)
  })

  it('disbelieves a device clock running more than an hour fast', async () => {
    const store = new FakeStore(await aCard())
    const fast = new Date(NOW.getTime() + MAX_CLOCK_SKEW_MS + 60_000)

    await submitGradeWith({ store, event: anEvent({ reviewedAt: fast.toISOString() }), now: NOW })

    expect(store.writes[0].reviewedAt.getTime()).toBe(NOW.getTime())
  })

  it('believes a device clock running behind, which is what an offline flush looks like', async () => {
    const store = new FakeStore(await aCard())
    const earlier = new Date(NOW.getTime() - 30 * 60 * 1000)

    await submitGradeWith({
      store,
      event: anEvent({ reviewedAt: earlier.toISOString() }),
      now: NOW,
    })

    expect(store.writes[0].reviewedAt.getTime()).toBe(earlier.getTime())
  })

  it('writes nothing for a card the learner does not own', async () => {
    const store = new FakeStore(null)

    const outcome = await submitGradeWith({ store, event: anEvent(), now: NOW })

    expect(outcome.ok).toBe(false)
    expect(store.writes).toHaveLength(0)
  })

  it('rejects a grade outside the four-point scale', async () => {
    const store = new FakeStore(await aCard())

    const outcome = await submitGradeWith({
      store,
      event: anEvent({ grade: 7 as GradeEvent['grade'] }),
      now: NOW,
    })

    expect(outcome.ok).toBe(false)
    expect(store.writes).toHaveLength(0)
  })

  it('writes an advance for a scheduled review, which is what a drill must not do', async () => {
    const store = new FakeStore(await aCard())

    await submitGradeWith({ store, event: anEvent(), now: NOW })

    // The mirror of the drill assertion in tests/unit/drill.test.ts: the two
    // modes differ by whether `state` is there at all, so each file says so.
    expect(store.writes[0].state).not.toBeNull()
    expect(store.writes[0].revlog).not.toBeNull()
  })
})
