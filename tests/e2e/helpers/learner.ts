/**
 * A signed-in learner with a known deck.
 *
 * The sign-in screen offers only Google, and an end-to-end test cannot drive
 * Google. So the session is built the way the application itself would end up
 * with one: `@supabase/ssr` signs in against the local stack and we record the
 * cookies it writes, rather than hand-assembling a cookie whose format would
 * drift the next time the library changes it.
 *
 * Always the local stack. These tests write data, so the hosted project is out
 * of bounds whatever providers it happens to accept.
 */

import { randomUUID } from 'node:crypto'
import type { BrowserContext } from '@playwright/test'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { Pool } from 'pg'
import { localStack } from './local-stack'
import { newCardState, reviewCard, type Grade } from '@/lib/scheduler/scheduler'

export type SeededCard = {
  cardId: string
  question: string
  answer: string
}

export type SeededSubject = {
  subjectId: string
  name: string
  cards: SeededCard[]
}

/**
 * Unique per run — the `(learner_id, external_id)` constraint is per learner,
 * but a fixture that reused ids across subjects within one learner would
 * collide — and ascending within a subject's card list.
 */
const EXTERNAL_ID_BASE = Math.floor(Math.random() * 1_000_000) * 1_000
let externalIdRun = 0

function externalIdFor(index: number): number {
  if (index === 0) externalIdRun += 1
  return EXTERNAL_ID_BASE + externalIdRun * 1_000 + index
}

let pool: Pool | undefined

function db(): Pool {
  pool ??= new Pool({ connectionString: localStack().dbUrl, max: 4 })
  return pool
}

export async function closeDb(): Promise<void> {
  await pool?.end()
  pool = undefined
}

/** Creates a confirmed user on the local stack and returns their id and credentials. */
async function createUser(): Promise<{ id: string; email: string; password: string }> {
  const { apiUrl, serviceRoleKey } = localStack()
  const admin = createClient(apiUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })

  const email = `learner-${randomUUID()}@example.test`
  const password = randomUUID()

  const { data, error } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  })
  if (error || !data.user) throw new Error(`could not create a test learner: ${error?.message}`)

  return { id: data.user.id, email, password }
}

/**
 * Signs in and copies the resulting cookies into the browser context, so the
 * application sees exactly the session it would have issued itself.
 */
async function signIn(context: BrowserContext, email: string, password: string): Promise<void> {
  const { apiUrl, anonKey } = localStack()
  const written: { name: string; value: string }[] = []

  const client = createServerClient(apiUrl, anonKey, {
    cookies: {
      getAll: () => [],
      setAll: (cookies) => {
        for (const { name, value } of cookies) written.push({ name, value })
      },
    },
  })

  const { error } = await client.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`could not sign the test learner in: ${error.message}`)
  if (written.length === 0) throw new Error('sign-in wrote no cookies')

  await context.addCookies(
    written.map((cookie) => ({
      name: cookie.name,
      value: cookie.value,
      domain: 'localhost',
      path: '/',
      httpOnly: false,
      secure: false,
      sameSite: 'Lax' as const,
    })),
  )
}

export type CardSpec = {
  question: string
  answer: string
  /** Defaults to 'Chapter one'. Named only when a test needs two chapters. */
  chapter?: string
  due?: string
  lastGrade?: number
  /**
   * `card_confidence` calls a card confident at 21 days or more with a last
   * grade above Again, so readiness fixtures set this rather than hoping a
   * real review lands on the right side of the line.
   */
  scheduledDays?: number
  /** Writes a scheduled review at grade Good, which is what `card_coverage` looks for. */
  covered?: boolean
  suspended?: boolean
  flagged?: boolean
}

export type SubjectSpec = {
  name: string
  examDate: string | null
  /** Cards already due. Omit `due` for an unseen card with no state row yet. */
  cards: CardSpec[]
}

/**
 * Writes a deck straight to the database rather than importing a CSV: these
 * tests are about the study loop, and going through the import screen would
 * make every one of them depend on User Story 2.
 */
