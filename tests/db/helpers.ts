/**
 * Database test harness.
 *
 * These tests run against the local Supabase stack (`pnpm supabase start`),
 * never against the hosted project, so they can create and destroy learners
 * freely. The connection string is the CLI's fixed local default unless
 * SUPABASE_DB_URL overrides it.
 *
 * RLS is exercised the way Supabase itself enforces it: by switching to the
 * `authenticated` role and setting the JWT claims PostgREST would set, rather
 * than by trusting that a policy exists.
 *
 * Since spec 022 the deck is shared, so a seeded deck belongs to nobody: these
 * fixtures create it as the owner and then say which learner has a standing in
 * it. `learner_id` appears only on the tables that hold progress.
 */

import { Pool, type PoolClient } from 'pg'

const LOCAL_DB_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'

export const pool = new Pool({
  connectionString: process.env.SUPABASE_DB_URL ?? LOCAL_DB_URL,
  max: 4,
})

export async function closePool(): Promise<void> {
  await pool.end()
}

/** Creates an auth user and its settings row, returning the learner id. */
export async function createLearner(timezone = 'Europe/London'): Promise<string> {
  const { rows } = await pool.query<{ id: string }>(
    `insert into auth.users (id, instance_id, aud, role, email)
     values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000',
             'authenticated', 'authenticated',
             gen_random_uuid() || '@example.test')
     returning id`,
  )
  const learnerId = rows[0].id
  await pool.query(`insert into learner_settings (learner_id, timezone) values ($1, $2)`, [
    learnerId,
    timezone,
  ])
  return learnerId
}

/**
 * Makes a learner a deck curator, which writing the deck requires (FR-090).
 *
 * As the owner, because `deck_curators` has no insert policy at all and that
 * absence is what stops an account granting itself curation (FR-091). This is
 * the test's stand-in for the dashboard.
 */
export async function makeCurator(learnerId: string): Promise<void> {
  await pool.query(
    `insert into deck_curators (learner_id) values ($1) on conflict (learner_id) do nothing`,
    [learnerId],
  )
}

export async function deleteLearner(learnerId: string): Promise<void> {
  // Everything else cascades from auth.users.
  await pool.query(`delete from auth.users where id = $1`, [learnerId])
}

/**
 * Runs a callback as the given learner: the `authenticated` role with
 * `auth.uid()` resolving to that learner, which is what RLS policies read.
 * Always rolled back, so tests cannot leak state into one another.
 */
export async function asLearner<T>(
  learnerId: string,
  run: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect()
  try {
    await client.query('begin')
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: learnerId, role: 'authenticated' }),
    ])
    await client.query('set local role authenticated')
    return await run(client)
  } finally {
    await client.query('rollback')
    client.release()
  }
}

/** Runs a callback with full privileges, for fixtures RLS would block. */
export async function asOwner<T>(run: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect()
  try {
    return await run(client)
  } finally {
    client.release()
  }
}

export type SeededDeck = {
  subjectId: string
  chapterId: string
  cardIds: string[]
}

/**
 * A subject with an exam date and `cardCount` cards, created as the owner.
 *
 * It belongs to no learner: there is one deck (FR-085). The subject's name and
 * the cards' ids are random because both are unique across that one deck now,
 * so two fixtures must not collide.
 */
export async function seedDeck({
  examDate,
  cardCount = 3,
}: {
  examDate: string | null
  cardCount?: number
}): Promise<SeededDeck> {
  return asOwner(async (client) => {
    const subject = await client.query<{ id: string }>(
      `insert into subjects (name, exam_date) values ($1, $2) returning id`,
      [`Subject ${Math.random().toString(36).slice(2, 8)}`, examDate],
    )
    const subjectId = subject.rows[0].id

    const chapter = await client.query<{ id: string }>(
      `insert into chapters (subject_id, name) values ($1, 'Chapter one') returning id`,
      [subjectId],
    )
    const chapterId = chapter.rows[0].id

    const cardIds: string[] = []
    for (let index = 0; index < cardCount; index += 1) {
      const card = await client.query<{ id: string }>(
        `insert into cards (external_id, subject_id, chapter_id, question, answer)
         values ($1, $2, $3, $4, $5) returning id`,
        [
          Math.floor(Math.random() * 1_000_000_000) + index,
          subjectId,
          chapterId,
          `Question ${index}`,
          `Answer ${index}`,
        ],
      )
      cardIds.push(card.rows[0].id)
    }

    return { subjectId, chapterId, cardIds }
  })
}

/**
 * Gives a card a scheduling state for one learner, as a review would.
 *
 * One row per learner per card since spec 022, so the conflict target names
 * both: two learners holding the same card is the ordinary case, not a clash.
 */
export async function setCardState(
  learnerId: string,
  cardId: string,
  state: {
    due: string
    scheduledDays: number
    lastGrade: number | null
    reps?: number
    lapses?: number
  },
): Promise<void> {
  await pool.query(
    `insert into card_states
       (card_id, learner_id, fsrs_card, due, scheduled_days, reps, lapses, last_grade, last_review)
     values ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, now())
     on conflict (learner_id, card_id) do update set
       due = excluded.due,
       scheduled_days = excluded.scheduled_days,
       last_grade = excluded.last_grade`,
    [
      cardId,
      learnerId,
      JSON.stringify({ dueAt: state.due, scheduledDays: state.scheduledDays }),
      state.due,
      state.scheduledDays,
      state.reps ?? 1,
      state.lapses ?? 0,
      state.lastGrade,
    ],
  )
}

export async function addReview(
  learnerId: string,
  cardId: string,
  review: { grade: number; mode: 'scheduled' | 'drill'; reviewedAt: string },
): Promise<void> {
  await pool.query(
    `insert into reviews (learner_id, card_id, client_review_id, grade, mode, reviewed_at)
     values ($1, $2, gen_random_uuid(), $3, $4, $5)`,
    [learnerId, cardId, review.grade, review.mode, review.reviewedAt],
  )
}

/**
 * Stores a session position for one learner and subject (spec 026).
 *
 * As the learner rather than the owner, because the point of the fixture is
 * that the policy allows a learner to write their own.
 */
export async function addStudySession(
  learnerId: string,
  subjectId: string,
  session: { day: string; cardIds: string[] },
): Promise<void> {
  await pool.query(
    `insert into study_sessions (learner_id, subject_id, day, position, baseline)
     values ($1, $2, $3, $4::jsonb, $5::jsonb)
     on conflict (learner_id, subject_id) do update set
       day = excluded.day,
       position = excluded.position`,
    [
      learnerId,
      subjectId,
      session.day,
      JSON.stringify({
        passNumber: 1,
        cardIds: session.cardIds,
        grades: [],
        reviewIds: [],
      }),
      JSON.stringify([]),
    ],
  )
}
