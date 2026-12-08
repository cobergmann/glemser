'use server'

/**
 * The Wednesday import (T037).
 *
 * This is a wrapper and nothing more. Parsing, idempotence, batch history and
 * the ordering of writes all live in lib/import/, which the seed command
 * drives over a direct Postgres connection and this drives over the learner's
 * Supabase client. Any rule that appeared here would be a second definition of
 * an import, and the two would disagree within a month.
 */

import { refresh } from 'next/cache'
import { requireLearner } from '@/lib/auth/session'
import { isCurator } from '@/lib/auth/curator'
import { createClient } from '@/lib/supabase/server'
import { createImportStore } from '@/lib/import/supabase-store'
import { runImport, type ImportReport } from '@/lib/import/persist'

/**
 * Comfortably past the whole deck and well under the 1MB Server Action body
 * limit, so an oversized file is refused with a sentence rather than a
 * framework error.
 */
const MAX_BYTES = 512 * 1024

export type ImportOutcome = { ok: true; report: ImportReport } | { ok: false; reason: string }

export async function importCsv(form: FormData): Promise<ImportOutcome> {
  const learner = await requireLearner()

  // The deck is shared, so an import is a change to everyone's cards. Both
  // `import_cards` and the policy on `cards` refuse a non-curator as well —
  // this is the sentence the learner sees rather than the enforcement
  // (FR-090, FR-092).
  if (!(await isCurator())) {
    return {
      ok: false,
      reason: 'Only the deck curator can import cards. Nothing was changed.',
    }
  }

  const file = form.get('file')
  if (!(file instanceof File) || file.size === 0) {
    return { ok: false, reason: 'Choose a CSV file to import.' }
  }

  if (file.size > MAX_BYTES) {
    return {
      ok: false,
      reason: `That file is ${Math.round(file.size / 1024)}KB. The limit is ${MAX_BYTES / 1024}KB.`,
    }
  }

  const csv = await file.text()

  const { supabase } = await createClient()
  const store = createImportStore(supabase, learner.id)

  const result = await runImport({ store, csv, filename: file.name })

  // The due count on the entry screen has just changed.
  if (result.ok) refresh()

  return result.ok ? { ok: true, report: result.report } : { ok: false, reason: result.reason }
}
