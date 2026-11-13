/**
 * Parsing the weekly CSV.
 *
 * The format is fixed and the application does not negotiate with it
 * (contracts/csv-import.md). A malformed header rejects the whole file; a bad
 * row is rejected on its own and reported, so one typo cannot cost the learner
 * a week's cards.
 */

import Papa from 'papaparse'
import { z } from 'zod'

export const CSV_HEADER = ['id', 'subject', 'chapter', 'question', 'answer'] as const

export type ParsedCard = {
  /** The CSV's own `id`: the card's permanent identity (FR-002). */
  externalId: number
  subject: string
  chapter: string
  question: string
  answer: string
}

export type RowRejection = {
  /** The raw id, or null when the id itself was unusable. */
  id: string | null
  /** Line in the file, counting the header as line 1. */
  line: number
  reason: string
}

export type ParseResult =
  { ok: true; cards: ParsedCard[]; rejected: RowRejection[] } | { ok: false; reason: string }

const trimmed = z.string().transform((value) => value.trim())
const nonBlank = trimmed.refine((value) => value.length > 0, 'must not be blank')

const rowSchema = z.object({
  id: trimmed.refine((value) => /^\d+$/.test(value), 'id must be a whole number'),
  subject: nonBlank,
  chapter: nonBlank,
  question: nonBlank,
  answer: nonBlank,
})

function headerMatches(fields: string[] | undefined): boolean {
  if (!fields || fields.length < CSV_HEADER.length) return false
  // Extra trailing columns are ignored, so an upstream addition does not
  // break a Wednesday import.
  return CSV_HEADER.every((name, index) => fields[index] === name)
}

function describe(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const field = issue.path.join('.')
      return field ? `${field}: ${issue.message}` : issue.message
    })
    .join('; ')
}

export function parseCardCsv(text: string): ParseResult {
  if (text.trim().length === 0) {
    return { ok: false, reason: 'The file is empty.' }
  }

  const parsed = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: 'greedy',
  })

  if (!headerMatches(parsed.meta.fields)) {
    return {
      ok: false,
      reason: `The header must be exactly "${CSV_HEADER.join(',')}". Found "${(parsed.meta.fields ?? []).join(',')}".`,
    }
  }

  if (parsed.data.length === 0) {
    return { ok: false, reason: 'The file has a valid header but no card rows.' }
  }

  const cards: ParsedCard[] = []
  const rejected: RowRejection[] = []
  const seen = new Set<number>()

  parsed.data.forEach((row, index) => {
    const line = index + 2
    const rawId = (row.id ?? '').trim()
    const id = rawId.length > 0 ? rawId : null

    const result = rowSchema.safeParse(row)
    if (!result.success) {
      rejected.push({ id, line, reason: describe(result.error) })
      return
    }

    const externalId = Number(result.data.id)
    if (seen.has(externalId)) {
      rejected.push({ id, line, reason: `duplicate id ${externalId} within this file` })
      return
    }

    seen.add(externalId)
    cards.push({
      externalId,
      subject: result.data.subject,
      chapter: result.data.chapter,
      question: result.data.question,
      answer: result.data.answer,
    })
  })

  return { ok: true, cards, rejected }
}
