/**
 * T012, T128: Row Level Security.
 *
 * The constitution requires RLS on every table, with its policies committed
 * alongside the table. This proves both halves: that nothing is left
 * unprotected, and that the policies draw the line spec 022 draws.
 *
 * That line has two sides and they are opposite, which is the point of this
 * file. The deck — subjects, chapters, cards — is readable by every signed-in
 * account and writable only by a curator (FR-085, FR-090). Progress —
 * settings, scheduling rows, history — is readable and writable only by the
 * account it belongs to (FR-086). A test that only checked isolation would now
 * pass while the deck was private to nobody, and a test that only checked
 * sharing would pass while one learner's history was everyone's.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  asLearner,
  closePool,
  createLearner,
  deleteLearner,
  makeCurator,
  pool,
  seedDeck,
  setCardState,
  addReview,
  addStudySession,
} from './helpers'

/** Everything in `public`. Each is checked for a policy; none may be bare. */
const ALL_TABLES = [
  'learner_settings',
  'subjects',
  'chapters',
  'import_batches',
  'cards',
  'card_states',
  'reviews',
  'deck_curators',
  'study_sessions',
]

/** The one deck. Read by everyone signed in; written only by a curator. */
const DECK_TABLES = ['subjects', 'chapters', 'cards']

/** One account's own. Nobody else may see a row of these. */
const PROGRESS_TABLES = [
  'learner_settings',
  'import_batches',
  'card_states',
  'reviews',
  'study_sessions',
]

let mine: string
let theirs: string
let curator: string
let theirCardId: string
let theirSubjectId: string

beforeAll(async () => {
  mine = await createLearner()
  theirs = await createLearner()
  curator = await createLearner()
  await makeCurator(curator)

  // A deck with another learner's progress recorded against it. The deck is
  // shared, so the cards are mine to read too — the history is not.
  const deck = await seedDeck({ examDate: '2026-12-14', cardCount: 2 })
  theirCardId = deck.cardIds[0]
  theirSubjectId = deck.subjectId

  await setCardState(theirs, theirCardId, {
    due: '2026-11-14T09:00:00Z',
    scheduledDays: 30,
    lastGrade: 3,
  })
  await addReview(theirs, theirCardId, {
    grade: 3,
    mode: 'scheduled',
    reviewedAt: '2026-11-14T09:00:00Z',
  })
  // An open session of theirs, so the isolation check below has something to
  // fail on. Nothing in the interface may reveal that another learner exists,
  // and a session is no exception (spec 026, FR-086).
  await addStudySession(theirs, theirSubjectId, {
    day: '2026-11-14',
    cardIds: deck.cardIds,
  })
})

