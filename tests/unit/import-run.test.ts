import { beforeEach, describe, expect, it } from 'vitest'
import { runImport, type ImportStore, type NewCardRow } from '@/lib/import/persist'

/**
 * A fake store, so the ordering and idempotence rules are proven here rather
 * than inferred from a database run. The real store is exercised against
 * Postgres by the seed command.
 */
class FakeStore implements ImportStore {
  cards = new Map<number, NewCardRow>()
  subjects = new Map<string, { id: string; hasExamDate: boolean }>()
  chapters = new Map<string, string>()
  batches: { id: string; filename: string; added: number; skipped: number; rejected: number }[] = []
  /** Every call, in order, to assert a batch exists before cards reference it. */
  calls: string[] = []

  private next = 0
  private id(prefix: string) {
    this.next += 1
    return `${prefix}-${this.next}`
  }

  async existingExternalIds() {
    this.calls.push('existingExternalIds')
    return new Set(this.cards.keys())
  }

  async ensureSubject(name: string) {
    this.calls.push(`ensureSubject:${name}`)
    const found = this.subjects.get(name)
    if (found) return { id: found.id, created: false, hasExamDate: found.hasExamDate }
    const created = { id: this.id('subject'), hasExamDate: false }
    this.subjects.set(name, created)
    return { id: created.id, created: true, hasExamDate: false }
  }

  async ensureChapter(subjectId: string, name: string) {
    this.calls.push(`ensureChapter:${name}`)
    const key = `${subjectId}\u0000${name}`
    const found = this.chapters.get(key)
    if (found) return { id: found }
    const id = this.id('chapter')
    this.chapters.set(key, id)
    return { id }
  }

  async createBatch(input: {
    filename: string
    added: number
    skipped: number
    rejected: readonly unknown[]
  }) {
    this.calls.push('createBatch')
    const batch = {
      id: this.id('batch'),
      filename: input.filename,
      added: input.added,
      skipped: input.skipped,
      rejected: input.rejected.length,
    }
    this.batches.push(batch)
    return { id: batch.id }
  }

  async insertCards(rows: readonly NewCardRow[]) {
    this.calls.push(`insertCards:${rows.length}`)
    for (const row of rows) {
      if (this.cards.has(row.externalId)) {
        throw new Error(`unique (learner_id, external_id) violated for ${row.externalId}`)
      }
      this.cards.set(row.externalId, row)
    }
  }
}

const CSV = [
  'id,subject,chapter,question,answer',
  '1,Maths,Algebra,What is 2+2?,4',
  '2,Maths,Algebra,What is 3+3?,6',
  '3,Maths,Calculus,What is the derivative of x^2?,2x',
  '4,Physics,Optics,State the law of refraction,n1 sin t1 = n2 sin t2',
].join('\n')

/** The same four cards, in a file that leaves its ids to the application. */
const CSV_WITHOUT_IDS = [
  'subject,chapter,question,answer',
  'Maths,Algebra,What is 2+2?,4',
  'Maths,Algebra,What is 3+3?,6',
  'Maths,Calculus,What is the derivative of x^2?,2x',
  'Physics,Optics,State the law of refraction,n1 sin t1 = n2 sin t2',
].join('\n')

const NOW = new Date('2026-11-14T09:00:00Z')