async function seedDeck(learnerId: string, specs: SubjectSpec[]): Promise<SeededSubject[]> {
  const client = await db().connect()
  try {
    await client.query('begin')
    await client.query(
      `insert into learner_settings (learner_id, timezone) values ($1, 'Europe/London')
       on conflict (learner_id) do nothing`,
      [learnerId],
    )

    const seeded: SeededSubject[] = []

    for (const spec of specs) {
      const subject = await client.query<{ id: string }>(
        `insert into subjects (learner_id, name, exam_date) values ($1, $2, $3) returning id`,
        [learnerId, spec.name, spec.examDate],
      )
      const subjectId = subject.rows[0].id

      // Chapters are created on demand, so a fixture that never mentions one
      // still gets 'Chapter one' and the specs written before drilling keep
      // asserting on exactly the text they always did.
      const chapterIds = new Map<string, string>()

      async function chapterFor(name: string): Promise<string> {
        const held = chapterIds.get(name)
        if (held) return held

        const chapter = await client.query<{ id: string }>(
          `insert into chapters (learner_id, subject_id, name) values ($1, $2, $3)
           returning id`,
          [learnerId, subjectId, name],
        )
        chapterIds.set(name, chapter.rows[0].id)
        return chapter.rows[0].id
      }

      const cards: SeededCard[] = []
      for (const [index, card] of spec.cards.entries()) {
        const chapterId = await chapterFor(card.chapter ?? 'Chapter one')

        const inserted = await client.query<{ id: string }>(
          `insert into cards
             (learner_id, external_id, subject_id, chapter_id, question, answer,
              suspended, flagged)
           values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
          [
            learnerId,
            // Deterministic and ascending in fixture order, so a drill's deck
            // ordering is something a test can assert on.
            externalIdFor(index),
            subjectId,
            chapterId,
            card.question,
            card.answer,
            card.suspended ?? false,
            card.flagged ?? false,
          ],
        )
        const cardId = inserted.rows[0].id

        // Every card gets a state row, as the import does. The FSRS card is
        // produced by the real scheduler rather than imitated here: a
        // hand-written one is rejected by ts-fsrs, and a fixture that only
        // looked like the real thing would test nothing.
        const due = card.due ?? new Date().toISOString()
        const yesterday = new Date(Date.now() - 86_400_000)

        let fsrsCard = await newCardState(yesterday)
        let reps = 0

        if (card.lastGrade != null) {
          // A card the learner has already answered: state and stability come
          // from a genuine review, so it is not treated as unseen by the
          // queue, which always offers new cards regardless of their due date.
          const reviewed = await reviewCard({
            fsrsCard,
            grade: card.lastGrade as Grade,
            now: yesterday,
            examDate: spec.examDate,
            timeZone: 'Europe/London',
          })
          fsrsCard = reviewed.fsrsCard
          reps = reviewed.reps
        }

        // The column and the card must agree on when this card is next due.
        fsrsCard = { ...fsrsCard, dueAt: due }

        await client.query(
          `insert into card_states
             (card_id, learner_id, fsrs_card, due, scheduled_days, reps, lapses, last_grade)
           values ($1, $2, $3::jsonb, $4, $5, $6, 0, $7)`,
          [
            cardId,
            learnerId,
            JSON.stringify(fsrsCard),
            due,
            card.scheduledDays ?? 0,
            reps,
            card.lastGrade ?? null,
          ],
        )

        if (card.covered) {
          // `card_coverage` asks whether a scheduled review ever graded this
          // card Good or better; nothing else about the row matters to it.
          await client.query(
            `insert into reviews
               (learner_id, card_id, client_review_id, grade, mode, reviewed_at)
             values ($1, $2, gen_random_uuid(), 3, 'scheduled', now())`,
            [learnerId, cardId],
          )
        }

        cards.push({ cardId, question: card.question, answer: card.answer })
      }

      seeded.push({ subjectId, name: spec.name, cards })
    }

    await client.query('commit')
    return seeded
  } catch (error) {
    await client.query('rollback')
    throw error
  } finally {
    client.release()
  }
}

export type Credentials = { email: string; password: string }

export type Learner = {
  id: string
  subjects: SeededSubject[]
  /** So the same learner can be signed in on a second device. */
  credentials: Credentials
}

/**
 * Signs an existing learner into another browser context — a second device,
 * with its own cookie jar, sharing one account.
 */
export async function signInAs(context: BrowserContext, credentials: Credentials): Promise<void> {
  await signIn(context, credentials.email, credentials.password)
}

/** A signed-in learner whose deck is exactly `specs`. */
export async function signedInLearner(
  context: BrowserContext,
  specs: SubjectSpec[],
): Promise<Learner> {
  const user = await createUser()
  const subjects = await seedDeck(user.id, specs)
  await signIn(context, user.email, user.password)
  return {
    id: user.id,
    subjects,
    credentials: { email: user.email, password: user.password },
  }
}

/** The card's stored schedule, for assertions the interface cannot make. */
export async function cardState(
  cardId: string,
): Promise<{ due: Date; scheduledDays: number; clamped: boolean; lastGrade: number | null }> {
  const { rows } = await db().query<{
    due: Date
    scheduled_days: number
    clamped: boolean
    last_grade: number | null
  }>(`select due, scheduled_days, clamped, last_grade from card_states where card_id = $1`, [
    cardId,
  ])
  if (rows.length === 0) throw new Error(`no card_states row for ${cardId}`)
  return {
    due: rows[0].due,
    scheduledDays: rows[0].scheduled_days,
    clamped: rows[0].clamped,
    lastGrade: rows[0].last_grade,
  }
}

/**
 * A subject's exam date as `YYYY-MM-DD`, or null.
 *
 * node-postgres turns a DATE into a Date at local midnight, and formatting
 * that through toISOString shifts the day for anyone west of UTC — so the
 * parts are read locally instead.
 */
export async function examDateFor(learnerId: string, subject: string): Promise<string | null> {
  const { rows } = await db().query<{ exam_date: Date | string | null }>(
    `select exam_date from subjects where learner_id = $1 and name = $2`,
    [learnerId, subject],
  )
  if (rows.length === 0) throw new Error(`no subject named ${subject} for this learner`)

  const value = rows[0].exam_date
  if (value === null) return null
  if (typeof value === 'string') return value.slice(0, 10)

  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${value.getFullYear()}-${month}-${day}`
}

/**
 * The entire `card_states` row as JSON text.
 *
 * FR-030 says a drill leaves the scheduling state alone, and "alone" is worth
 * checking literally: comparing two snapshots catches a change to any column,
 * `fsrs_card` and `updated_at` included, rather than only the four fields a
 * test thought to name.
 */
export async function cardStateSnapshot(cardId: string): Promise<string> {
  const { rows } = await db().query<{ row: string }>(
    `select row_to_json(card_states)::text as row from card_states where card_id = $1`,
    [cardId],
  )
  if (rows.length === 0) throw new Error(`no card_states row for ${cardId}`)
  return rows[0].row
}

export async function cardFlags(cardId: string): Promise<{ suspended: boolean; flagged: boolean }> {
  const { rows } = await db().query<{ suspended: boolean; flagged: boolean }>(
    `select suspended, flagged from cards where id = $1`,
    [cardId],
  )
  if (rows.length === 0) throw new Error(`no card ${cardId}`)
  return rows[0]
}

export async function timezoneFor(learnerId: string): Promise<string | null> {
  const { rows } = await db().query<{ timezone: string }>(
    `select timezone from learner_settings where learner_id = $1`,
    [learnerId],
  )
  return rows.length === 0 ? null : rows[0].timezone
}

export async function cardCount(learnerId: string): Promise<number> {
  const { rows } = await db().query<{ count: string }>(
    `select count(*)::text as count from cards where learner_id = $1`,
    [learnerId],
  )
  return Number(rows[0].count)
}

/** Cards that have a scheduling state. Should always equal cardCount. */
export async function cardStateCount(learnerId: string): Promise<number> {
  const { rows } = await db().query<{ count: string }>(
    `select count(*)::text as count from card_states where learner_id = $1`,
    [learnerId],
  )
  return Number(rows[0].count)
}

export async function reviewCount(learnerId: string): Promise<number> {
  const { rows } = await db().query<{ count: string }>(
    `select count(*)::text as count from reviews where learner_id = $1`,
    [learnerId],
  )
  return Number(rows[0].count)
}

/**
 * Scheduled reviews on past days, which is what a streak is made of.
 *
 * Written straight to `reviews` because the streak is derived from history
 * and there is no other way to have studied last Tuesday. Noon UTC is inside
 * the same London day all year, so the fixture's days are the days
 * `daily_activity` groups them into.
 */
export async function recordScheduledReviews(
  learnerId: string,
  cardId: string,
  days: readonly string[],
): Promise<void> {
  for (const day of days) {
    await db().query(
      `insert into reviews (learner_id, card_id, client_review_id, grade, mode, reviewed_at)
       values ($1, $2, gen_random_uuid(), 3, 'scheduled', $3)`,
      [learnerId, cardId, `${day}T12:00:00Z`],
    )
  }
}

export type ReviewRecord = { grade: number; mode: string; scheduledDays: number | null }

/** The learner's review history for one card, oldest first. */
export async function reviewsFor(cardId: string): Promise<ReviewRecord[]> {
  const { rows } = await db().query<{
    grade: number
    mode: string
    scheduled_days: number | null
  }>(
    `select grade, mode, scheduled_days from reviews where card_id = $1
     order by reviewed_at asc, id asc`,
    [cardId],
  )
  return rows.map((row) => ({
    grade: row.grade,
    mode: row.mode,
    scheduledDays: row.scheduled_days,
  }))
}
