/**
 * The Supabase-backed `ImportStore`.
 *
 * The counterpart to the Postgres store in scripts/seed.mts: same port, same
 * ordering guarantees, different transport. That is the arrangement T024
 * settled on so that development data and production data arrive by the same
 * path — `lib/import/persist.ts` holds the rules, and neither store repeats
 * them.
 *
 * Since spec 022 the deck carries no learner at all: subjects, chapters and
 * cards are one deck, and the policies on them authorise the write by asking
 * whether the caller curates rather than by checking a column. The learner id
 * is still needed for the batch, which records who imported what, and for the
 * scheduling rows `import_cards` writes for the importer.
 */

import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { ImportStore, NewCardRow, SubjectRef } from '@/lib/import/persist'
import type { RowRejection } from '@/lib/import/parse'

/** Postgres unique violation, which here means someone else got there first. */
const UNIQUE_VIOLATION = '23505'

function isUniqueViolation(error: { code?: string } | null): boolean {
  return error?.code === UNIQUE_VIOLATION
}

export function createImportStore(supabase: SupabaseClient, learnerId: string): ImportStore {
  return {
    async existingExternalIds(): Promise<ReadonlySet<number>> {
      // One page would silently truncate a deck past the PostgREST default,
      // and a truncated set reports held cards as new — the one failure this
      // whole module exists to prevent. So it is paged explicitly.
      const ids = new Set<number>()
      const pageSize = 1000

      for (let from = 0; ; from += pageSize) {
        const { data, error } = await supabase
          .from('cards')
          .select('external_id')
          .order('external_id', { ascending: true })
          .range(from, from + pageSize - 1)

        if (error) throw new Error(error.message)

        const rows = (data ?? []) as unknown as { external_id: number | string }[]
        for (const row of rows) ids.add(Number(row.external_id))
        if (rows.length < pageSize) break
      }

      return ids
    },

    async ensureSubject(name: string): Promise<SubjectRef> {
      const existing = await supabase
        .from('subjects')
        .select('id, exam_date')
        .eq('name', name)
        .maybeSingle<{ id: string; exam_date: string | null }>()

      if (existing.data) {
        return {
          id: existing.data.id,
          created: false,
          hasExamDate: existing.data.exam_date !== null,
        }
      }

      const inserted = await supabase
        .from('subjects')
        .insert({ name })
        .select('id, exam_date')
        .single<{ id: string; exam_date: string | null }>()

      if (inserted.error) {
        // Two imports at once. The row exists now; report it as found rather
        // than created, so the learner is not asked for an exam date twice.
        if (isUniqueViolation(inserted.error)) {
          const retry = await supabase
            .from('subjects')
            .select('id, exam_date')
            .eq('name', name)
            .single<{ id: string; exam_date: string | null }>()
          if (retry.error) throw new Error(retry.error.message)
          return { id: retry.data.id, created: false, hasExamDate: retry.data.exam_date !== null }
        }
        throw new Error(inserted.error.message)
      }

      return {
        id: inserted.data.id,
        created: true,
        hasExamDate: inserted.data.exam_date !== null,
      }
    },

    async ensureChapter(subjectId: string, name: string): Promise<{ id: string }> {
      const existing = await supabase
        .from('chapters')
        .select('id')
        .eq('subject_id', subjectId)
        .eq('name', name)
        .maybeSingle<{ id: string }>()

      if (existing.data) return { id: existing.data.id }

      const inserted = await supabase
        .from('chapters')
        .insert({ subject_id: subjectId, name })
        .select('id')
        .single<{ id: string }>()

      if (inserted.error) {
        if (isUniqueViolation(inserted.error)) {
          const retry = await supabase
            .from('chapters')
            .select('id')
            .eq('subject_id', subjectId)
            .eq('name', name)
            .single<{ id: string }>()
          if (retry.error) throw new Error(retry.error.message)
          return { id: retry.data.id }
        }
        throw new Error(inserted.error.message)
      }

      return { id: inserted.data.id }
    },

    async createBatch(input: {
      filename: string
      added: number
      skipped: number
      rejected: readonly RowRejection[]
    }): Promise<{ id: string }> {
      const { data, error } = await supabase
        .from('import_batches')
        .insert({
          learner_id: learnerId,
          filename: input.filename,
          added: input.added,
          skipped: input.skipped,
          rejected: input.rejected,
        })
        .select('id')
        .single<{ id: string }>()

      if (error) throw new Error(error.message)
      return { id: data.id }
    },

    async insertCards(rows: readonly NewCardRow[]): Promise<void> {
      // One call, because the cards and their scheduling state have to land
      // together: see the comment on import_cards in the migration.
      const { data, error } = await supabase.rpc('import_cards', {
        p_rows: rows.map((row) => ({
          external_id: row.externalId,
          subject_id: row.subjectId,
          chapter_id: row.chapterId,
          question: row.question,
          answer: row.answer,
          import_batch_id: row.importBatchId,
          fsrs_card: row.fsrsCard,
          due: row.due,
        })),
      })

      if (error) throw new Error(error.message)

      const written = typeof data === 'number' ? data : 0
      if (written !== rows.length) {
        throw new Error(`import wrote ${written} of ${rows.length} cards`)
      }
    },
  }
}
