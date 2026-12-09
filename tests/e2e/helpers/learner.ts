/**
 * A signed-in learner with a known deck.
 *
 * The session is built rather than typed: `@supabase/ssr` signs in against the
 * local stack and we record the cookies it writes, so the application sees
 * exactly the session it would have issued itself and no test but
 * sign-in.spec.ts depends on the sign-in screen. Since spec 022 the screen
 * could be driven — it is a form now, not a Google round-trip — and
 * sign-in.spec.ts does drive it; the rest keep the shortcut, which is faster
 * and keeps a change to that screen from failing every other suite.
 *
 * **The deck is shared, so these fixtures are not independent.** One deck
 * exists for everybody (spec 022), subject names are unique across it, and the
 * entry screen counts every card in it — so a fixture cannot add its subjects
 * beside another test's and assert on a total. `seedDeck` therefore empties the
 * deck before writing, and the suite runs one test at a time
 * (`workers: 1` in playwright.config.ts). That also means a run deletes any
 * deck `pnpm seed` left in the local stack.
 *
 * Always the local stack. These tests write data, so the hosted project is out
 * of bounds whatever providers it happens to accept.
 */

import { randomUUID } from 'node:crypto'
import type { BrowserContext } from '@playwright/test'
import { createServerClient } from '@supabase/ssr'
import { createClient } from '@supabase/supabase-js'
import { Pool, type PoolClient } from 'pg'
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
 * Unique per run — `external_id` is unique across the whole deck since spec
 * 022, so two fixtures that reused an id would collide — and ascending within
 * a subject's card list.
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
 * Makes a learner a deck curator, which importing and moving an exam date both
 * require (FR-090).
 *
 * Written straight to the table, because `deck_curators` has no insert policy
 * at all and that absence is what stops an account granting itself curation
 * (FR-091). A direct connection is the test's stand-in for the dashboard.
 */
async function makeCurator(learnerId: string): Promise<void> {
  await db().query(
    `insert into deck_curators (learner_id) values ($1) on conflict (learner_id) do nothing`,
    [learnerId],
  )
}

/**
 * Empties the deck.
 *
 * There is one deck now, so "a learner whose deck is exactly `specs`" can only
 * be arranged by removing what is there. Chapters, cards, scheduling rows and
 * history all cascade from the subject; import batches are emptied too, since
 * a card's batch is set null rather than cascaded and the import screen counts
 * what it finds.
 */
