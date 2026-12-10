'use server'

/**
 * What the entry screen needs: which subject to study, and the streak
 * (FR-136, FR-040).
 *
 * The subjects arrive from `getReadiness`, in its order — nearest exam first,
 * then undated, then examined — which is already what FR-136 asks the entry
 * screen for. A second ordering here would be a second opinion about which
 * exam matters most.
 *
 * The per-subject figure comes from `getSubjectStacks`, which runs the same
 * `subjectStack` the session itself runs. A number on the home screen that
 * disagreed with the cards the session serves would be exactly the
 * overstatement the constitution's fifth principle forbids, and two queries
 * drift the moment the rules change. Since spec 028 it is the size of the
 * stack, not the cards FSRS has due: a card short of criterion is studied
 * whatever its due date, so "due today" was no longer the sitting (FR-148).
 *
 * There is no daily target any more (FR-042 retired). A quota across the day
 * said nothing about the sitting the learner is actually in, and in a shortfall
 * it reported failure and nothing else; the pile bar inside the session is the
 * feedback that replaces it.
 *
 * Streak is read from `daily_activity`, which groups reviews by midnight in
 * the learner's own timezone (FR-039) and counts scheduled review separately
 * from the drill reviews still in history.
 */

import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { selectAllRows } from '@/lib/supabase/page'
import { getSubjectStacks } from '@/lib/actions/getSessionQueue'
import { getReadiness } from '@/lib/actions/getReadiness'
import { streak } from '@/lib/activity/streak'
import { calendarDaysBetween, localDay } from '@/lib/day'

/** One row of the entry screen's subject list. */
export type EntrySubject = {
  subjectId: string
  subject: string
  examDate: string | null
  daysLeft: number | null
  examined: boolean
  confident: number
  total: number
  /** Cards this subject's next sitting holds (FR-148). */
  stack: number
}

export type EntryState = {
  /** Nearest exam first, as `getReadiness` orders them (FR-136). */
  subjects: EntrySubject[]
  streakDays: number
  /** False until a scheduled review lands today, so the day is not claimed early. */
  streakCountsToday: boolean
  nextExam: { subject: string; examDate: string; daysLeft: number } | null
}

type SubjectRow = { name: string; exam_date: string | null }
type ActivityRow = { day: string; scheduled_reviews: number }

export async function getEntryState(): Promise<EntryState> {
  await requireLearner()

  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)
  const now = new Date()
  const today = localDay(now, timeZone)

  const [stacks, readiness, activity, { data, error }] = await Promise.all([
    getSubjectStacks(),
    getReadiness(),
    // Days with at least one scheduled review, most recent first. Days with
    // none are absent rather than zero, which is what the streak walk reads.
    selectAllRows<ActivityRow>((from, to) =>
      supabase
        .from('daily_activity')
        .select('day, scheduled_reviews')
        .gt('scheduled_reviews', 0)
        .lte('day', today)
        .order('day', { ascending: false })
        .range(from, to),
    ),
    supabase
      .from('subjects')
      .select('name, exam_date')
      .not('exam_date', 'is', null)
      .gte('exam_date', today)
      .order('exam_date', { ascending: true })
      .limit(1),
  ])

  if (error) throw new Error(error.message)

  const soonest = ((data ?? []) as unknown as SubjectRow[])[0]
  const nextExam =
    soonest?.exam_date != null
      ? {
          subject: soonest.name,
          examDate: soonest.exam_date,
          daysLeft: calendarDaysBetween(today, soonest.exam_date),
        }
      : null

  const subjects: EntrySubject[] = readiness.map((subject) => ({
    subjectId: subject.subjectId,
    subject: subject.subject,
    examDate: subject.examDate,
    daysLeft: subject.daysLeft,
    examined: subject.examined,
    confident: subject.confident,
    total: subject.total,
    stack: stacks[subject.subjectId] ?? 0,
  }))

  const run = streak(
    activity.map((row) => row.day),
    today,
  )

  return {
    subjects,
    streakDays: run.days,
    streakCountsToday: run.countsToday,
    nextExam,
  }
}
