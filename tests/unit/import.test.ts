import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import Papa from 'papaparse'
import { describe, expect, it } from 'vitest'
import { parseCardCsv } from '@/lib/import/parse'
import { isDerivedExternalId } from '@/lib/import/derive-id'
import { planImport, planImportFromCsv } from '@/lib/import/apply'

const HEADER = 'id,subject,chapter,question,answer'
const HEADER_WITHOUT_ID = 'subject,chapter,question,answer'

function csv(...rows: string[]) {
  return [HEADER, ...rows].join('\n')
}

function withoutId(...rows: string[]) {
  return [HEADER_WITHOUT_ID, ...rows].join('\n')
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
        idSource: 'file',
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

  it('reports the line number when there is no id to quote', () => {
    const result = parsedOk(withoutId('S,C,Q,A', 'S,C,,A'))
    expect(result.rejected).toHaveLength(1)
    expect(result.rejected[0].id).toBeNull()
    expect(result.rejected[0].line).toBe(3)
  })
})

describe('a file with no id column', () => {
  it('is accepted and given ids rather than rejected', () => {
    const result = parsedOk(withoutId('S,C,Q1,A1', 'S,C,Q2,A2'))
    expect(result.cards).toHaveLength(2)
    expect(result.rejected).toEqual([])
    expect(result.cards.map((c) => c.idSource)).toEqual(['derived', 'derived'])
  })

  it('derives ids that are whole, positive and safe integers', () => {
    const result = parsedOk(withoutId('S,C,Q,A'))
    const [id] = result.cards.map((c) => c.externalId)
    expect(Number.isSafeInteger(id)).toBe(true)
    expect(id).toBeGreaterThan(0)
    expect(isDerivedExternalId(id)).toBe(true)
  })

  it('cannot collide with an id a file wrote by hand', () => {
    // Derived ids live in a reserved high range, so a deck whose ids were
    // hand-numbered 1..n is never shadowed by one.
    const result = parsedOk(withoutId('S,C,Q,A'))
    expect(result.cards[0].externalId).toBeGreaterThan(144)
    expect(isDerivedExternalId(1)).toBe(false)
  })

  it('gives the same card the same id every time', () => {
    const first = parsedOk(withoutId('S,C,Q,A')).cards[0].externalId
    const second = parsedOk(withoutId('S,C,Q,A')).cards[0].externalId
    expect(second).toBe(first)
  })

  it('gives different cards different ids', () => {
    const result = parsedOk(withoutId('S,C,Q1,A', 'S,C,Q2,A', 'S,C2,Q1,A'))
    expect(new Set(result.cards.map((c) => c.externalId)).size).toBe(3)
  })

  it('does not let whitespace change a card\u2019s identity', () => {
    const tidy = parsedOk(withoutId('S,C,Q,A')).cards[0].externalId
    const padded = parsedOk(withoutId('  S  ,  C  ,  Q  ,  A  ')).cards[0].externalId
    expect(padded).toBe(tidy)
  })

  it('still rejects a blank question, chapter or subject', () => {
    const result = parsedOk(withoutId('S,C,,A', 'S,,Q,A', ',C,Q,A', 'S,C,Q,A'))
    expect(result.cards).toHaveLength(1)
    expect(result.rejected).toHaveLength(3)
  })

  it('rejects the second copy of a row duplicated inside the file', () => {
    const result = parsedOk(withoutId('S,C,Q,A', 'S,C,Q,A'))
    expect(result.cards).toHaveLength(1)
    expect(result.rejected).toHaveLength(1)
    expect(result.rejected[0].reason).toMatch(/duplicate/i)
    expect(result.rejected[0].reason).toMatch(/line 2/)
  })

  it('ignores unknown extra columns, as the five-column form does', () => {
    const result = parseCardCsv('subject,chapter,question,answer,difficulty\nS,C,Q,A,hard')
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.cards).toHaveLength(1)
  })

  it('still rejects the four columns in the wrong order', () => {
    expect(parseCardCsv('chapter,subject,question,answer\nC,S,Q,A').ok).toBe(false)
  })

  it('is a no-op when the same id-less file is imported twice', () => {
    // The guarantee the derivation exists for: FR-003 and SC-006 hold for a
    // file that never said which card was which.
    const text = withoutId('S,C,Q1,A1', 'S,C,Q2,A2', 'S,C,Q3,A3')
    const first = planImportFromCsv(text, new Set())
    if (!first.ok) throw new Error(first.reason)
    expect(first.plan.added).toHaveLength(3)
    expect(first.plan.derivedIds).toBe(3)

    const held = new Set(first.plan.added.map((c) => c.externalId))
    const second = planImportFromCsv(text, held)
    if (!second.ok) throw new Error(second.reason)
    expect(second.plan.added).toEqual([])
    expect(second.plan.skipped).toHaveLength(3)
    expect(second.plan.rejected).toEqual([])
    expect(second.plan.derivedIds).toBe(0)
  })

  it('reports nothing derived for a file that brought its own ids', () => {
    const plan = planImport(parsedOk(csv('1,S,C,Q,A')), new Set())
    expect(plan.derivedIds).toBe(0)
  })
})

