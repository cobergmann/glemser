/**
 * T013: the derived views.
 *
 * These views are the single definition of "confident", "covered", "learned"
 * and "a day's activity". Every figure the learner sees comes from them, so
 * they are tested directly rather than through the application.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  addReview,
  asLearner,
  closePool,
  createLearner,
  deleteLearner,
  seedDeck,
  setCardState,
} from './helpers'

let learnerId: string

beforeAll(async () => {
  // Midnight in Europe/London is the day boundary for this learner.
  learnerId = await createLearner('Europe/London')
})

afterAll(async () => {
  await deleteLearner(learnerId)
  await closePool()
})

describe('card_confidence', () => {
  it('counts a card confident at a 21-day interval when the last answer held', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 3 })
    const [atThreshold, justBelow, lapsed] = deck.cardIds

    await setCardState(learnerId, atThreshold, {
      due: '2026-12-05T09:00:00Z',
      scheduledDays: 21,
      lastGrade: 3,
    })
    await setCardState(learnerId, justBelow, {
      due: '2026-12-04T09:00:00Z',
      scheduledDays: 20.9,
      lastGrade: 3,
    })
    // A long interval is not confidence if the learner just failed it.
    await setCardState(learnerId, lapsed, {
      due: '2026-12-05T09:00:00Z',
      scheduledDays: 40,
      lastGrade: 1,
    })

    await asLearner(learnerId, async (client) => {
      const { rows } = await client.query<{ card_id: string; is_confident: boolean }>(
        `select card_id, is_confident from card_confidence where card_id = any($1::uuid[])`,
        [deck.cardIds],
      )
      const byCard = new Map(rows.map((row) => [row.card_id, row.is_confident]))
      expect(byCard.get(atThreshold)).toBe(true)
      expect(byCard.get(justBelow)).toBe(false)
      expect(byCard.get(lapsed)).toBe(false)
    })
  })

  it('treats an unseen card as not confident', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    await asLearner(learnerId, async (client) => {
      const { rows } = await client.query(
        `select is_confident from card_confidence where card_id = $1`,
        [deck.cardIds[0]],
      )
      // No scheduling state yet, so the card does not appear at all.
      expect(rows).toHaveLength(0)
    })
  })
})

describe('card_criterion', () => {
  /** Noon UTC is inside the same London day all year, as `daily_activity`'s
   * own fixtures rely on, so these days are the days the view groups into. */
  const at = (day: string) => `${day}T12:00:00Z`

  async function recall(cardId: string, day: string, grade = 3): Promise<void> {
    await addReview(learnerId, cardId, { grade, mode: 'scheduled', reviewedAt: at(day) })
  }

  async function criterionFor(cardIds: string[]) {
    return asLearner(learnerId, async (client) => {
      const { rows } = await client.query<{
        card_id: string
        correct_days: string
        failed_days: string
        at_criterion: boolean
      }>(
        `select card_id, correct_days, failed_days, at_criterion
         from card_criterion where card_id = any($1::uuid[])`,
        [cardIds],
      )
      return new Map(rows.map((row) => [row.card_id, row]))
    })
  }

  it('reaches criterion on the third separate day and not before', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 2 })
    const [third, second] = deck.cardIds

    await recall(third, '2026-11-10')
    await recall(third, '2026-11-11')
    await recall(third, '2026-11-12')
    await recall(second, '2026-11-10')
    await recall(second, '2026-11-11')

    const byCard = await criterionFor(deck.cardIds)
    expect(byCard.get(third)?.at_criterion).toBe(true)
    expect(Number(byCard.get(third)?.correct_days)).toBe(3)
    expect(byCard.get(second)?.at_criterion).toBe(false)
    expect(Number(byCard.get(second)?.correct_days)).toBe(2)
  })

  it('counts three recalls in one day as one day', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    const [massed] = deck.cardIds

    // The 26% condition in Rawson et al. (2018), which the criterion refuses
    // to credit: three correct recalls, one sitting.
    await addReview(learnerId, massed, {
      grade: 3,
      mode: 'scheduled',
      reviewedAt: '2026-11-10T09:00:00Z',
    })
    await addReview(learnerId, massed, {
      grade: 3,
      mode: 'scheduled',
      reviewedAt: '2026-11-10T12:00:00Z',
    })
    await addReview(learnerId, massed, {
      grade: 4,
      mode: 'scheduled',
      reviewedAt: '2026-11-10T15:00:00Z',
    })

    const byCard = await criterionFor(deck.cardIds)
    expect(Number(byCard.get(massed)?.correct_days)).toBe(1)
    expect(byCard.get(massed)?.at_criterion).toBe(false)
  })

  it('restarts the count after a failure and counts the failed day', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    const [relapsed] = deck.cardIds

    await recall(relapsed, '2026-11-10')
    await recall(relapsed, '2026-11-11')
    await recall(relapsed, '2026-11-12')
    await recall(relapsed, '2026-11-13', 1)
    await recall(relapsed, '2026-11-14')

    const byCard = await criterionFor(deck.cardIds)
    expect(Number(byCard.get(relapsed)?.correct_days)).toBe(1)
    expect(Number(byCard.get(relapsed)?.failed_days)).toBe(1)
    expect(byCard.get(relapsed)?.at_criterion).toBe(false)
  })

  it('counts Hard as a failure, and ignores drills entirely', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 2 })
    const [hard, drilled] = deck.cardIds

    await recall(hard, '2026-11-10')
    await recall(hard, '2026-11-11', 2)
    await addReview(learnerId, drilled, {
      grade: 4,
      mode: 'drill',
      reviewedAt: at('2026-11-10'),
    })

    const byCard = await criterionFor(deck.cardIds)
    expect(Number(byCard.get(hard)?.correct_days)).toBe(0)
    expect(Number(byCard.get(hard)?.failed_days)).toBe(1)
    // A drill writes history and achieves nothing, so there is no row at all.
    expect(byCard.has(drilled)).toBe(false)
  })

  it('has no row for a card never reviewed', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    const byCard = await criterionFor(deck.cardIds)
    expect(byCard.size).toBe(0)
  })
})

