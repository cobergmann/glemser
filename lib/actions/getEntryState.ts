'use server'

/**
 * What the entry screen needs to answer "is there anything to do?" (FR-028).
 *
 * The due count comes from `getSessionQueue`, not from a count query of its
 * own. A number on the home screen that disagreed with the session it opens
 * would be exactly the overstatement the constitution's fifth principle
 * forbids, and two queries drift the moment the ordering rules change.
 *
 * Streak, daily target and reviewed-today arrive with T054 over
 * `daily_activity`; they are absent from this type rather than present and
 * zero, so nothing can read a stub as a real figure.
 */

import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { getSessionQueue } from '@/lib/actions/getSessionQueue'
import { calendarDaysBetween, localDay } from '@/lib/day'

export type EntryState = {
  dueCount: number
  nextExam: { subject: string; examDate: string; daysLeft: number } | null
}

type SubjectRow = { name: string; exam_date: string | null }

export async function getEntryState(): Promise<EntryState> {
  await requireLearner()

  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)
  const today = localDay(new Date(), timeZone)

  const [queue, { data, error }] = await Promise.all([
    getSessionQueue({ mode: 'scheduled' }),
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

  return { dueCount: queue.length, nextExam }
}
