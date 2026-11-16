/**
 * Turning rows into the readiness figures.
 *
 * Pure, so the arithmetic the learner trusts is checked in a unit test against
 * worked examples rather than eyeballed in a browser. What it must never do is
 * re-decide what "confident" or "covered" mean: those are defined once, in SQL,
 * by the `card_confidence` and `card_coverage` views, and arrive here already
 * decided. A second definition in TypeScript would drift from the first and
 * both would look right.
 *
 * Two rules from the spec that are easy to get backwards:
 *
 *   - A suspended card still counts as not confident (FR-008). It stays in the
 *     total; it is never counted as confident even if its interval says so.
 *   - A suspended card is *not* in the pace denominator. `pace.ts` defines
 *     `uncovered` as unsuspended cards with no successful review, and a card
 *     the learner has set aside is not work the exam demands.
 */

import { calendarDaysBetween, localDay } from '@/lib/day'
import { subjectPace, type SubjectPaceInput } from '@/lib/scheduler/pace'

export type CardRow = {
  cardId: string
  subjectId: string
  subject: string
  chapterId: string
  chapter: string
  examDate: string | null
  suspended: boolean
}

export type SubjectReadiness = {
  subjectId: string
  subject: string
  examDate: string | null
  /** Whole days until the exam. Negative once it has passed; null with no date. */
  daysLeft: number | null
  total: number
  confident: number
  covered: number
  /**
   * Unsuspended cards with no successful scheduled review yet — the work the
   * exam still demands. Exposed because the daily target is built from it
   * (FR-042) and there must not be a second count of it elsewhere.
   */
  uncovered: number
  /** Chapters in the subject, and how many are mastered (FR-044). */
  chapters: number
  chaptersMastered: number
  requiredPace: number | null
  shortfall: boolean
  /**
   * Derived here rather than in the browser: "has the exam passed" depends on
   * today in the learner's timezone, and the device's own clock is exactly
   * what FR-039 says must not define the day boundary.
   */
  examined: boolean
}

export type ChapterReadiness = {
  chapterId: string
  chapter: string
  total: number
  confident: number
  covered: number
  /** Every unsuspended card in the chapter is confident (FR-044). */
  mastered: boolean
}

export type ComputeOptions = {
  now: Date
  timeZone: string
  confident: ReadonlySet<string>
  covered: ReadonlySet<string>
}

type Tally = { total: number; confident: number; covered: number; uncovered: number; live: number }

function emptyTally(): Tally {
  return { total: 0, confident: 0, covered: 0, uncovered: 0, live: 0 }
}

/**
 * Mastered: every unsuspended card in the chapter is confident (FR-044).
 *
 * One definition, used by both groupings below. A chapter of nothing but
 * suspended cards is not mastered — mastery is a claim about work done, and
 * no work was done.
 */
function isMastered(tally: Tally): boolean {
  return tally.live > 0 && tally.confident === tally.live
}

function count(tally: Tally, row: CardRow, options: ComputeOptions): void {
  tally.total += 1
  if (row.suspended) return

  tally.live += 1
  if (options.confident.has(row.cardId)) tally.confident += 1

  if (options.covered.has(row.cardId)) {
    tally.covered += 1
  } else {
    tally.uncovered += 1
  }
}

export function subjectReadiness(
  rows: readonly CardRow[],
  options: ComputeOptions,
): SubjectReadiness[] {
  const today = localDay(options.now, options.timeZone)
  const bySubject = new Map<string, { row: CardRow; tally: Tally; chapters: Map<string, Tally> }>()

  for (const row of rows) {
    let entry = bySubject.get(row.subjectId)
    if (!entry) {
      entry = { row, tally: emptyTally(), chapters: new Map() }
      bySubject.set(row.subjectId, entry)
    }
    count(entry.tally, row, options)

    // The subject view says how many chapters are finished; the chapter view
    // says which. Both come from this one tally so they cannot disagree.
    let chapter = entry.chapters.get(row.chapterId)
    if (!chapter) {
      chapter = emptyTally()
      entry.chapters.set(row.chapterId, chapter)
    }
    count(chapter, row, options)
  }

  const readiness = [...bySubject.values()].map(({ row, tally, chapters }) => {
    const examined = row.examDate !== null && calendarDaysBetween(today, row.examDate) < 0

    // An exam that has passed imposes no pace: there is nothing left to be
    // ready for, and FSRS runs unclamped again (FR-020).
    const paceInput: SubjectPaceInput = {
      subjectId: row.subjectId,
      examDate: examined ? null : row.examDate,
      uncovered: tally.uncovered,
    }
    const pace = subjectPace(paceInput, { now: options.now, timeZone: options.timeZone })

    return {
      subjectId: row.subjectId,
      subject: row.subject,
      examDate: row.examDate,
      daysLeft: row.examDate === null ? null : calendarDaysBetween(today, row.examDate),
      total: tally.total,
      confident: tally.confident,
      covered: tally.covered,
      uncovered: tally.uncovered,
      chapters: chapters.size,
      chaptersMastered: [...chapters.values()].filter(isMastered).length,
      requiredPace: pace.requiredPace,
      shortfall: pace.shortfall,
      examined,
    }
  })

  // The same order the queue uses: nearest exam first, then undated, then
  // examined. A readiness view that disagreed with the session about what
  // matters most would be telling two stories.
  return readiness.sort((left, right) => {
    const rank = (subject: SubjectReadiness) =>
      subject.examined ? 2 : subject.examDate === null ? 1 : 0
    const byRank = rank(left) - rank(right)
    if (byRank !== 0) return byRank

    const leftExam = left.examDate ?? ''
    const rightExam = right.examDate ?? ''
    if (leftExam !== rightExam) return leftExam < rightExam ? -1 : 1
    return left.subject.localeCompare(right.subject)
  })
}

export function chapterReadiness(
  rows: readonly CardRow[],
  options: ComputeOptions,
): ChapterReadiness[] {
  const byChapter = new Map<string, { row: CardRow; tally: Tally }>()

  for (const row of rows) {
    let entry = byChapter.get(row.chapterId)
    if (!entry) {
      entry = { row, tally: emptyTally() }
      byChapter.set(row.chapterId, entry)
    }
    count(entry.tally, row, options)
  }

  return [...byChapter.values()]
    .map(({ row, tally }) => ({
      chapterId: row.chapterId,
      chapter: row.chapter,
      total: tally.total,
      confident: tally.confident,
      covered: tally.covered,
      mastered: isMastered(tally),
    }))
    .sort((left, right) => left.chapter.localeCompare(right.chapter))
}