afterAll(async () => {
  await deleteLearner(mine)
  await deleteLearner(theirs)
  await deleteLearner(curator)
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

  it('gives every table at least one policy', async () => {
    const { rows } = await pool.query<{ tablename: string; policies: string }>(
      `select tablename, count(*)::text as policies
       from pg_policies
       where schemaname = 'public'
       group by tablename`,
    )
    const withPolicies = new Set(rows.map((row) => row.tablename))
    for (const table of ALL_TABLES) {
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

describe('the deck is shared', () => {
  it('gives every deck table a read that does not depend on the learner', async () => {
    // `mine` curates nothing and has written nothing, so every row read here
    // is somebody else's. That is the whole of FR-085.
    await asLearner(mine, async (client) => {
      for (const table of DECK_TABLES) {
        const { rows } = await client.query<{ count: string }>(
          `select count(*)::text as count from ${table}`,
        )
        expect(Number(rows[0].count), `${table} is not readable`).toBeGreaterThan(0)
      }
    })
  })

  it('shows a learner every card, whoever has studied it', async () => {
    await asLearner(mine, async (client) => {
      const { rows } = await client.query<{ count: string }>(
        `select count(*)::text as count from cards where id = $1`,
        [theirCardId],
      )
      expect(rows[0].count).toBe('1')
    })
  })

  it('shows a learner the subjects and chapters that card belongs to', async () => {
    await asLearner(mine, async (client) => {
      const { rows } = await client.query<{ count: string }>(
        `select count(*)::text as count
         from cards
         join subjects on subjects.id = cards.subject_id
         join chapters on chapters.id = cards.chapter_id
         where cards.id = $1`,
        [theirCardId],
      )
      expect(rows[0].count).toBe('1')
    })
  })

  it('lists every card in the coverage view, uncovered by this learner', async () => {
    // The view is one row per card for the signed-in account, so a card
    // another learner has covered is still uncovered here (FR-086).
    await asLearner(mine, async (client) => {
      const { rows } = await client.query<{ is_covered: boolean }>(
        `select is_covered from card_coverage where card_id = $1`,
        [theirCardId],
      )
      expect(rows).toHaveLength(1)
      expect(rows[0].is_covered).toBe(false)
    })
  })
})

describe('progress is not', () => {
  it('shows a learner none of another learner rows', async () => {
    await asLearner(mine, async (client) => {
      for (const table of PROGRESS_TABLES) {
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
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    await expect(
      asLearner(mine, async (client) => {
        await client.query(
          `insert into reviews (learner_id, card_id, client_review_id, grade, mode, reviewed_at)
           values ($1, $2, gen_random_uuid(), 3, 'scheduled', now())`,
          [theirs, deck.cardIds[0]],
        )
      }),
    ).rejects.toThrow(/row-level security/i)
  })

  it('refuses to write another learner scheduling row', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    await expect(
      asLearner(mine, async (client) => {
        await client.query(
          `insert into card_states (card_id, learner_id, fsrs_card, due)
           values ($1, $2, '{}'::jsonb, now())`,
          [deck.cardIds[0], theirs],
        )
      }),
    ).rejects.toThrow(/row-level security/i)
  })

  it('lets a learner read back their own rows', async () => {
    const deck = await seedDeck({ examDate: '2026-12-15', cardCount: 2 })
    await setCardState(mine, deck.cardIds[0], {
      due: '2026-12-01T09:00:00Z',
      scheduledDays: 3,
      lastGrade: 3,
    })
    await asLearner(mine, async (client) => {
      const { rows } = await client.query<{ count: string }>(
        `select count(*)::text as count from card_states where card_id = any($1::uuid[])`,
        [deck.cardIds],
      )
      expect(rows[0].count).toBe('1')
    })
  })
})

describe('only a curator writes the deck', () => {
  it('refuses a learner who does not curate', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })

    // An insert is refused outright: the `with check` has nothing to satisfy.
    for (const statement of [
      `insert into subjects (name) values ('Smuggled subject')`,
      `insert into chapters (subject_id, name) values ('${'00000000-0000-0000-0000-000000000000'}', 'Smuggled chapter')`,
    ]) {
      await expect(
        asLearner(mine, async (client) => {
          await client.query(statement)
        }),
      ).rejects.toThrow(/row-level security/i)
    }

    // An update or delete is not refused, it simply matches no row: the
    // policy's `using` filters every row out before the write. Same
    // protection, quieter route — what matters is that nothing moved.
    await asLearner(mine, async (client) => {
      for (const statement of [
        `update subjects set exam_date = '2027-01-01'`,
        `update cards set question = 'Rewritten'`,
        `delete from cards`,
        `delete from subjects`,
      ]) {
        const { rowCount } = await client.query(statement)
        expect(rowCount, `row-level security did not stop: ${statement}`).toBe(0)
      }
    })

    // Nothing moved.
    const { rows } = await pool.query<{ count: string }>(
      `select count(*)::text as count from cards where id = $1 and question = 'Question 0'`,
      [deck.cardIds[0]],
    )
    expect(rows[0].count).toBe('1')
  })

  it('lets a curator add and change deck rows', async () => {
    await asLearner(curator, async (client) => {
      const subject = await client.query<{ id: string }>(
        `insert into subjects (name) values ($1) returning id`,
        [`Curated ${Math.random().toString(36).slice(2, 8)}`],
      )
      const chapter = await client.query<{ id: string }>(
        `insert into chapters (subject_id, name) values ($1, 'Chapter one') returning id`,
        [subject.rows[0].id],
      )
      const card = await client.query<{ id: string }>(
        `insert into cards (external_id, subject_id, chapter_id, question, answer)
         values ($1, $2, $3, 'Curated question', 'Curated answer') returning id`,
        [Math.floor(Math.random() * 1_000_000_000), subject.rows[0].id, chapter.rows[0].id],
      )
      expect(card.rows).toHaveLength(1)

      const updated = await client.query(
        `update subjects set exam_date = '2027-05-12' where id = $1`,
        [subject.rows[0].id],
      )
      expect(updated.rowCount).toBe(1)
    })
  })

  it('gives no account a way to make itself a curator', async () => {
    // FR-091: `deck_curators` has a select policy and nothing else, so there
    // is no statement that grants curation. This is the whole mechanism.
    await expect(
      asLearner(mine, async (client) => {
        await client.query(`insert into deck_curators (learner_id) values ($1)`, [mine])
      }),
    ).rejects.toThrow(/row-level security/i)

    await asLearner(mine, async (client) => {
      const { rows } = await client.query<{ count: string }>(
        `select count(*)::text as count from deck_curators`,
      )
      // Their own row, if they had one — and they do not.
      expect(rows[0].count).toBe('0')
    })
  })

  it('does not show one learner another learner curation', async () => {
    await asLearner(curator, async (client) => {
      const { rows } = await client.query<{ learner_id: string }>(
        `select learner_id from deck_curators`,
      )
      expect(rows.map((row) => row.learner_id)).toEqual([curator])
    })
  })
})

describe('constraints that protect history', () => {
  it('rejects a second card with the same CSV id anywhere in the deck', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    const { rows } = await pool.query<{ external_id: string }>(
      `select external_id from cards where id = $1`,
      [deck.cardIds[0]],
    )
    // One deck means one id space, so the import's idempotence is global
    // rather than per learner (FR-088).
    await expect(
      pool.query(
        `insert into cards (external_id, subject_id, chapter_id, question, answer)
         values ($1, $2, $3, 'Duplicate', 'Duplicate')`,
        [rows[0].external_id, deck.subjectId, deck.chapterId],
      ),
    ).rejects.toThrow(/duplicate key|unique/i)
  })

  it('rejects a second subject with the same name', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    const { rows } = await pool.query<{ name: string }>(`select name from subjects where id = $1`, [
      deck.subjectId,
    ])
    await expect(
      pool.query(`insert into subjects (name) values ($1)`, [rows[0].name]),
    ).rejects.toThrow(/duplicate key|unique/i)
  })

  it('lets two learners hold the same card without clashing', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    const state = { due: '2026-12-01T09:00:00Z', scheduledDays: 5, lastGrade: 3 }
    await setCardState(mine, deck.cardIds[0], state)
    await setCardState(theirs, deck.cardIds[0], state)

    const { rows } = await pool.query<{ count: string }>(
      `select count(*)::text as count from card_states where card_id = $1`,
      [deck.cardIds[0]],
    )
    expect(rows[0].count).toBe('2')
  })

  it('rejects a replayed grade flush through client_review_id', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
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
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    await expect(
      pool.query(
        `insert into reviews (learner_id, card_id, client_review_id, grade, mode, reviewed_at)
         values ($1, $2, gen_random_uuid(), 5, 'scheduled', now())`,
        [mine, deck.cardIds[0]],
      ),
    ).rejects.toThrow(/check constraint/i)
  })

  it('rejects a review mode other than scheduled or drill', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    await expect(
      pool.query(
        `insert into reviews (learner_id, card_id, client_review_id, grade, mode, reviewed_at)
         values ($1, $2, gen_random_uuid(), 3, 'cram', now())`,
        [mine, deck.cardIds[0]],
      ),
    ).rejects.toThrow(/check constraint/i)
  })

  it('rejects a blank question', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })
    await expect(
      pool.query(
        `insert into cards (external_id, subject_id, chapter_id, question, answer)
         values (987654321, $1, $2, '   ', 'An answer')`,
        [deck.subjectId, deck.chapterId],
      ),
    ).rejects.toThrow(/check constraint/i)
  })
})

