'use server'

/**
 * The whole queue in one request, so advancing between cards never waits on
 * the network (contracts/server-actions.md). A session is tens of cards of
 * text; the round trip costs more than the payload.
 *
 * Ordering is lib/scheduler/queue.ts, not SQL: it is the application's one
 * real editorial decision, and it is unit-tested there against the scenarios
 * in the spec rather than being re-expressed in an ORDER BY nobody can test.
 * The drill queue is the same arrangement — scope and order decided by
 * `orderDrillQueue`, with this file doing nothing but fetch and map.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { selectAllRows } from '@/lib/supabase/page'
import {
  orderDrillQueue,
  orderDueQueue,
  type DrillCard,
  type QueueCard,
  type QueueSubject,
} from '@/lib/scheduler/queue'

export type QueuedCard = {
  cardId: string
  subject: string
  chapter: string
  question: string
  answer: string
  flagged: boolean
  dueAt: string | null
}

export type SessionQueueInput =
  | { mode: 'scheduled'; limit?: number }
  | {
      mode: 'drill'
      subjectId: string
      chapterId?: string
      notConfidentOnly?: boolean
    }

type CardRow = {
  id: string
  external_id: number
  question: string
  answer: string
  flagged: boolean
  suspended: boolean
  subject_id: string
  chapter_id: string
  subjects: { name: string; exam_date: string | null }
  chapters: { name: string }
  card_states: { due: string; last_grade: number | null; fsrs_card: { state?: number } } | null
}

const FSRS_STATE_NEW = 0

const CARD_COLUMNS =
  'id, external_id, question, answer, flagged, suspended, subject_id, chapter_id,' +
  ' subjects!inner(name, exam_date), chapters!inner(name),' +
  ' card_states(due, last_grade, fsrs_card)'

export async function getSessionQueue(input: SessionQueueInput): Promise<QueuedCard[]> {
  await requireLearner()

  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)

  // Paged rather than a plain select: PostgREST caps one response, and a
  // truncated queue would present itself as the whole of today's work.
  const rows = await selectAllRows<CardRow>((from, to) => {
    const query = supabase
      .from('cards')
      .select(CARD_COLUMNS)
      .eq('suspended', false)
      .order('id', { ascending: true })

    return (input.mode === 'drill' ? query.eq('subject_id', input.subjectId) : query).range(
      from,
      to,
    )
  })

  const ordered =
    input.mode === 'drill'
      ? orderDrillQueue(await drillCards(supabase, rows, input.notConfidentOnly ?? false), {
          subjectId: input.subjectId,
          chapterId: input.chapterId,
          notConfidentOnly: input.notConfidentOnly,
        })
      : orderDueQueue(dueCards(rows), subjectsOf(rows), { now: new Date(), timeZone })

  const byId = new Map(rows.map((row) => [row.id, row]))
  // Only the scheduled queue takes a limit, per the contract. A drill is a
  // scope the learner chose, and silently serving part of it would be a lie
  // about what they asked for.
  const limit = input.mode === 'scheduled' ? input.limit : undefined
  const limited = limit ? ordered.slice(0, limit) : ordered

  return limited.flatMap((queued) => {
    const row = byId.get(queued.cardId)
    if (!row) return []
    return [
      {
        cardId: row.id,
        subject: row.subjects.name,
        chapter: row.chapters.name,
        question: row.question,
        answer: row.answer,
        flagged: row.flagged,
        dueAt: queued.dueAt,
      },
    ]
  })
}

function subjectsOf(rows: readonly CardRow[]): QueueSubject[] {
  const subjects = new Map<string, QueueSubject>()
  for (const row of rows) {
    if (!subjects.has(row.subject_id)) {
      subjects.set(row.subject_id, {
        subjectId: row.subject_id,
        examDate: row.subjects.exam_date,
      })
    }
  }
  return [...subjects.values()]
}

function queueCard(row: CardRow): QueueCard {
  return {
    cardId: row.id,
    subjectId: row.subject_id,
    dueAt: row.card_states?.due ?? null,
    // A card with no state row has never been scheduled, which is what the
    // ordering means by new. Import writes one, so this is a guard, not a path.
    state: row.card_states?.fsrs_card?.state ?? FSRS_STATE_NEW,
    lastGrade: row.card_states?.last_grade ?? null,
    suspended: row.suspended,
  }
}

function dueCards(rows: readonly CardRow[]): QueueCard[] {
  return rows.map(queueCard)
}

/**
 * The drill rows, each carrying whether the card is confident.
 *
 * What "confident" means is read from `card_confidence` and never re-derived
 * here — the view says so in as many words, and readiness reads it the same
 * way. The lookup is skipped entirely unless the learner asked to restrict the
 * drill to cards they are not yet confident with.
 */
async function drillCards(
  supabase: SupabaseClient,
  rows: readonly CardRow[],
  notConfidentOnly: boolean,
): Promise<DrillCard[]> {
  const confident = notConfidentOnly ? await confidentCardIds(supabase) : new Set<string>()

  return rows.map((row) => ({
    ...queueCard(row),
    chapterId: row.chapter_id,
    chapter: row.chapters.name,
    externalId: row.external_id,
    confident: confident.has(row.id),
  }))
}

async function confidentCardIds(supabase: SupabaseClient): Promise<Set<string>> {
  const rows = await selectAllRows<{ card_id: string }>((from, to) =>
    supabase
      .from('card_confidence')
      .select('card_id')
      .eq('is_confident', true)
      .order('card_id', { ascending: true })
      .range(from, to),
  )

  return new Set(rows.map((row) => row.card_id))
}
