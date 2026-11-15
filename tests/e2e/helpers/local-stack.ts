/**
 * Where the end-to-end suite points.
 *
 * Always the local Supabase stack, never the hosted project: these tests
 * create learners, grade cards and expect to find their own fixtures. The
 * guard below is the same one scripts/seed.mts applies before it writes —
 * a mistyped env var must fail loudly rather than reach production data.
 */

import { execFileSync } from 'node:child_process'

export type LocalStack = {
  apiUrl: string
  anonKey: string
  serviceRoleKey: string
  dbUrl: string
}

const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost', '::1'])

function assertLocal(label: string, value: string): void {
  const { hostname } = new URL(value)
  if (!LOCAL_HOSTS.has(hostname)) {
    throw new Error(
      `Refusing to run end-to-end tests against ${label} ${hostname}. ` +
        'This suite writes data and must only target the local Supabase stack.',
    )
  }
}

let cached: LocalStack | undefined

export function localStack(): LocalStack {
  if (cached) return cached

  let raw: string
  try {
    raw = execFileSync('pnpm', ['supabase', 'status', '-o', 'env'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
  } catch {
    throw new Error(
      'The local Supabase stack is not running. Start it with `pnpm supabase start`, ' +
        'then run `pnpm test:e2e` again.',
    )
  }

  const values = new Map<string, string>()
  for (const line of raw.split('\n')) {
    const match = /^([A-Z0-9_]+)="?([^"]*)"?$/.exec(line.trim())
    if (match) values.set(match[1], match[2])
  }

  const apiUrl = values.get('API_URL')
  const anonKey = values.get('ANON_KEY')
  const serviceRoleKey = values.get('SERVICE_ROLE_KEY')
  const dbUrl = values.get('DB_URL')

  if (!apiUrl || !anonKey || !serviceRoleKey || !dbUrl) {
    throw new Error('`supabase status` did not report the local API URL, keys and database URL.')
  }

  assertLocal('the Supabase API at', apiUrl)
  assertLocal('the database at', dbUrl)

  cached = { apiUrl, anonKey, serviceRoleKey, dbUrl }
  return cached
}