describe('a stored session is the learner own', () => {
  it('lets a learner write and read back their own session', async () => {
    const deck = await seedDeck({ examDate: '2026-12-20', cardCount: 3 })

    await asLearner(mine, async (client) => {
      await client.query(
        `insert into study_sessions (learner_id, subject_id, day, position, baseline)
         values ($1, $2, '2026-12-09', $3::jsonb, '[]'::jsonb)`,
        [
          mine,
          deck.subjectId,
          JSON.stringify({ passNumber: 1, cardIds: deck.cardIds, grades: [], reviewIds: [] }),
        ],
      )

      const { rows } = await client.query<{ day: string; position: { passNumber: number } }>(
        `select day, position from study_sessions where subject_id = $1`,
        [deck.subjectId],
      )
      expect(rows).toHaveLength(1)
      expect(rows[0].position.passNumber).toBe(1)
    })
  })

  it('refuses a session written against another learner', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 1 })

    await expect(
      asLearner(mine, (client) =>
        client.query(
          `insert into study_sessions (learner_id, subject_id, day, position, baseline)
           values ($1, $2, '2026-12-09', '{}'::jsonb, '[]'::jsonb)`,
          [theirs, deck.subjectId],
        ),
      ),
    ).rejects.toThrow(/row-level security/i)
  })

  it('holds one session per learner and subject, so a second grade overwrites the first', async () => {
    const deck = await seedDeck({ examDate: null, cardCount: 2 })

    await asLearner(mine, async (client) => {
      const write = (passNumber: number) =>
        client.query(
          `insert into study_sessions (learner_id, subject_id, day, position, baseline)
           values ($1, $2, '2026-12-09', $3::jsonb, '[]'::jsonb)
           on conflict (learner_id, subject_id) do update set position = excluded.position`,
          [
            mine,
            deck.subjectId,
            JSON.stringify({ passNumber, cardIds: [], grades: [], reviewIds: [] }),
          ],
        )

      await write(1)
      await write(4)

      const { rows } = await client.query<{ count: string; position: { passNumber: number } }>(
        `select count(*) over ()::text as count, position
         from study_sessions where subject_id = $1`,
        [deck.subjectId],
      )
      expect(rows).toHaveLength(1)
      expect(rows[0].position.passNumber).toBe(4)
    })
  })
})
