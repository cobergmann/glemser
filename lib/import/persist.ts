/**
 * Running an import.
 *
 * The seed command and the server action behind the upload screen both come
 * through here, so development data and production data arrive by the same
 * path: same parsing, same idempotence, same batch history. Only the transport
 * differs, and that is what `ImportStore` abstracts — the seed drives it over a
 * direct Postgres connection, the server action over the learner's Supabase
 * client.
 *
 * Writes belong behind the port, not here. This keeps the ordering rules in one
 * place: a batch row exists before any card references it, and a card exists
 * before its scheduling state.
 */

import { planImportFromCsv } from '@/lib/import/apply'
import type { RowRejection } from '@/lib/import/parse'
import { newCardState, type StoredFsrsCard } from '@/lib/scheduler/scheduler'

/** The shape contracts/server-actions.md fixes for `importCsv`. */
export type ImportReport = {
  batchId: string
  filename: string
  added: number
  skipped: number
  rejected: RowRejection[]
  /**
   * How many added cards had their id derived from their content because the
   * file carried no `id` column. Zero for a file that brought its own ids.
   */
  derivedIds: number
  /** A subject invented by this import has no exam date yet (FR-021). */
  newSubjectsNeedingExamDate: { subjectId: string; subject: string }[]
}

export type NewCardRow = {
  externalId: number
  subjectId: string
  chapterId: string
  question: string
  answer: string
  importBatchId: string
  /** A fresh FSRS card, due immediately: there is no new-card cap (FR-019). */
  fsrsCard: StoredFsrsCard
  /** `card_states.due`, taken from the FSRS card so the two cannot disagree. */
  due: string
}

export type SubjectRef = {
  id: string
  /** True when this import created the subject rather than finding it. */
  created: boolean
  hasExamDate: boolean
}

export type ImportStore = {
  existingExternalIds(): Promise<ReadonlySet<number>>
  ensureSubject(name: string): Promise<SubjectRef>
  ensureChapter(subjectId: string, name: string): Promise<{ id: string }>
  createBatch(input: {
    filename: string
    added: number
    skipped: number
    rejected: readonly RowRejection[]
  }): Promise<{ id: string }>
  insertCards(rows: readonly NewCardRow[]): Promise<void>
}

export type RunImportResult = { ok: true; report: ImportReport } | { ok: false; reason: string }

/**
 * `due` comes off the FSRS card rather than being computed again here. The card
 * is a Date before it goes through JSON and a string after, so both are read.
 */
function dueFrom(card: StoredFsrsCard, fallback: Date): string {
  const value = card.dueAt
  if (value instanceof Date) return value.toISOString()
  if (typeof value === 'string') return value
  return fallback.toISOString()
}

export async function runImport({
  store,
  csv,
  filename,
  now = new Date(),
}: {
  store: ImportStore
  csv: string
  filename: string
  now?: Date
}): Promise<RunImportResult> {
  const existing = await store.existingExternalIds()
  const planned = planImportFromCsv(csv, existing)
  if (!planned.ok) {
    return { ok: false, reason: planned.reason }
  }

  const { plan } = planned

  // Only cards actually being added can invent a subject or chapter. A skipped
  // card's subject already exists by definition, so touching it here would
  // report a new subject that is not new.
  const subjects = new Map<string, SubjectRef>()
  for (const card of plan.added) {
    if (!subjects.has(card.subject)) {
      subjects.set(card.subject, await store.ensureSubject(card.subject))
    }
  }

  const chapters = new Map<string, string>()
  for (const card of plan.added) {
    const subject = subjects.get(card.subject)
    if (!subject) continue
    // \u0000 cannot appear in a CSV field, so it cannot collide with a name
    // that happens to contain the separator.
    const key = `${subject.id}\u0000${card.chapter}`
    if (!chapters.has(key)) {
      const chapter = await store.ensureChapter(subject.id, card.chapter)
      chapters.set(key, chapter.id)
    }
  }

  // The batch is written even when nothing was added: re-importing a file is a
  // real event, and the history should say it happened and changed nothing.
  const batch = await store.createBatch({
    filename,
    added: plan.added.length,
    skipped: plan.skipped.length,
    rejected: plan.rejected,
  })

  const rows: NewCardRow[] = []
  for (const card of plan.added) {
    const subject = subjects.get(card.subject)
    if (!subject) continue
    const chapterId = chapters.get(`${subject.id}\u0000${card.chapter}`)
    if (!chapterId) continue

    const fsrsCard = await newCardState(now)
    rows.push({
      externalId: card.externalId,
      subjectId: subject.id,
      chapterId,
      question: card.question,
      answer: card.answer,
      importBatchId: batch.id,
      fsrsCard,
      due: dueFrom(fsrsCard, now),
    })
  }

  if (rows.length > 0) {
    await store.insertCards(rows)
  }

  const newSubjectsNeedingExamDate = [...subjects.entries()]
    .filter(([, ref]) => ref.created && !ref.hasExamDate)
    .map(([subject, ref]) => ({ subjectId: ref.id, subject }))

  return {
    ok: true,
    report: {
      batchId: batch.id,
      filename,
      added: rows.length,
      skipped: plan.skipped.length,
      rejected: plan.rejected,
      derivedIds: plan.derivedIds,
      newSubjectsNeedingExamDate,
    },
  }
}
