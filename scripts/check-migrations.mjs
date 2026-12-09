/**
 * Are the migrations in this repository actually in the hosted database?
 *
 *   pnpm migrations:check
 *
 * A deployment does not run migrations. Vercel ships `main` the moment it
 * merges, so the application can reach production ahead of its schema unless
 * someone remembers `pnpm supabase db push --remote` — and the failure is
 * quiet. Spec 026's `study_sessions` arrived as code without its table: every
 * page rendered, every grade saved, and resuming a session simply did nothing.
 * The README has warned about this in prose since it happened to six
 * migrations at once; prose is evidently not enough.
 *
 * This asks the linked project what it has and compares. It needs the Supabase
 * CLI logged in and the project linked — the same state `db push` needs, so
 * there is nothing extra to set up. It is read-only: it pushes nothing.
 *
 * The CLI's output format is not relied on. Version 3.1.0 prints JSON when
 * asked for a table and a table when asked for JSON, depending on whether
 * stdout is a terminal, and the two are inverted from what a script would
 * want. So both are accepted and neither is requested.
 */

import { execFileSync } from 'node:child_process'

const STAMP = /^\d{14}$/

/** The `{"migrations": [...]}` object, if this run produced one. */
function fromJson(raw) {
  const start = raw.indexOf('{"migrations"')
  if (start === -1) return null

  const end = raw.indexOf('\n', start)
  const parsed = JSON.parse(end === -1 ? raw.slice(start) : raw.slice(start, end))
  return parsed.migrations.map((row) => [row.local ?? '', row.remote ?? ''])
}

/** The same thing read off the printed table. */
function fromTable(raw) {
  const rows = []
  for (const line of raw.split('\n')) {
    if (!line.includes('|')) continue

    // A blank column is a backticked space, so the backticks come off before
    // the trim rather than after it.
    const [local, remote] = line.split('|').map((column) => column.replaceAll('`', '').trim())
    if (STAMP.test(local) || STAMP.test(remote)) rows.push([local, remote])
  }
  return rows
}

/** `[local, remote]` for every migration either side knows about. */
function migrationRows() {
  const raw = execFileSync('npx', ['supabase', 'migration', 'list', '--remote'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
  })

  const rows = fromJson(raw) ?? fromTable(raw)

  if (rows.length === 0) {
    throw new Error('no migrations found in the CLI output — is the project linked?')
  }
  return rows
}

const rows = migrationRows()

// A blank remote is a migration the hosted database has never run. A blank
// local is one it has run that this checkout does not have, which is its own
// kind of surprise and worth naming.
const missing = rows.filter(([local, remote]) => STAMP.test(local) && !STAMP.test(remote))
const unknown = rows.filter(([local, remote]) => STAMP.test(remote) && !STAMP.test(local))

for (const [, remote] of unknown) {
  console.warn(`! ${remote} is in the hosted database but not in this checkout`)
}

if (missing.length > 0) {
  console.error(
    `\n✗ ${missing.length} migration(s) in this checkout are NOT in the hosted database:\n`,
  )
  for (const [local] of missing) console.error(`    ${local}`)
  console.error('\nApply them with:\n\n    pnpm supabase db push --remote\n')
  process.exit(1)
}

console.log(`✓ all ${rows.length} migrations are applied to the hosted database`)
process.exit(unknown.length > 0 ? 1 : 0)
