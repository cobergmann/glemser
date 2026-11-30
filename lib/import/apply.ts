/**
 * Deciding what an import does, without doing it.
 *
 * This stays a pure function over the parsed rows and the ids already held, so
 * idempotence is provable in a unit test rather than inferred from a database
 * constraint. The constraint still exists — `unique (learner_id, external_id)`
 * — as the guarantee of last resort; this is the guarantee the learner sees.
 */

import {
  countDerivedIds,
  parseCardCsv,
  type ParsedCard,
  type RowRejection,
} from '@/lib/import/parse'

export type ImportPlan = {
  added: ParsedCard[]
  /** External ids already held, which are left completely untouched (FR-003). */
  skipped: number[]
  rejected: RowRejection[]
  /**
   * How many of `added` were given an id by the application because the file
   * did not supply one. Reported so the learner is never silently relying on a
   * weaker identity than they think (FR-006).
   */
  derivedIds: number
}

export type ParsedRows = {
  cards: readonly ParsedCard[]
  rejected: readonly RowRejection[]
}

export function planImport(parsed: ParsedRows, existing: ReadonlySet<number>): ImportPlan {
  const added: ParsedCard[] = []
  const skipped: number[] = []

  for (const card of parsed.cards) {
    if (existing.has(card.externalId)) {
      skipped.push(card.externalId)
    } else {
      added.push(card)
    }
  }

  return {
    added,
    skipped,
    rejected: [...parsed.rejected],
    derivedIds: countDerivedIds(added),
  }
}

export type PlanFromCsv = { ok: true; plan: ImportPlan } | { ok: false; reason: string }

export function planImportFromCsv(text: string, existing: ReadonlySet<number>): PlanFromCsv {
  const parsed = parseCardCsv(text)
  if (!parsed.ok) return { ok: false, reason: parsed.reason }
  return { ok: true, plan: planImport(parsed, existing) }
}
