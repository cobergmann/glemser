/**
 * Seed command (T024).
 *
 * Imports a CSV into the local database through `lib/import/`, the same path
 * the upload screen will use, so development data and production data cannot
 * drift apart in how they were created. It writes as the learner, with the
 * `authenticated` role and the JWT claims PostgREST would set, so RLS applies
 * to the seed exactly as it applies to the application.
 *
 *   pnpm seed
 *   pnpm seed --file path/to/cards.csv --email me@example.test
 *
 * Refuses to run against anything but a local database: seeding a hosted
 * project with development data is not a mistake worth leaving available.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { Pool, type PoolClient } from 'pg'
import { runImport, type ImportStore, type NewCardRow } from '@/lib/import/persist'
import type { RowRejection } from '@/lib/import/parse'

const LOCAL_DB_URL = 'postgresql://postgres:postgres@127.0.0.1:54322/postgres'
const DEFAULT_CSV = 'flashcards_2026-11-10.csv'
const DEFAULT_EMAIL = 'dev@example.test'

type Options = { file: string; email: string; timezone: string }

function parseArgs(argv: string[]): Options {
  const options: Options = {
    file: DEFAULT_CSV,
    email: DEFAULT_EMAIL,
    timezone: 'Europe/London',
  }

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]
    const value = argv[index + 1]
    if (flag === '--file' && value) {
      options.file = value
      index += 1
    } else if (flag === '--email' && value) {
      options.email = value
      index += 1
    } else if (flag === '--timezone' && value) {
      options.timezone = value
      index += 1
    } else {
      throw new Error(`Unknown or incomplete argument: ${flag}`)
    }
  }

  return options
}

/**
 * Only a database on this machine. A hostname check is crude, but the failure
 * it prevents — development cards written into the learner's real deck — is
 * not recoverable by hand.
 */
function assertLocal(connectionString: string): void {
  const { hostname } = new URL(connectionString)
  const local = ['127.0.0.1', 'localhost', '::1', '[::1]']
  if (!local.includes(hostname)) {
    throw new Error(
      `Refusing to seed ${hostname}: the seed command only runs against a local database. ` +
        `Unset SUPABASE_DB_URL or point it at ${LOCAL_DB_URL}.`,
    )
  }
}

/**
 * Finds the learner by email, or creates them with their settings row — and
 * either way makes them a deck curator, because the import below writes the
 * shared deck and the policies on it refuse anyone else (FR-090).
 *
 * The curator row is written here, before the connection switches to the
 * learner's own role: `deck_curators` has no insert policy at all, which is
 * what stops an account granting itself curation (FR-091). A seed running as
 * the database owner is the development equivalent of the dashboard.
 */
async function ensureLearner(client: PoolClient, email: string, timezone: string): Promise<string> {
  const found = await client.query<{ id: string }>(`select id from auth.users where email = $1`, [
    email,
  ])

  const created =
    found.rows.length > 0
      ? found
      : await client.query<{ id: string }>(
          `insert into auth.users (id, instance_id, aud, role, email)
           values (gen_random_uuid(), '00000000-0000-0000-0000-000000000000',
                   'authenticated', 'authenticated', $1)
           returning id`,
          [email],
        )

  const learnerId = created.rows[0].id

  await client.query(
    `insert into learner_settings (learner_id, timezone) values ($1, $2)
     on conflict (learner_id) do nothing`,
    [learnerId, timezone],
  )

  await client.query(
    `insert into deck_curators (learner_id) values ($1) on conflict (learner_id) do nothing`,
    [learnerId],
  )

  return learnerId
}

/**
 * The store, over a connection already switched to the learner. Every
 * statement here is one RLS will check, so a policy mistake fails the seed
 * rather than passing silently.
 */
