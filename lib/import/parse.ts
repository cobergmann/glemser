/**
 * Parsing the weekly CSV.
 *
 * The format is fixed and the application does not negotiate with it
 * (contracts/csv-import.md). A malformed header rejects the whole file; a bad
 * row is rejected on its own and reported, so one typo cannot cost the learner
 * a week's cards.
 *
 * The one thing the application will supply on the file's behalf is `id`. A
 * file that carries ids keeps the strongest form of the identity guarantee and
 * is still the preferred shape; a file that omits the column, or leaves a cell
 * blank, has its ids derived from the card's own content instead of being
 * refused. See lib/import/derive-id.ts for why that is a derivation and not a
 * counter: a counter would quietly cost the import its idempotence.
 */

import Papa from 'papaparse'
import { z } from 'zod'
import { deriveExternalId } from '@/lib/import/derive-id'

export const CSV_HEADER = ['id', 'subject', 'chapter', 'question', 'answer'] as const

/** The same file without its `id` column: ids are derived (FR-002). */
export const CSV_HEADER_WITHOUT_ID = ['subject', 'chapter', 'question', 'answer'] as const

/** Where a card's `id` came from, which decides what a re-import can promise. */
export type IdSource = 'file' | 'derived'

export type ParsedCard = {
  /** The card's permanent identity (FR-002): the CSV's own `id`, or a derived one. */
  externalId: number
  idSource: IdSource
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

/**
 * How many of these cards were given an id by the application. `idSource` on
 * the card is the only record of it; this counts rather than tracks, so there
 * is no second number to drift out of step with the first.
 */
export function countDerivedIds(cards: readonly ParsedCard[]): number {
  return cards.filter((card) => card.idSource === 'derived').length
}

const trimmed = z.string().transform((value) => value.trim())
const nonBlank = trimmed.refine((value) => value.length > 0, 'must not be blank')

/** The four fields every row must have, whatever the header says about `id`. */
const contentSchema = z.object({
  subject: nonBlank,
  chapter: nonBlank,
  question: nonBlank,
  answer: nonBlank,
})

const idSchema = trimmed.refine((value) => /^\d+$/.test(value), 'id must be a whole number')

/**
 * Both accepted headers, in the order they are tried. Extra trailing columns
 * are ignored in either case, so an upstream addition does not break a
 * Wednesday import.
 */
function headerMatches(fields: string[] | undefined, expected: readonly string[]): boolean {
  if (!fields || fields.length < expected.length) return false
  return expected.every((name, index) => fields[index] === name)
}

function headerIsAcceptable(fields: string[] | undefined): boolean {
  return headerMatches(fields, CSV_HEADER) || headerMatches(fields, CSV_HEADER_WITHOUT_ID)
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

  if (!headerIsAcceptable(parsed.meta.fields)) {
    return {
      ok: false,
      reason:
        `The header must be exactly "${CSV_HEADER.join(',')}", ` +
        `or "${CSV_HEADER_WITHOUT_ID.join(',')}" to have ids assigned for you. ` +
        `Found "${(parsed.meta.fields ?? []).join(',')}".`,
    }
  }

  if (parsed.data.length === 0) {
    return { ok: false, reason: 'The file has a valid header but no card rows.' }
  }

  const cards: ParsedCard[] = []
  const rejected: RowRejection[] = []
  /** id -> the line that claimed it first, so a clash can name its twin. */
  const seen = new Map<number, number>()

  parsed.data.forEach((row, index) => {
    const line = index + 2
    const rawId = (row.id ?? '').trim()
    const id = rawId.length > 0 ? rawId : null

    const content = contentSchema.safeParse(row)
    if (!content.success) {
      rejected.push({ id, line, reason: describe(content.error) })
      return
    }

    // A blank cell under an `id` column is treated the same as no column at
    // all. The alternative — rejecting it while accepting a file with no
    // column — would be a distinction the learner cannot act on.
    let externalId: number
    let idSource: IdSource
    if (id === null) {
      externalId = deriveExternalId(content.data)
      idSource = 'derived'
    } else {
      const parsedId = idSchema.safeParse(id)
      if (!parsedId.success) {
        rejected.push({ id, line, reason: describe(parsedId.error) })
        return
      }
      externalId = Number(parsedId.data)
      idSource = 'file'
    }

    const firstLine = seen.get(externalId)
    if (firstLine !== undefined) {
      // Two rows with a derived id can only clash by being the same card, so
      // the reason says so rather than quoting a number nobody wrote.
      rejected.push({
        id,
        line,
        reason:
          idSource === 'derived'
            ? `duplicate card: same subject, chapter, question and answer as line ${firstLine}`
            : `duplicate id ${externalId} within this file (first seen on line ${firstLine})`,
      })
      return
    }

    seen.set(externalId, line)
    cards.push({
      externalId,
      idSource,
      subject: content.data.subject,
      chapter: content.data.chapter,
      question: content.data.question,
      answer: content.data.answer,
    })
  })

  return { ok: true, cards, rejected }
}
