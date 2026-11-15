import { describe, expect, it } from 'vitest'
import { newCardState } from '@/lib/scheduler/scheduler'
import {
  submitGradeWith,
  type CardForReview,
  type GradeEvent,
  type GradeResult,
  type PersistInput,
  type ReviewStore,
} from '@/lib/review/submit'

/**
 * T050, written before T051.
 *
 * The one rule a drill must obey is FR-030: it is recorded in history and it
 * does not touch the schedule. The real guarantee is structural rather than
 * arithmetic — a drill hands the store no new state at all, so there is no
 * code path on which `card_states` could be written with the right values by
 * accident and the wrong ones by regression.
 *
 * The fake store therefore fails loudly if a drill ever arrives carrying an
 * advance, and keeps a copy of the schedule it was asked to persist so the
 * "byte-identical" claim is checked rather than assumed.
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
    if (input.event.mode === 'drill' && input.state !== null) {
      throw new Error('a drill reached the store with a scheduling advance (FR-030)')
    }
    this.applied.set(input.event.clientReviewId, input.result)
    this.writes.push(input)
  }
}

const NOW = new Date('2026-11-20T09:00:00.000Z')

/** The standing schedule every assertion below compares against. */
const STANDING = {
  dueAt: '2026-12-01T09:00:00.000Z',
  scheduledDays: 11,
  clamped: true,
}

async function aCard(examDate: string | null = '2026-12-14'): Promise<CardForReview> {
  return {
    fsrsCard: await newCardState(new Date('2026-11-19T09:00:00.000Z')),
    examDate,
    timeZone: 'Europe/London',
    standing: { ...STANDING },
  }
}

function aDrill(overrides: Partial<GradeEvent> = {}): GradeEvent {
  return {
    clientReviewId: '7a2d3e4f-0000-4000-8000-000000000001',
    cardId: 'card-1',
    grade: 3,
    mode: 'drill',
    reviewedAt: NOW.toISOString(),
    ...overrides,
  }
}

describe('drill grading', () => {
  it('records the review and leaves the card state untouched', async () => {
    const store = new FakeStore(await aCard())

    const outcome = await submitGradeWith({ store, event: aDrill(), now: NOW })

    expect(outcome.ok).toBe(true)
    expect(store.writes).toHaveLength(1)

    const write = store.writes[0]
    expect(write.event.mode).toBe('drill')
    // Nothing to write to card_states, and nothing for the store to get wrong.
    expect(write.state).toBeNull()
    // No interval was produced, so there is no revlog entry to attribute one to.
    expect(write.revlog).toBeNull()
    expect(write.reviewedAt.getTime()).toBe(NOW.getTime())
  })

  it('reports the schedule the card already had, unchanged', async () => {
    const store = new FakeStore(await aCard())

    const outcome = await submitGradeWith({ store, event: aDrill({ grade: 4 }), now: NOW })

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    // Easy on a scheduled review would push this card weeks out. A drill may
    // not move it by a single millisecond, in either direction.
    expect(outcome.result.nextDueAt).toBe(STANDING.dueAt)
    expect(outcome.result.scheduledDays).toBe(STANDING.scheduledDays)
    expect(outcome.result.clamped).toBe(STANDING.clamped)
  })

  it('does not shorten the schedule of a card failed in a drill', async () => {
    const store = new FakeStore(await aCard())

    const outcome = await submitGradeWith({ store, event: aDrill({ grade: 1 }), now: NOW })

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.result.nextDueAt).toBe(STANDING.dueAt)
    expect(store.writes[0].state).toBeNull()
  })

  it('re-presents a card graded Again before the drill can end', async () => {
    const store = new FakeStore(await aCard())

    const outcome = await submitGradeWith({ store, event: aDrill({ grade: 1 }), now: NOW })

    // FR-018 is about the session, and a drill is a session.
    expect(outcome.ok && outcome.result.repeatInSession).toBe(true)
  })

  it('returns the stored result for a replayed drill event', async () => {
    const store = new FakeStore(await aCard())
    const event = aDrill()

    const first = await submitGradeWith({ store, event, now: NOW })
    const second = await submitGradeWith({
      store,
      event,
      now: new Date(NOW.getTime() + 60 * 60 * 1000),
    })

    expect(first.ok && second.ok).toBe(true)
    if (!first.ok || !second.ok) return
    expect(second.alreadyApplied).toBe(true)
    expect(second.result).toEqual(first.result)
    expect(store.writes).toHaveLength(1)
  })

  it('writes nothing for a card the learner does not own', async () => {
    const store = new FakeStore(null)

    const outcome = await submitGradeWith({ store, event: aDrill(), now: NOW })

    expect(outcome.ok).toBe(false)
    expect(store.writes).toHaveLength(0)
  })

  it('rejects a grade outside the four-point scale', async () => {
    const store = new FakeStore(await aCard())

    const outcome = await submitGradeWith({
      store,
      event: aDrill({ grade: 0 as GradeEvent['grade'] }),
      now: NOW,
    })

    expect(outcome.ok).toBe(false)
    expect(store.writes).toHaveLength(0)
  })

  it('leaves a subject with no exam date exactly as alone as any other', async () => {
    const store = new FakeStore(await aCard(null))

    const outcome = await submitGradeWith({ store, event: aDrill(), now: NOW })

    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.result.nextDueAt).toBe(STANDING.dueAt)
    expect(outcome.result.clamped).toBe(STANDING.clamped)
  })
})
