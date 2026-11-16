'use server'

/**
 * What the entry screen needs to answer "is there anything to do?" (FR-028),
 * and the three figures the motivation layer adds to it (FR-040, FR-042).
 *
 * The due count comes from `getSessionQueue`, not from a count query of its
 * own. A number on the home screen that disagreed with the session it opens
 * would be exactly the overstatement the constitution's fifth principle
 * forbids, and two queries drift the moment the ordering rules change. The
 * daily target follows the same rule: it is built from `getReadiness`, so the
 * cards-a-day on the home screen is the same arithmetic over the same
 * uncovered cards as the one on the readiness screen.
 *
 * Streak and today's count are read from `daily_activity`, which groups
 * reviews by midnight in the learner's own timezone (FR-039) and counts
 * scheduled review separately from drills. Only scheduled review feeds either
 * figure: a drill changes no schedule, so it leaves the day's work where it
 * was, and cramming cannot stand in for the habit (FR-040).
 */

import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { selectAllRows } from '@/lib/supabase/page'
import { getSessionQueue } from '@/lib/actions/getSessionQueue'
import { getReadiness } from '@/lib/actions/getReadiness'
import { streak } from '@/lib/activity/streak'
import { dailyTarget, type SubjectPaceInput } from '@/lib/scheduler/pace'
import { calendarDaysBetween, localDay } from '@/lib/day'

export type EntryState = {
  dueCount: number
  /** Cards due today plus the share each exam's remaining cards demand. */
  dailyTarget: number
  /** Scheduled reviews completed today. Drills are not in it. */
  reviewedToday: number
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

  const [queue, readiness, activity, { data, error }] = await Promise.all([
    getSessionQueue({ mode: 'scheduled' }),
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

  // An exam that has passed demands no pace, and `subjectPace` decides that
  // from the absence of a date — so the readiness row's own verdict is what
  // withholds it here, rather than a second reading of the calendar.
  const paces: SubjectPaceInput[] = readiness.map((subject) => ({
    subjectId: subject.subjectId,
    examDate: subject.examined ? null : subject.examDate,
    uncovered: subject.uncovered,
  }))

  const reviewedToday = Number(activity.find((row) => row.day === today)?.scheduled_reviews ?? 0)

  const run = streak(
    activity.map((row) => row.day),
    today,
  )

  return {
    dueCount: queue.length,
    // The day's review load is what has been done plus what is still
    // outstanding. Passing only the outstanding cards would make the target
    // retreat with every answer, and a goal that moves away as it is
    // approached is not one.
    //
    // It is not frozen, and should not be: covering a card lowers what the
    // exam still demands, so the pace share can fall during the day, and a
    // card answered Again is genuinely another card to do. Both are true
    // things about the day rather than arithmetic drift.
    dailyTarget: dailyTarget(queue.length + reviewedToday, paces, { now, timeZone }),
    reviewedToday,
    streakDays: run.days,
    streakCountsToday: run.countsToday,
    nextExam,
  }
}