function postgresStore(client: PoolClient, learnerId: string): ImportStore {
  return {
    async existingExternalIds() {
      const { rows } = await client.query<{ external_id: string }>(`select external_id from cards`)
      return new Set(rows.map((row) => Number(row.external_id)))
    },

    async ensureSubject(name: string) {
      const { rows } = await client.query<{
        id: string
        exam_date: string | null
        created: boolean
      }>(
        `with inserted as (
           insert into subjects (name) values ($1)
           on conflict (name) do nothing
           returning id, exam_date
         )
         select id, exam_date, true as created from inserted
         union all
         select id, exam_date, false as created from subjects where name = $1
         order by created desc
         limit 1`,
        [name],
      )
      const row = rows[0]
      return { id: row.id, created: row.created, hasExamDate: row.exam_date !== null }
    },

    async ensureChapter(subjectId: string, name: string) {
      const { rows } = await client.query<{ id: string }>(
        `with inserted as (
           insert into chapters (subject_id, name) values ($1, $2)
           on conflict (subject_id, name) do nothing
           returning id
         )
         select id, true as created from inserted
         union all
         select id, false as created from chapters where subject_id = $1 and name = $2
         order by created desc
         limit 1`,
        [subjectId, name],
      )
      return { id: rows[0].id }
    },

    async createBatch(input: {
      filename: string
      added: number
      skipped: number
      rejected: readonly RowRejection[]
    }) {
      const { rows } = await client.query<{ id: string }>(
        `insert into import_batches (learner_id, filename, added, skipped, rejected)
         values ($1, $2, $3, $4, $5::jsonb)
         returning id`,
        [learnerId, input.filename, input.added, input.skipped, JSON.stringify(input.rejected)],
      )
      return { id: rows[0].id }
    },

    async insertCards(rows: readonly NewCardRow[]) {
      // The card carries no learner: it is the deck's, and only a curator may
      // write it. The scheduling rows below are the seeded learner's own.
      const values: unknown[] = []
      const tuples = rows.map((row, index) => {
        const at = index * 6
        values.push(
          row.externalId,
          row.subjectId,
          row.chapterId,
          row.question,
          row.answer,
          row.importBatchId,
        )
        return `($${at + 1}, $${at + 2}, $${at + 3}, $${at + 4}, $${at + 5}, $${at + 6})`
      })

      const inserted = await client.query<{ id: string; external_id: string }>(
        `insert into cards
           (external_id, subject_id, chapter_id, question, answer, import_batch_id)
         values ${tuples.join(', ')}
         returning id, external_id`,
        values,
      )

      const cardIdByExternalId = new Map(
        inserted.rows.map((row) => [Number(row.external_id), row.id]),
      )

      // A card with no state would never reach the due queue, so the two are
      // written together or not at all — this runs inside the transaction.
      const stateValues: unknown[] = []
      const stateTuples = rows.map((row, index) => {
        const at = index * 4
        stateValues.push(
          cardIdByExternalId.get(row.externalId),
          learnerId,
          JSON.stringify(row.fsrsCard),
          row.due,
        )
        return `($${at + 1}, $${at + 2}, $${at + 3}::jsonb, $${at + 4}::timestamptz)`
      })

      await client.query(
        `insert into card_states (card_id, learner_id, fsrs_card, due)
         values ${stateTuples.join(', ')}`,
        stateValues,
      )
    },
  }
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2))
  const connectionString = process.env.SUPABASE_DB_URL ?? LOCAL_DB_URL
  assertLocal(connectionString)

  const csv = await readFile(path.resolve(options.file), 'utf8')
  const filename = path.basename(options.file)

  const pool = new Pool({ connectionString, max: 1 })
  const client = await pool.connect()

  try {
    const learnerId = await ensureLearner(client, options.email, options.timezone)

    await client.query('begin')
    await client.query(`select set_config('request.jwt.claims', $1, true)`, [
      JSON.stringify({ sub: learnerId, role: 'authenticated' }),
    ])
    await client.query('set local role authenticated')

    const result = await runImport({ store: postgresStore(client, learnerId), csv, filename })

    if (!result.ok) {
      await client.query('rollback')
      console.error(`\nThe file was rejected whole: ${result.reason}\n`)
      process.exitCode = 1
      return
    }

    await client.query('commit')

    const { report } = result
    console.log(`\nSeeded ${filename} as ${options.email}`)
    console.log(`  added    ${report.added}`)
    console.log(`  skipped  ${report.skipped}  (already held, left untouched)`)
    console.log(`  rejected ${report.rejected.length}`)
    if (report.derivedIds > 0) {
      console.log(`  derived  ${report.derivedIds}  (no id in the file; derived from card text)`)
    }

    for (const rejection of report.rejected) {
      console.log(`    line ${rejection.line} (id ${rejection.id ?? '-'}): ${rejection.reason}`)
    }

    if (report.newSubjectsNeedingExamDate.length > 0) {
      console.log('\n  New subjects with no exam date yet:')
      for (const subject of report.newSubjectsNeedingExamDate) {
        console.log(`    ${subject.subject}`)
      }
      console.log('  Scheduling stays uncapped until each one has a date (FR-021).')
    }

    console.log('')
  } catch (error) {
    await client.query('rollback').catch(() => {})
    throw error
  } finally {
    client.release()
    await pool.end()
  }
}

main().catch((error: unknown) => {
  console.error(`\n${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
})
