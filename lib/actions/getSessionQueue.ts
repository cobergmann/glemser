'use server'

/**
 * The whole stack in one request, so advancing between cards never waits on
 * the network (contracts/server-actions.md). A session is tens of cards of
 * text; the round trip costs more than the payload.
 *
 * What the stack holds and how it is ordered is `lib/scheduler/queue.ts`, not
 * SQL: it is the application's one real editorial decision, and it is
 * unit-tested there against the scenarios in the spec rather than being
 * re-expressed in an ORDER BY nobody can test. This file fetches, maps, and
 * nothing else.
 *
 * Since spec 028 there is one queue rather than two. The scheduled due queue
 * lost its last caller when the entry screen began reporting the stack each
 * subject will actually serve (FR-148), and an unreachable second opinion
 * about ordering is exactly what this codebase deletes rather than keeps.
 */

import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { selectAllRows } from '@/lib/supabase/page'
import { embeddedOne } from '@/lib/supabase/embed'
import { subjectStack, type SubjectCard } from '@/lib/scheduler/queue'

export type QueuedCard = {
  cardId: string
  subjectId: string
  subject: string
  chapter: string
  question: string
  answer: string
  flagged: boolean
  dueAt: string | null
}

export type SubjectQueue = {
  cards: QueuedCard[]
  /** Cards of the subject resting at criterion, for FR-148's stated figure. */
  setAside: number
  /** When the first of them is due back, or null when none is resting. */
  returns: string | null
}

/**
 * The signed-in learner's own row for a card, or nothing. Suspension and
 * flagging live here rather than on the card since spec 022: the deck is
 * shared, so a card the learner has set aside must not be set aside for
 * everyone (FR-086, FR-089).
 */
type StateRow = {
  due: string
  last_grade: number | null
  fsrs_card: { state?: number }
  suspended: boolean
  flagged: boolean
}

type CardRow = {
  id: string
  external_id: number
  question: string
  answer: string
  subject_id: string
  chapter_id: string
  subjects: { name: string; exam_date: string | null }
  chapters: { name: string }
  /** Empty for a card this learner has never been scheduled (FR-087). */
  card_states: StateRow[] | StateRow | null
}

type CriterionRow = { card_id: string; at_criterion: boolean; failed_days: number }

const FSRS_STATE_NEW = 0

const CARD_COLUMNS =
  'id, external_id, question, answer, subject_id, chapter_id,' +
  ' subjects!inner(name, exam_date), chapters!inner(name),' +
  ' card_states(due, last_grade, fsrs_card, suspended, flagged)'

type Supabase = Awaited<ReturnType<typeof createClient>>['supabase']

/**
 * Paged rather than a plain select: PostgREST caps one response, and a
 * truncated queue would present itself as the whole of today's work.
 */
function loadCards(supabase: Supabase, subjectId?: string) {
  return selectAllRows<CardRow>((from, to) => {
    const query = supabase.from('cards').select(CARD_COLUMNS).order('id', { ascending: true })
    return (subjectId ? query.eq('subject_id', subjectId) : query).range(from, to)
  })
}

/**
 * Criterion as `card_criterion` decides it. Only cards with history appear, so
 * a card missing from this map has never been reviewed — which is the same
 * thing the view would say about it, without a row to say it with.
 */
async function loadCriterion(supabase: Supabase): Promise<Map<string, CriterionRow>> {
  const rows = await selectAllRows<CriterionRow>((from, to) =>
    supabase
      .from('card_criterion')
      .select('card_id, at_criterion, failed_days')
      .order('card_id', { ascending: true })
      .range(from, to),
  )
  return new Map(rows.map((row) => [row.card_id, row]))
}

function subjectCard(row: CardRow, criterion: Map<string, CriterionRow>): SubjectCard {
  const state = embeddedOne(row.card_states)
  const seen = criterion.get(row.id)

  return {
    cardId: row.id,
    subjectId: row.subject_id,
    dueAt: state?.due ?? null,
    // No row means this learner has never been scheduled this card, which is
    // what the ordering means by new. Since the deck became shared that is an
    // ordinary case rather than a guard: a card imported before the account
    // existed arrives here with nothing (FR-087).
    state: state?.fsrs_card?.state ?? FSRS_STATE_NEW,
    lastGrade: state?.last_grade ?? null,
    suspended: state?.suspended ?? false,
    chapterId: row.chapter_id,
    chapter: row.chapters.name,
    externalId: row.external_id,
    atCriterion: seen?.at_criterion ?? false,
    failedDays: seen?.failed_days ?? 0,
  }
}

export async function getSubjectQueue(input: {
  subjectId: string
  chapterId?: string
}): Promise<SubjectQueue> {
  await requireLearner()

  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)

  const [rows, criterion] = await Promise.all([
    loadCards(supabase, input.subjectId),
    loadCriterion(supabase),
  ])

  const stack = subjectStack(
    rows.map((row) => subjectCard(row, criterion)),
    {
      subjectId: input.subjectId,
      chapterId: input.chapterId,
      examDate: rows[0]?.subjects.exam_date ?? null,
      now: new Date(),
      timeZone,
    },
  )

  const byId = new Map(rows.map((row) => [row.id, row]))

  return {
    setAside: stack.setAside,
    returns: stack.returns,
    cards: stack.cards.flatMap((queued) => {
      const row = byId.get(queued.cardId)
      if (!row) return []
      return [
        {
          cardId: row.id,
          subjectId: row.subject_id,
          subject: row.subjects.name,
          chapter: row.chapters.name,
          question: row.question,
          answer: row.answer,
          flagged: embeddedOne(row.card_states)?.flagged ?? false,
          dueAt: queued.dueAt,
        },
      ]
    }),
  }
}

/**
 * How many cards each subject's next sitting holds (FR-148).
 *
 * One load for every subject rather than one per subject, and the same
 * `subjectStack` the session itself runs — so the number on the entry screen
 * cannot disagree with the stack behind it, which is the whole of SC-044.
 */
export async function getSubjectStacks(): Promise<Record<string, number>> {
  await requireLearner()

  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)
  const now = new Date()

  const [rows, criterion] = await Promise.all([loadCards(supabase), loadCriterion(supabase)])

  const cards = rows.map((row) => subjectCard(row, criterion))
  const examDates = new Map(rows.map((row) => [row.subject_id, row.subjects.exam_date]))

  const sizes: Record<string, number> = {}
  for (const subjectId of examDates.keys()) {
    sizes[subjectId] = subjectStack(cards, {
      subjectId,
      examDate: examDates.get(subjectId) ?? null,
      now,
      timeZone,
    }).cards.length
  }
  return sizes
}
