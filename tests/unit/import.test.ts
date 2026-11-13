import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { parseCardCsv } from '@/lib/import/parse'
import { planImport, planImportFromCsv } from '@/lib/import/apply'

const HEADER = 'id,subject,chapter,question,answer'

function csv(...rows: string[]) {
  return [HEADER, ...rows].join('\n')
}

function parsedOk(text: string) {
  const result = parseCardCsv(text)
  if (!result.ok) throw new Error(`expected a parseable file, got: ${result.reason}`)
  return result
}

describe('whole-file rejection', () => {
  it('rejects a file whose header does not match', () => {
    const result = parseCardCsv('question,answer\nwhat,this')
    expect(result.ok).toBe(false)
  })

  it('rejects a header with the right columns in the wrong order', () => {
    const result = parseCardCsv('subject,id,chapter,question,answer\na,1,b,c,d')
    expect(result.ok).toBe(false)
  })

  it('rejects an empty file', () => {
    expect(parseCardCsv('').ok).toBe(false)
  })

  it('rejects a file that is only a header', () => {
    expect(parseCardCsv(HEADER).ok).toBe(false)
  })

  it('names the reason, so the learner is told what went wrong', () => {
    const result = parseCardCsv('nope')
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.reason.length).toBeGreaterThan(0)
  })
})

describe('row parsing', () => {
  it('reads a well-formed row', () => {
    const result = parsedOk(csv('1,COMP0066 Programming,Collections,What is a tuple?,Immutable.'))
    expect(result.cards).toEqual([
      {
        externalId: 1,
        subject: 'COMP0066 Programming',
        chapter: 'Collections',
        question: 'What is a tuple?',
        answer: 'Immutable.',
      },
    ])
    expect(result.rejected).toEqual([])
  })

  it('keeps commas inside quoted fields intact', () => {
    const result = parsedOk(
      csv(
        '7,COMP0068 CA&OS,Number representation,"When does it overflow?","Only when both operands share a sign, and the result does not."',
      ),
    )
    expect(result.cards[0].answer).toBe(
      'Only when both operands share a sign, and the result does not.',
    )
  })

  it('ignores unknown extra columns rather than rejecting the file', () => {
    const result = parseCardCsv('id,subject,chapter,question,answer,difficulty\n1,S,C,Q,A,hard')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.cards).toHaveLength(1)
  })

  it('trims surrounding whitespace', () => {
    const result = parsedOk(csv('1,  S  ,  C  ,  Q  ,  A  '))
    expect(result.cards[0].subject).toBe('S')
    expect(result.cards[0].question).toBe('Q')
  })
})

describe('row rejection', () => {
  it('rejects a blank question or answer but keeps the rest of the file', () => {
    const result = parsedOk(csv('1,S,C,,An answer', '2,S,C,A question,', '3,S,C,Q,A'))
    expect(result.cards.map((c) => c.externalId)).toEqual([3])
    expect(result.rejected).toHaveLength(2)
    expect(result.rejected.map((r) => r.id)).toEqual(['1', '2'])
  })

  it('rejects a non-integer id', () => {
    const result = parsedOk(csv('abc,S,C,Q,A', '2,S,C,Q,A'))
    expect(result.cards.map((c) => c.externalId)).toEqual([2])
    expect(result.rejected[0].reason).toMatch(/id/i)
  })

  it('rejects a blank subject or chapter', () => {
    const result = parsedOk(csv('1,,C,Q,A', '2,S,,Q,A', '3,S,C,Q,A'))
    expect(result.cards.map((c) => c.externalId)).toEqual([3])
    expect(result.rejected).toHaveLength(2)
  })

  it('rejects the second appearance of an id duplicated inside one file', () => {
    const result = parsedOk(csv('1,S,C,First,A', '1,S,C,Second,A'))
    expect(result.cards).toHaveLength(1)
    expect(result.cards[0].question).toBe('First')
    expect(result.rejected).toHaveLength(1)
    expect(result.rejected[0].reason).toMatch(/duplicate/i)
  })

  it('reports the line number, so an unusable id can still be located', () => {
    const result = parsedOk(csv('1,S,C,Q,A', ',S,C,Q,A'))
    expect(result.rejected[0].line).toBe(3)
  })
})

describe('planImport', () => {
  it('adds cards whose ids are new', () => {
    const plan = planImport(parsedOk(csv('1,S,C,Q,A', '2,S,C,Q,A')), new Set())
    expect(plan.added.map((c) => c.externalId)).toEqual([1, 2])
    expect(plan.skipped).toEqual([])
  })

  it('skips cards already held, touching nothing', () => {
    const plan = planImport(parsedOk(csv('1,S,C,Q,A', '2,S,C,Q,A')), new Set([1]))
    expect(plan.added.map((c) => c.externalId)).toEqual([2])
    expect(plan.skipped).toEqual([1])
  })

  it('is a no-op when the same file is imported twice', () => {
    const text = csv('1,S,C,Q,A', '2,S,C,Q,A', '3,S,C,Q,A')
    const first = planImportFromCsv(text, new Set())
    if (!first.ok) throw new Error(first.reason)
    const held = new Set(first.plan.added.map((c) => c.externalId))

    const second = planImportFromCsv(text, held)
    if (!second.ok) throw new Error(second.reason)
    expect(second.plan.added).toEqual([])
    expect(second.plan.skipped).toEqual([1, 2, 3])
    expect(second.plan.rejected).toEqual([])
  })

  it('carries the row rejections through to the report', () => {
    const plan = planImport(parsedOk(csv('1,S,C,,A', '2,S,C,Q,A')), new Set())
    expect(plan.added).toHaveLength(1)
    expect(plan.rejected).toHaveLength(1)
  })
})

describe('the real deck', () => {
  it('parses flashcards_2026-11-10.csv cleanly', () => {
    const path = fileURLToPath(new URL('../../flashcards_2026-11-10.csv', import.meta.url))
    const result = parseCardCsv(readFileSync(path, 'utf8'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rejected).toEqual([])
    expect(result.cards).toHaveLength(144)
    expect(result.cards.map((c) => c.externalId)).toEqual(
      Array.from({ length: 144 }, (_, i) => i + 1),
    )
    expect(new Set(result.cards.map((c) => c.subject)).size).toBe(4)
  })
})