describe('a blank id cell', () => {
  it('is derived rather than rejected, column or no column', () => {
    const result = parsedOk(csv('1,S,C,Q1,A1', ',S,C,Q2,A2'))
    expect(result.cards).toHaveLength(2)
    expect(result.rejected).toEqual([])
    expect(result.cards.map((c) => c.idSource)).toEqual(['file', 'derived'])
  })

  it('leaves a non-integer id rejected, because it was meant to be an id', () => {
    const result = parsedOk(csv('abc,S,C,Q,A', '2,S,C,Q,A'))
    expect(result.cards.map((c) => c.externalId)).toEqual([2])
    expect(result.rejected[0].id).toBe('abc')
    expect(result.rejected[0].reason).toMatch(/id/i)
  })

  it('derives the same id a file with no column at all would give', () => {
    const withColumn = parsedOk(csv(',S,C,Q,A')).cards[0].externalId
    const withoutColumn = parsedOk(withoutId('S,C,Q,A')).cards[0].externalId
    expect(withColumn).toBe(withoutColumn)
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
  const realDeckPath = () =>
    fileURLToPath(new URL('../../flashcards_2026-11-10.csv', import.meta.url))

  it('parses flashcards_2026-11-10.csv cleanly', () => {
    const result = parseCardCsv(readFileSync(realDeckPath(), 'utf8'))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rejected).toEqual([])
    expect(result.cards).toHaveLength(144)
    expect(result.cards.map((c) => c.externalId)).toEqual(
      Array.from({ length: 144 }, (_, i) => i + 1),
    )
    expect(new Set(result.cards.map((c) => c.subject)).size).toBe(4)
  })

  it('parses the same deck with its id column stripped off', () => {
    // The shape a learner actually exports from elsewhere: the real deck,
    // real quoting, real Markdown, and not one id in the file.
    const text = readFileSync(realDeckPath(), 'utf8')
    const idless = Papa.unparse(
      Papa.parse<Record<string, string>>(text, { header: true, skipEmptyLines: 'greedy' }).data.map(
        ({ subject, chapter, question, answer }) => ({ subject, chapter, question, answer }),
      ),
    )

    const result = parseCardCsv(idless)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.rejected).toEqual([])
    expect(result.cards).toHaveLength(144)
    expect(result.cards.every((c) => c.idSource === 'derived')).toBe(true)
    // 144 cards, 144 distinct ids: no derivation collided on real data.
    expect(new Set(result.cards.map((c) => c.externalId)).size).toBe(144)
    expect(new Set(result.cards.map((c) => c.subject)).size).toBe(4)
  })
})
