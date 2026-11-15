/**
 * Queue assembly: which card the learner sees next.
 *
 * The due ordering is the application's one real editorial decision about
 * priority, and it follows the constitution's first principle — the nearest
 * exam wins (FR-016, FR-017).
 *
 * A drill queue is a different question with a different answer, and it lives
 * here beside the due queue so neither can quietly borrow the other's rules.
 */

import { endOfLocalDay, localDay } from '@/lib/day'

const FSRS_STATE_NEW = 0
const GRADE_AGAIN = 1

export type QueueSubject = {
  subjectId: string
  examDate: string | null
}

export type QueueCard = {
  cardId: string
  subjectId: string
  /** Null for a card that has never been scheduled. */
  dueAt: string | null
  state: number
  lastGrade: number | null
  suspended: boolean
}

export type QueueOptions = {
  now: Date
  timeZone: string
}

/** Subjects with a future exam first, nearest first; then undated; then examined. */
function subjectPriority(subject: QueueSubject, today: string): number {
  if (!subject.examDate) return 1
  return subject.examDate < today ? 2 : 0
}

/** Within a subject: what the learner failed last time, then the backlog, then unseen. */
function cardPriority(card: QueueCard): number {
  if (card.lastGrade === GRADE_AGAIN) return 0
  if (card.state === FSRS_STATE_NEW) return 2
  return 1
}

export function orderDueQueue(
  cards: readonly QueueCard[],
  subjects: readonly QueueSubject[],
  { now, timeZone }: QueueOptions,
): QueueCard[] {
  const today = localDay(now, timeZone)
  const endOfToday = endOfLocalDay(now, timeZone).getTime()
  const bySubject = new Map(subjects.map((subject) => [subject.subjectId, subject]))

  const due = cards.filter((card) => {
    if (card.suspended) return false
    // A card whose subject is unknown is skipped rather than guessed at.
    if (!bySubject.has(card.subjectId)) return false
    if (card.state === FSRS_STATE_NEW || card.dueAt === null) return true
    return new Date(card.dueAt).getTime() <= endOfToday
  })

  return due.sort((left, right) => {
    const leftSubject = bySubject.get(left.subjectId)!
    const rightSubject = bySubject.get(right.subjectId)!

    const byPriority = subjectPriority(leftSubject, today) - subjectPriority(rightSubject, today)
    if (byPriority !== 0) return byPriority

    const leftExam = leftSubject.examDate ?? ''
    const rightExam = rightSubject.examDate ?? ''
    if (leftExam !== rightExam) return leftExam < rightExam ? -1 : 1

    const byCard = cardPriority(left) - cardPriority(right)
    if (byCard !== 0) return byCard

    const leftDue = left.dueAt ? new Date(left.dueAt).getTime() : Number.POSITIVE_INFINITY
    const rightDue = right.dueAt ? new Date(right.dueAt).getTime() : Number.POSITIVE_INFINITY
    if (leftDue !== rightDue) return leftDue - rightDue

    // Deterministic, so the same deck always yields the same session.
    return left.cardId < right.cardId ? -1 : left.cardId > right.cardId ? 1 : 0
  })
}

export type DrillCard = QueueCard & {
  chapterId: string
  /** For ordering only: a chapter drill should read in the chapter's order. */
  chapter: string
  /** The CSV's own id, which is the order the cards were written in. */
  externalId: number
  /** From `card_confidence`, the one definition of confident (FR-023). */
  confident: boolean
}

export type DrillScope = {
  subjectId: string
  chapterId?: string
  notConfidentOnly?: boolean
}

/**
 * Every unsuspended card in scope, due or not (FR-029).
 *
 * Deck order — chapter, then the id the CSV gave the card — rather than
 * anything cleverer. A drill is the learner reading a chapter through two days
 * before the exam, and priority ordering would scatter related cards for no
 * gain: they are going to see all of them in one sitting anyway. Suspended
 * cards stay out, exactly as they do in the due queue (FR-008).
 */
export function orderDrillQueue(
  cards: readonly DrillCard[],
  { subjectId, chapterId, notConfidentOnly = false }: DrillScope,
): DrillCard[] {
  const inScope = cards.filter((card) => {
    if (card.suspended) return false
    if (card.subjectId !== subjectId) return false
    if (chapterId && card.chapterId !== chapterId) return false
    if (notConfidentOnly && card.confident) return false
    return true
  })

  return inScope.sort((left, right) => {
    if (left.chapter !== right.chapter) return left.chapter < right.chapter ? -1 : 1
    if (left.externalId !== right.externalId) return left.externalId - right.externalId
    return left.cardId < right.cardId ? -1 : left.cardId > right.cardId ? 1 : 0
  })
}