describe('runImport', () => {
  let store: FakeStore

  beforeEach(() => {
    store = new FakeStore()
  })

  it('adds every card, with its subject and chapter', async () => {
    const result = await runImport({ store, csv: CSV, filename: 'week-1.csv', now: NOW })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.report.added).toBe(4)
    expect(result.report.skipped).toBe(0)
    expect(store.subjects.size).toBe(2)
    expect(store.chapters.size).toBe(3)
  })

  it('imports a file with no id column, and says how many ids it derived', async () => {
    const result = await runImport({
      store,
      csv: CSV_WITHOUT_IDS,
      filename: 'flashcards.csv',
      now: NOW,
    })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.report.added).toBe(4)
    expect(result.report.rejected).toEqual([])
    expect(result.report.derivedIds).toBe(4)
    expect(store.subjects.size).toBe(2)
    expect(store.chapters.size).toBe(3)
    // Every card still got a scheduling state, or it could never be graded.
    expect([...store.cards.values()].every((row) => row.fsrsCard && row.due)).toBe(true)
    // The derived ids are the reserved high range, not 1..4.
    expect([...store.cards.keys()].every((id) => id > 1_000_000_000_000)).toBe(true)
  })

  it('is a no-op the second time an id-less file is imported', async () => {
    await runImport({ store, csv: CSV_WITHOUT_IDS, filename: 'flashcards.csv', now: NOW })
    const again = await runImport({
      store,
      csv: CSV_WITHOUT_IDS,
      filename: 'flashcards.csv',
      now: NOW,
    })

    expect(again.ok).toBe(true)
    if (!again.ok) return
    expect(again.report.added).toBe(0)
    expect(again.report.skipped).toBe(4)
    expect(again.report.derivedIds).toBe(0)
    expect(store.cards.size).toBe(4)
  })

  it('reports nothing derived for a file that carries its own ids', async () => {
    const result = await runImport({ store, csv: CSV, filename: 'week-1.csv', now: NOW })
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.report.derivedIds).toBe(0)
  })

  it('creates the batch before any card references it', async () => {
    await runImport({ store, csv: CSV, filename: 'week-1.csv', now: NOW })

    const batchAt = store.calls.indexOf('createBatch')
    const insertAt = store.calls.findIndex((call) => call.startsWith('insertCards'))
    expect(batchAt).toBeGreaterThan(-1)
    expect(insertAt).toBeGreaterThan(batchAt)
  })

  it('gives every new card a state due immediately, so nothing is withheld', async () => {
    await runImport({ store, csv: CSV, filename: 'week-1.csv', now: NOW })

    for (const row of store.cards.values()) {
      expect(row.due).toBe(NOW.toISOString())
      expect(row.fsrsCard.state).toBe(0)
      expect(row.fsrsCard.reps).toBe(0)
    }
  })

  it('adds nothing on a second run of the same file', async () => {
    await runImport({ store, csv: CSV, filename: 'week-1.csv', now: NOW })
    const again = await runImport({ store, csv: CSV, filename: 'week-1.csv', now: NOW })

    expect(again.ok).toBe(true)
    if (!again.ok) return
    expect(again.report.added).toBe(0)
    expect(again.report.skipped).toBe(4)
    expect(store.cards.size).toBe(4)
  })

  it('records the re-import as a batch that changed nothing', async () => {
    await runImport({ store, csv: CSV, filename: 'week-1.csv', now: NOW })
    await runImport({ store, csv: CSV, filename: 'week-1.csv', now: NOW })

    expect(store.batches).toHaveLength(2)
    expect(store.batches[1]).toMatchObject({ added: 0, skipped: 4 })
  })

  it('does not report an existing subject as needing an exam date', async () => {
    const first = await runImport({ store, csv: CSV, filename: 'week-1.csv', now: NOW })
    expect(first.ok && first.report.newSubjectsNeedingExamDate).toHaveLength(2)

    const second = await runImport({
      store,
      csv: ['id,subject,chapter,question,answer', '5,Maths,Algebra,What is 4+4?,8'].join('\n'),
      filename: 'week-2.csv',
      now: NOW,
    })
    expect(second.ok).toBe(true)
    if (!second.ok) return
    expect(second.report.newSubjectsNeedingExamDate).toEqual([])
  })

  it('reports a rejected row without losing the rest of the file', async () => {
    const csv = [
      'id,subject,chapter,question,answer',
      '1,Maths,Algebra,What is 2+2?,4',
      'not-a-number,Maths,Algebra,broken,row',
      '2,Maths,Algebra,What is 3+3?,6',
    ].join('\n')

    const result = await runImport({ store, csv, filename: 'week-1.csv', now: NOW })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.report.added).toBe(2)
    expect(result.report.rejected).toHaveLength(1)
    expect(result.report.rejected[0]).toMatchObject({ id: 'not-a-number', line: 3 })
    expect(store.batches[0].rejected).toBe(1)
  })

  it('rejects a malformed header whole, writing nothing at all', async () => {
    const result = await runImport({
      store,
      csv: 'question,answer\nWhat is 2+2?,4',
      filename: 'wrong.csv',
      now: NOW,
    })

    expect(result.ok).toBe(false)
    expect(store.batches).toHaveLength(0)
    expect(store.cards.size).toBe(0)
    expect(store.subjects.size).toBe(0)
  })
})
