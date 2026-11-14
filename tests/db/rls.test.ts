/**
 * T012: Row Level Security.
 *
 * The constitution requires RLS on every table holding learner data, with the
 * policy committed alongside the table. This proves both halves: that nothing
 * is left unprotected, and that the policies actually isolate two learners.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  asLearner,
  closePool,
  createLearner,
  deleteLearner,
  pool,
  seedDeck,
  setCardState,
  addReview,
} from './helpers'

const LEARNER_TABLES = [
  'learner_settings',
  'subjects',
  'chapters',
  'import_batches',
  'cards',
  'card_states',
  'reviews',
]

let mine: string
let theirs: string

beforeAll(async () => {
  mine = await createLearner()
  theirs = await createLearner()

  const deck = await seedDeck(theirs, { examDate: '2026-12-14', cardCount: 2 })
  await setCardState(theirs, deck.cardIds[0], {
    due: '2026-11-14T09:00:00Z',
    scheduledDays: 30,
    lastGrade: 3,
  })
  await addReview(theirs, deck.cardIds[0], {
    grade: 3,
    mode: 'scheduled',
    reviewedAt: '2026-11-14T09:00:00Z',
  })
})

afterAll(async () => {
  await deleteLearner(mine)
  await deleteLearner(theirs)
  await closePool()
})

describe('coverage', () => {
  it('leaves no table in public without row level security', async () => {
    const { rows } = await pool.query<{ relname: string }>(
      `select relname
       from pg_class
       where relnamespace = 'public'::regnamespace
         and relkind = 'r'
         and not relrowsecurity`,
    )
    expect(rows.map((row) => row.relname)).toEqual([])
  })

  it('gives every learner table at least one policy', async () => {
    const { rows } = await pool.query<{ tablename: string; policies: string }>(
      `select tablename, count(*)::text as policies
       from pg_policies
       where schemaname = 'public'
       group by tablename`,
    )
    const withPolicies = new Set(rows.map((row) => row.tablename))
    for (const table of LEARNER_TABLES) {
      expect(withPolicies.has(table), `${table} has no policy`).toBe(true)
    }
  })

  it('protects the views through security_invoker, not the view owner', async () => {
    const { rows } = await pool.query<{ viewname: string; invoker: boolean }>(
      `select c.relname as viewname,
              coalesce((
                select option_value
                from pg_options_to_table(c.reloptions)
                where option_name = 'security_invoker'
              ) in ('true', 'on'), false) as invoker
       from pg_class c
       where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'`,
    )
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row.invoker, `${row.viewname} is not security_invoker`).toBe(true)
    }
  })
})

describe('isolation between learners', () => {
  it('shows a learner none of another learner rows', async () => {
    await asLearner(mine, async (client) => {
      for (const table of LEARNER_TABLES) {
        const { rows } = await client.query<{ count: string }>(
          `select count(*)::text as count from ${table} where learner_id = $1`,
          [theirs],
        )
        expect(rows[0].count, `${table} leaked rows`).toBe('0')
      }
    })
  })

  it('still shows a learner their own settings row', async () => {
    await asLearner(mine, async (client) => {
      const { rows } = await client.query<{ learner_id: string }>(
        `select learner_id from learner_settings`,
      )
      expect(rows.map((row) => row.learner_id)).toEqual([mine])
    })
  })

  it('hides another learner rows from the derived views too', async () => {
    await asLearner(mine, async (client) => {
      for (const view of ['card_confidence', 'card_coverage', 'daily_activity']) {
        const { rows } = await client.query<{ count: string }>(
          `select count(*)::text as count from ${view} where learner_id = $1`,
          [theirs],
        )
        expect(rows[0].count, `${view} leaked rows`).toBe('0')
      }
    })
  })

  it('refuses to write a row belonging to another learner', async () => {
    await expect(
      asLearner(mine, async (client) => {
        await client.query(`insert into subjects (learner_id, name) values ($1, 'Smuggled')`, [
          theirs,
        ])
      }),
    ).rejects.toThrow(/row-level security/i)
  })

  it('lets a learner read back their own rows', async () => {
    const deck = await seedDeck(mine, { examDate: '2026-12-15', cardCount: 2 })
    await asLearner(mine, async (client) => {
      const { rows } = await client.query<{ count: string }>(
        `select count(*)::text as count from cards where subject_id = $1`,
        [deck.subjectId],
      )
      expect(rows[0].count).toBe('2')
    })
  })
})

describe('constraints that protect history', () => {
  it('rejects a second card with the same CSV id for one learner', async () => {
    const deck = await seedDeck(mine, { examDate: null, cardCount: 1 })
    const { rows } = await pool.query<{ external_id: string }>(
      `select external_id from cards where id = $1`,
      [deck.cardIds[0]],
    )
    await expect(
      pool.query(
        `insert into cards (learner_id, external_id, subject_id, chapter_id, question, answer)
         values ($1, $2, $3, $4, 'Duplicate', 'Duplicate')`,
        [mine, rows[0].external_id, deck.subjectId, deck.chapterId],
      ),
    ).rejects.toThrow(/duplicate key|unique/i)
  })

  it('rejects a replayed grade flush through client_review_id', async () => {
    const deck = await seedDeck(mine, { examDate: null, cardCount: 1 })
    const clientReviewId = '11111111-2222-3333-4444-555555555555'
    const insert = () =>
      pool.query(
        `insert into reviews (learner_id, card_id, client_review_id, grade, mode, reviewed_at)
         values ($1, $2, $3, 3, 'scheduled', now())`,
        [mine, deck.cardIds[0], clientReviewId],
      )
    await insert()
    await expect(insert()).rejects.toThrow(/duplicate key|unique/i)
  })

  it('rejects a grade outside the four FSRS ratings', async () => {
    const deck = await seedDeck(mine, { examDate: null, cardCount: 1 })
    await expect(
      pool.query(
        `insert into reviews (learner_id, card_id, client_review_id, grade, mode, reviewed_at)
         values ($1, $2, gen_random_uuid(), 5, 'scheduled', now())`,
        [mine, deck.cardIds[0]],
      ),
    ).rejects.toThrow(/check constraint/i)
  })

  it('rejects a review mode other than scheduled or drill', async () => {
    const deck = await seedDeck(mine, { examDate: null, cardCount: 1 })
    await expect(
      pool.query(
        `insert into reviews (learner_id, card_id, client_review_id, grade, mode, reviewed_at)
         values ($1, $2, gen_random_uuid(), 3, 'cram', now())`,
        [mine, deck.cardIds[0]],
      ),
    ).rejects.toThrow(/check constraint/i)
  })

  it('rejects a blank question', async () => {
    const deck = await seedDeck(mine, { examDate: null, cardCount: 1 })
    await expect(
      pool.query(
        `insert into cards (learner_id, external_id, subject_id, chapter_id, question, answer)
         values ($1, 987654321, $2, $3, '   ', 'An answer')`,
        [mine, deck.subjectId, deck.chapterId],
      ),
    ).rejects.toThrow(/check constraint/i)
  })
})
