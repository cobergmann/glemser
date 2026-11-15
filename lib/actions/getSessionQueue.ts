'use server'

/**
 * The whole queue in one request, so advancing between cards never waits on
 * the network (contracts/server-actions.md). A session is tens of cards of
 * text; the round trip costs more than the payload.
 *
 * Ordering is lib/scheduler/queue.ts, not SQL: it is the application's one
 * real editorial decision, and it is unit-tested there against the scenarios
 * in the spec rather than being re-expressed in an ORDER BY nobody can test.
 */

import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { orderDueQueue, type QueueCard, type QueueSubject } from '@/lib/scheduler/queue'

export type QueuedCard = {
  cardId: string
  subject: string
  chapter: string
  question: string
  answer: string
  flagged: boolean
  dueAt: string | null
}

export type SessionQueueInput = { mode: 'scheduled'; limit?: number }

type CardRow = {
  id: string
  question: string
  answer: string
  flagged: boolean
  suspended: boolean
  subject_id: string
  subjects: { name: string; exam_date: string | null }
  chapters: { name: string }
  card_states: { due: string; last_grade: number | null; fsrs_card: { state?: number } } | null
}

const FSRS_STATE_NEW = 0

export async function getSessionQueue(input: SessionQueueInput): Promise<QueuedCard[]> {
  await requireLearner()

  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)

  const { data, error } = await supabase
    .from('cards')
    .select(
      'id, question, answer, flagged, suspended, subject_id,' +
        ' subjects!inner(name, exam_date), chapters!inner(name),' +
        ' card_states(due, last_grade, fsrs_card)',
    )
    .eq('suspended', false)

  if (error) throw new Error(error.message)

  // The client is untyped — no generated database types in this project — so
  // the row shape is asserted here, next to the select that produces it.
  const rows = (data ?? []) as unknown as CardRow[]

  const subjects = new Map<string, QueueSubject>()
  for (const row of rows) {
    if (!subjects.has(row.subject_id)) {
      subjects.set(row.subject_id, {
        subjectId: row.subject_id,
        examDate: row.subjects.exam_date,
      })
    }
  }

  const queueCards: QueueCard[] = rows.map((row) => ({
    cardId: row.id,
    subjectId: row.subject_id,
    dueAt: row.card_states?.due ?? null,
    // A card with no state row has never been scheduled, which is what the
    // ordering means by new. Import writes one, so this is a guard, not a path.
    state: row.card_states?.fsrs_card?.state ?? FSRS_STATE_NEW,
    lastGrade: row.card_states?.last_grade ?? null,
    suspended: row.suspended,
  }))

  const ordered = orderDueQueue(queueCards, [...subjects.values()], {
    now: new Date(),
    timeZone,
  })

  const byId = new Map(rows.map((row) => [row.id, row]))
  const limited = input.limit ? ordered.slice(0, input.limit) : ordered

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
