/**
 * GET /api/export — the learner's cards and their whole review history
 * (FR-038, T060).
 *
 * A route handler rather than a Server Action because the result is a file the
 * browser saves: a download needs a real response with a `Content-Disposition`
 * header, which an action cannot give.
 *
 * Every read is paged through `selectAllRows`. PostgREST caps a single
 * response, so a plain `select()` would hand back a prefix of the history and
 * call it an export — the one failure mode that matters most here, because the
 * file looks complete either way.
 *
 * Nothing redirects. A redirect to the sign-in page is a useless answer for a
 * download, so an unauthenticated request gets a 401 and says why.
 */

import { NextResponse } from 'next/server'
import { getLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { selectAllRows } from '@/lib/supabase/page'
import { localDay } from '@/lib/day'
import {
  buildExport,
  type CardInput,
  type ChapterInput,
  type ReviewInput,
  type ScheduleInput,
  type SubjectInput,
} from '@/lib/export/shape'

type SubjectRow = { id: string; name: string; exam_date: string | null }
type ChapterRow = { id: string; name: string }
type CardRow = {
  id: string
  external_id: number
  subject_id: string
  chapter_id: string
  question: string
  answer: string
}
type StateRow = {
  card_id: string
  due: string
  scheduled_days: number
  reps: number
  lapses: number
  last_grade: number | null
  last_review: string | null
  clamped: boolean
  suspended: boolean
  flagged: boolean
}
type ReviewRow = {
  card_id: string
  client_review_id: string
  grade: number
  mode: string
  reviewed_at: string
  scheduled_days: number | null
}

export async function GET(): Promise<Response> {
  const learner = await getLearner()
  if (!learner) {
    return NextResponse.json({ error: 'Not signed in' }, { status: 401 })
  }

  const { supabase, pendingHeaders } = await createClient()
  const timeZone = await learnerTimeZone(supabase)

  // None of these filters by learner_id, for the same reason nothing else in
  // the application does. What that means now differs by table: the deck is
  // shared, so the subjects, chapters and cards here are everyone's, while RLS
  // scopes the scheduling rows and the history to this learner. The file is
  // therefore the shared deck as this learner stands in it, which is what an
  // export of "my cards and my history" has always meant.
  const [subjects, chapters, cards, schedules, reviews] = await Promise.all([
    selectAllRows<SubjectRow>((from, to) =>
      supabase
        .from('subjects')
        .select('id, name, exam_date')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    selectAllRows<ChapterRow>((from, to) =>
      supabase.from('chapters').select('id, name').order('id', { ascending: true }).range(from, to),
    ),
    selectAllRows<CardRow>((from, to) =>
      supabase
        .from('cards')
        .select('id, external_id, subject_id, chapter_id, question, answer')
        .order('id', { ascending: true })
        .range(from, to),
    ),
    selectAllRows<StateRow>((from, to) =>
      supabase
        .from('card_states')
        .select(
          'card_id, due, scheduled_days, reps, lapses, last_grade, last_review, clamped,' +
            ' suspended, flagged',
        )
        .order('card_id', { ascending: true })
        .range(from, to),
    ),
    selectAllRows<ReviewRow>((from, to) =>
      supabase
        .from('reviews')
        .select('card_id, client_review_id, grade, mode, reviewed_at, scheduled_days')
        // By primary key, not by reviewed_at: two reviews can share a
        // timestamp, and an unstable order lets pages overlap and drop rows.
        .order('id', { ascending: true })
        .range(from, to),
    ),
  ])

  // Suspension and flagging moved to the learner's own scheduling row when
  // the deck became shared (FR-086). They are merged back on to the card here
  // so the file's shape does not change: a reader of an earlier export still
  // finds them where they were, and FR-094 holds.
  const flagsByCard = new Map(
    schedules.map((row) => [row.card_id, { suspended: row.suspended, flagged: row.flagged }]),
  )

  const now = new Date()
  const file = buildExport({
    exportedAt: now,
    timeZone,
    subjects: subjects.map((row): SubjectInput => ({
      id: row.id,
      name: row.name,
      examDate: row.exam_date,
    })),
    chapters: chapters.map((row): ChapterInput => ({ id: row.id, name: row.name })),
    cards: cards.map((row): CardInput => ({
      id: row.id,
      externalId: Number(row.external_id),
      subjectId: row.subject_id,
      chapterId: row.chapter_id,
      question: row.question,
      answer: row.answer,
      suspended: flagsByCard.get(row.id)?.suspended ?? false,
      flagged: flagsByCard.get(row.id)?.flagged ?? false,
    })),
    schedules: schedules.map((row): ScheduleInput => ({
      cardId: row.card_id,
      due: row.due,
      scheduledDays: row.scheduled_days,
      reps: row.reps,
      lapses: row.lapses,
      lastGrade: row.last_grade,
      lastReview: row.last_review,
      clamped: row.clamped,
    })),
    reviews: reviews.map((row): ReviewInput => ({
      cardId: row.card_id,
      clientReviewId: row.client_review_id,
      grade: row.grade,
      mode: row.mode,
      reviewedAt: row.reviewed_at,
      scheduledDays: row.scheduled_days,
    })),
  })

  // Indented: this is a file someone may read, diff or grep, and the deck is
  // small enough that the extra bytes cost nothing.
  const response = new NextResponse(JSON.stringify(file, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="glemser-export-${localDay(now, timeZone)}.json"`,
      // The whole deck and its history. Nothing in between may hold a copy.
      'Cache-Control': 'no-store, private',
    },
  })

  for (const [name, value] of Object.entries(pendingHeaders)) {
    response.headers.set(name, value)
  }
  return response
}
