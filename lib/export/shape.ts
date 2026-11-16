/**
 * Shaping the export (FR-038, T060).
 *
 * Review history is the learner's asset, so the file has to be readable by
 * something other than this application — and the cards in it have to be
 * re-importable. Both are the constitution's sixth principle, and both are
 * decided here rather than in the route, so they can be asserted against
 * worked examples instead of against a running server.
 *
 * Two shaping rules carry the weight:
 *
 *   - every card begins with the five CSV columns, under the import's own
 *     names and in its own order. `tests/unit/export.test.ts` holds that to
 *     `CSV_HEADER` itself and then feeds the result back through
 *     `parseCardCsv`, so "the CSV columns are intact" is a round-trip rather
 *     than a claim in a comment;
 *   - the counts are of what the file actually contains, computed from the
 *     arrays after shaping. A header that counted the rows the route meant to
 *     write would overstate the export the moment anything were dropped.
 */

/** Bumped when the shape changes in a way a reader could not survive. */
export const EXPORT_SCHEMA_VERSION = 1

export type SubjectInput = {
  id: string
  name: string
  examDate: string | null
}

export type ChapterInput = {
  id: string
  name: string
}

export type CardInput = {
  id: string
  externalId: number
  subjectId: string
  chapterId: string
  question: string
  answer: string
  suspended: boolean
  flagged: boolean
}

export type ScheduleInput = {
  cardId: string
  due: string
  scheduledDays: number
  reps: number
  lapses: number
  lastGrade: number | null
  lastReview: string | null
  clamped: boolean
}

export type ReviewInput = {
  cardId: string
  clientReviewId: string
  grade: number
  mode: string
  reviewedAt: string
  scheduledDays: number | null
}

export type ExportInput = {
  exportedAt: Date
  timeZone: string
  subjects: readonly SubjectInput[]
  chapters: readonly ChapterInput[]
  cards: readonly CardInput[]
  schedules: readonly ScheduleInput[]
  reviews: readonly ReviewInput[]
}

export type ExportedReview = {
  clientReviewId: string
  grade: number
  mode: string
  reviewedAt: string
  scheduledDays: number | null
}

export type ExportedSchedule = {
  due: string
  scheduledDays: number
  reps: number
  lapses: number
  lastGrade: number | null
  lastReview: string | null
  clamped: boolean
}

export type ExportedCard = {
  /** The CSV's `id`: the card's permanent identity, not the database uuid. */
  id: number
  subject: string
  chapter: string
  question: string
  answer: string
  suspended: boolean
  flagged: boolean
  /** Null for a card that has never been scheduled. */
  schedule: ExportedSchedule | null
  reviews: ExportedReview[]
}

export type ExportFile = {
  format: 'glemser-export'
  schemaVersion: number
  exportedAt: string
  timeZone: string
  counts: { subjects: number; chapters: number; cards: number; reviews: number }
  subjects: { name: string; examDate: string | null }[]
  cards: ExportedCard[]
  /**
   * Reviews whose card is not in this file. The reads behind an export are
   * several queries rather than one snapshot, so a card imported between them
   * can leave its review here. Listed rather than dropped: a silently shorter
   * history is the fifth principle inverted.
   */
  unmatchedReviews: (ExportedReview & { cardId: string })[]
}

function review(row: ReviewInput): ExportedReview {
  return {
    clientReviewId: row.clientReviewId,
    grade: row.grade,
    mode: row.mode,
    reviewedAt: row.reviewedAt,
    scheduledDays: row.scheduledDays,
  }
}

function schedule(row: ScheduleInput): ExportedSchedule {
  return {
    due: row.due,
    scheduledDays: row.scheduledDays,
    reps: row.reps,
    lapses: row.lapses,
    lastGrade: row.lastGrade,
    lastReview: row.lastReview,
    clamped: row.clamped,
  }
}

/** Oldest first, and stable when two reviews share a timestamp. */
function byReviewedAt(left: ExportedReview, right: ExportedReview): number {
  const difference = Date.parse(left.reviewedAt) - Date.parse(right.reviewedAt)
  return difference !== 0 ? difference : left.clientReviewId.localeCompare(right.clientReviewId)
}

export function buildExport(input: ExportInput): ExportFile {
  const subjectNames = new Map(input.subjects.map((subject) => [subject.id, subject.name]))
  const chapterNames = new Map(input.chapters.map((chapter) => [chapter.id, chapter.name]))
  const schedules = new Map(input.schedules.map((row) => [row.cardId, schedule(row)]))

  const reviews = new Map<string, ExportedReview[]>()
  for (const row of input.reviews) {
    const held = reviews.get(row.cardId)
    if (held) held.push(review(row))
    else reviews.set(row.cardId, [review(row)])
  }

  const cards: ExportedCard[] = [...input.cards]
    .sort((left, right) => left.externalId - right.externalId)
    .map((card) => {
      const own = (reviews.get(card.id) ?? []).sort(byReviewedAt)
      reviews.delete(card.id)

      return {
        id: card.externalId,
        // A missing name would mean a card whose subject or chapter row was
        // not read. It cannot be left blank: an import would then create a
        // subject called "" rather than failing.
        subject: subjectNames.get(card.subjectId) ?? `(unknown subject ${card.subjectId})`,
        chapter: chapterNames.get(card.chapterId) ?? `(unknown chapter ${card.chapterId})`,
        question: card.question,
        answer: card.answer,
        suspended: card.suspended,
        flagged: card.flagged,
        schedule: schedules.get(card.id) ?? null,
        reviews: own,
      }
    })

  // Whatever is left in the map belongs to no card in this file.
  const unmatchedReviews = [...reviews.entries()]
    .flatMap(([cardId, rows]) => rows.map((row) => ({ cardId, ...row })))
    .sort(byReviewedAt)

  return {
    format: 'glemser-export',
    schemaVersion: EXPORT_SCHEMA_VERSION,
    exportedAt: input.exportedAt.toISOString(),
    timeZone: input.timeZone,
    counts: {
      subjects: input.subjects.length,
      chapters: input.chapters.length,
      cards: cards.length,
      reviews:
        cards.reduce((total, card) => total + card.reviews.length, 0) + unmatchedReviews.length,
    },
    subjects: input.subjects
      .map((subject) => ({ name: subject.name, examDate: subject.examDate }))
      .sort((left, right) => left.name.localeCompare(right.name)),
    cards,
    unmatchedReviews,
  }
}