async function clearDeck(client: PoolClient): Promise<void> {
  await client.query('delete from subjects')
  await client.query('delete from import_batches')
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
 *
 * The deck's own rows carry no learner. The scheduling rows do, and they are
 * written for `learnerId` — so this seeds one deck and one learner's standing
 * in it, which is the shape the application now has.
 */
async function seedDeck(learnerId: string, specs: SubjectSpec[]): Promise<SeededSubject[]> {
  const client = await db().connect()
  try {
    await client.query('begin')
    await clearDeck(client)
    await client.query(
      `insert into learner_settings (learner_id, timezone) values ($1, 'Europe/London')
       on conflict (learner_id) do nothing`,
      [learnerId],
    )

    const seeded: SeededSubject[] = []

    for (const spec of specs) {
      const subject = await client.query<{ id: string }>(
        `insert into subjects (name, exam_date) values ($1, $2) returning id`,
        [spec.name, spec.examDate],
      )
      const subjectId = subject.rows[0].id

      // Chapters are created on demand, so a fixture that never mentions one
      // still gets 'Chapter one' and the specs that assert on that text keep
      // working without naming a chapter.
      const chapterIds = new Map<string, string>()

      async function chapterFor(name: string): Promise<string> {
        const held = chapterIds.get(name)
        if (held) return held

        const chapter = await client.query<{ id: string }>(
          `insert into chapters (subject_id, name) values ($1, $2)
           returning id`,
          [subjectId, name],
        )
        chapterIds.set(name, chapter.rows[0].id)
        return chapter.rows[0].id
      }

      const cards: SeededCard[] = []
      for (const [index, card] of spec.cards.entries()) {
        const chapterId = await chapterFor(card.chapter ?? 'Chapter one')

        const inserted = await client.query<{ id: string }>(
          `insert into cards
             (external_id, subject_id, chapter_id, question, answer)
           values ($1, $2, $3, $4, $5) returning id`,
          [
            // Deterministic and ascending in fixture order, and a subject
            // session is ordered by it (orderSubjectQueue), so the order a
            // test writes its cards in is the order it will meet them.
            externalIdFor(index),
            subjectId,
            chapterId,
            card.question,
            card.answer,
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

        // Suspension and flagging are on this row, not on the card: they are
        // this learner's, and the card is everyone's (FR-086).
        await client.query(
          `insert into card_states
             (card_id, learner_id, fsrs_card, due, scheduled_days, reps, lapses, last_grade,
              suspended, flagged)
           values ($1, $2, $3::jsonb, $4, $5, $6, 0, $7, $8, $9)`,
          [
            cardId,
            learnerId,
            JSON.stringify(fsrsCard),
            due,
            card.scheduledDays ?? 0,
            reps,
            card.lastGrade ?? null,
            card.suspended ?? false,
            card.flagged ?? false,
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

/**
 * A signed-in learner, and a deck that holds exactly `specs`.
 *
 * A curator by default: importing and moving an exam date are a curator's to
 * do (FR-090), and most fixtures want to exercise the application rather than
 * the guard. Pass `{ curator: false }` for the learner the guard is about.
 */
export async function signedInLearner(
  context: BrowserContext,
  specs: SubjectSpec[],
  { curator = true }: { curator?: boolean } = {},
): Promise<Learner> {
  const user = await createUser()
  const subjects = await seedDeck(user.id, specs)
  if (curator) await makeCurator(user.id)
  await signIn(context, user.email, user.password)
  return {
    id: user.id,
    subjects,
    credentials: { email: user.email, password: user.password },
  }
}

/**
 * A second learner against the deck that is already there, studying nothing
 * yet: no subjects written, no scheduling rows, not a curator.
 *
 * This is the newcomer the shared deck is for (FR-087) — every card unseen and
 * due, and nothing of anyone else's history.
 */
export async function signedInNewcomer(context: BrowserContext): Promise<Learner> {
  const user = await createUser()
  await db().query(
    `insert into learner_settings (learner_id, timezone) values ($1, 'Europe/London')
     on conflict (learner_id) do nothing`,
    [user.id],
  )
  await signIn(context, user.email, user.password)
  return {
    id: user.id,
    subjects: [],
    credentials: { email: user.email, password: user.password },
  }
}

/**
 * An account that exists and has never signed in: no settings row, no
 * progress, not a curator.
 *
 * The dashboard's half of spec 022 — someone is handed an address and a
 * password (FR-081) — so that sign-in.spec.ts can type them in rather than
 * having the session handed to it.
 */
export async function newAccount(): Promise<Credentials & { id: string }> {
  const user = await createUser()
  return { id: user.id, email: user.email, password: user.password }
}

/** The card's stored schedule, for assertions the interface cannot make. */
export async function cardState(
  cardId: string,
  learnerId?: string,
): Promise<{ due: Date; scheduledDays: number; clamped: boolean; lastGrade: number | null }> {
  const { rows } = await db().query<{
    due: Date
    scheduled_days: number
    clamped: boolean
    last_grade: number | null
  }>(
    `select due, scheduled_days, clamped, last_grade from card_states
     where card_id = $1 and ($2::uuid is null or learner_id = $2)`,
    [cardId, learnerId ?? null],
  )
  if (rows.length === 0) throw new Error(`no card_states row for ${cardId}`)
  // One row per learner per card now, so an unqualified read is only
  // unambiguous while one learner has studied the card.
  if (rows.length > 1) throw new Error(`several learners have a row for ${cardId}; name one`)
  return {
    due: rows[0].due,
    scheduledDays: rows[0].scheduled_days,
    clamped: rows[0].clamped,
    lastGrade: rows[0].last_grade,
  }
}

/**
 * A subject's exam date as `YYYY-MM-DD`, or null. One date per subject, shared
 * by everyone (FR-093).
 *
 * node-postgres turns a DATE into a Date at local midnight, and formatting
 * that through toISOString shifts the day for anyone west of UTC — so the
 * parts are read locally instead.
 */
export async function examDateFor(subject: string): Promise<string | null> {
  const { rows } = await db().query<{ exam_date: Date | string | null }>(
    `select exam_date from subjects where name = $1`,
    [subject],
  )
  if (rows.length === 0) throw new Error(`no subject named ${subject} in the deck`)

  const value = rows[0].exam_date
  if (value === null) return null
  if (typeof value === 'string') return value.slice(0, 10)

  const month = String(value.getMonth() + 1).padStart(2, '0')
  const day = String(value.getDate()).padStart(2, '0')
  return `${value.getFullYear()}-${month}-${day}`
}

/**
 * Whether this learner has set the card aside or flagged it.
 *
 * Read from their own scheduling row rather than from the card: the card is
 * shared and holds no flags at all (FR-089). A card they have never been
 * scheduled has no row, and neither flag is set on it.
 */
export async function cardFlags(
  cardId: string,
  learnerId?: string,
): Promise<{ suspended: boolean; flagged: boolean }> {
  const { rows } = await db().query<{ suspended: boolean; flagged: boolean }>(
    `select suspended, flagged from card_states
     where card_id = $1 and ($2::uuid is null or learner_id = $2)`,
    [cardId, learnerId ?? null],
  )
  if (rows.length > 1) throw new Error(`several learners have a row for ${cardId}; name one`)
  return rows[0] ?? { suspended: false, flagged: false }
}

export async function timezoneFor(learnerId: string): Promise<string | null> {
  const { rows } = await db().query<{ timezone: string }>(
    `select timezone from learner_settings where learner_id = $1`,
    [learnerId],
  )
  return rows.length === 0 ? null : rows[0].timezone
}

/** Cards in the deck. There is one deck, so this takes no learner. */
export async function cardCount(): Promise<number> {
  const { rows } = await db().query<{ count: string }>(`select count(*)::text as count from cards`)
  return Number(rows[0].count)
}

/**
 * Cards this learner has a scheduling row for.
 *
 * Equal to `cardCount()` for the learner who imported the deck, and zero for
 * one who has never studied: a missing row means unseen (FR-087).
 */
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

/** The stored session for a learner and subject, or null (spec 026). */
export async function studySession(
  learnerId: string,
  subjectId: string,
): Promise<{ day: string; passNumber: number; cardIds: string[] } | null> {
  const { rows } = await db().query<{
    day: Date | string
    position: { passNumber: number; cardIds: string[] }
  }>(`select day, position from study_sessions where learner_id = $1 and subject_id = $2`, [
    learnerId,
    subjectId,
  ])
  if (rows.length === 0) return null

  const { day, position } = rows[0]
  return {
    // node-postgres hands back a DATE as a Date at local midnight, so the day
    // is read from the local parts rather than through toISOString.
    day:
      typeof day === 'string'
        ? day.slice(0, 10)
        : `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`,
    passNumber: position.passNumber,
    cardIds: position.cardIds,
  }
}

/**
 * Backdates a stored session, standing in for leaving one unfinished overnight
 * (FR-141). Faster and far steadier than moving the clock.
 */
export async function backdateStudySession(
  learnerId: string,
  subjectId: string,
  day: string,
): Promise<void> {
  const { rowCount } = await db().query(
    `update study_sessions set day = $3 where learner_id = $1 and subject_id = $2`,
    [learnerId, subjectId, day],
  )
  if (rowCount === 0) throw new Error(`no stored session for subject ${subjectId}`)
}