describe('card_coverage', () => {
  it('counts a card covered after one successful scheduled review', async () => {
    const deck = await seedDeck({ examDate: '2026-12-14', cardCount: 4 })
    const [good, easy, failed, drilled] = deck.cardIds

    await addReview(learnerId, good, {
      grade: 3,
      mode: 'scheduled',
      reviewedAt: '2026-11-14T09:00:00Z',
    })
    await addReview(learnerId, easy, {
      grade: 4,
      mode: 'scheduled',
      reviewedAt: '2026-11-14T09:00:00Z',
    })
    // Again and Hard are not successes.
    await addReview(learnerId, failed, {
      grade: 1,
      mode: 'scheduled',
      reviewedAt: '2026-11-14T09:00:00Z',
    })
    // A drill cannot cover a card: cramming is not scheduled review.
    await addReview(learnerId, drilled, {
      grade: 4,
      mode: 'drill',
      reviewedAt: '2026-11-14T09:00:00Z',
    })

    await asLearner(learnerId, async (client) => {
      const { rows } = await client.query<{ card_id: string; is_covered: boolean }>(
        `select card_id, is_covered from card_coverage where card_id = any($1::uuid[])`,
        [deck.cardIds],
      )
      const byCard = new Map(rows.map((row) => [row.card_id, row.is_covered]))
      expect(byCard.get(good)).toBe(true)
      expect(byCard.get(easy)).toBe(true)
      expect(byCard.get(failed)).toBe(false)
      expect(byCard.get(drilled)).toBe(false)
    })
  })

  it('lists every card, so uncovered cards can be counted', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 2 })
    await asLearner(learnerId, async (client) => {
      const { rows } = await client.query(
        `select card_id from card_coverage where card_id = any($1::uuid[])`,
        [deck.cardIds],
      )
      expect(rows).toHaveLength(2)
    })
  })
})

describe('daily_activity', () => {
  it('groups reviews by midnight in the learner timezone', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    const card = deck.cardIds[0]

    // 23:30 UTC on 20 June is 00:30 on 21 June in London (BST), so this
    // belongs to the 21st, not the 20th.
    await addReview(learnerId, card, {
      grade: 3,
      mode: 'scheduled',
      reviewedAt: '2026-06-20T23:30:00Z',
    })
    // 23:30 UTC on 20 November is still the 20th in London (GMT).
    await addReview(learnerId, card, {
      grade: 3,
      mode: 'scheduled',
      reviewedAt: '2026-11-20T23:30:00Z',
    })

    await asLearner(learnerId, async (client) => {
      const { rows } = await client.query<{ day: string; scheduled_reviews: string }>(
        `select day::text as day, scheduled_reviews from daily_activity
         where day::text in ('2026-06-21', '2026-11-20') order by day`,
      )
      expect(rows.map((row) => row.day)).toEqual(['2026-06-21', '2026-11-20'])
    })
  })

  it('counts drills separately, so cramming cannot sustain a streak', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    await addReview(learnerId, deck.cardIds[0], {
      grade: 3,
      mode: 'drill',
      reviewedAt: '2027-01-05T12:00:00Z',
    })

    await asLearner(learnerId, async (client) => {
      const { rows } = await client.query<{
        scheduled_reviews: string
        drill_reviews: string
      }>(`select scheduled_reviews, drill_reviews from daily_activity where day = '2027-01-05'`)
      expect(rows[0].scheduled_reviews).toBe('0')
      expect(rows[0].drill_reviews).toBe('1')
    })
  })
})
