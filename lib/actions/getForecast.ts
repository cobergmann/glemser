'use server'

/**
 * What the next seven days actually hold (FR-027, T042).
 *
 * Grouped by midnight in the learner's timezone, like everything else that
 * counts a day. Suspended cards are left out: they will not be offered, so
 * including them would forecast work that is not coming.
 */

import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { selectAllRows } from '@/lib/supabase/page'
import { DAY_MS, endOfLocalDay, localDay, startOfLocalDayOf } from '@/lib/day'

export type ForecastDay = { day: string; count: number }

const DAYS = 7

export async function getForecast(): Promise<ForecastDay[]> {
  await requireLearner()

  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)

  const now = new Date()
  const from = startOfLocalDayOf(now, timeZone)
  // Midday on the last day, then the end of whichever local day that is, so a
  // clock change inside the window cannot clip or extend it.
  const lastDay = localDay(new Date(from.getTime() + DAY_MS * (DAYS - 1) + DAY_MS / 2), timeZone)
  const until = endOfLocalDay(new Date(`${lastDay}T12:00:00.000Z`), timeZone)

  const rows = await selectAllRows<{ due: string }>((start, end) =>
    supabase
      .from('card_states')
      // RLS scopes this to the signed-in learner, and suspension is on this
      // row now rather than on the shared card (FR-086).
      .select('due')
      .eq('suspended', false)
      .gte('due', from.toISOString())
      .lte('due', until.toISOString())
      .order('due', { ascending: true })
      .range(start, end),
  )

  // Every day in the window appears, including the empty ones: a forecast
  // with gaps in it reads as missing data rather than as a quiet week.
  const counts = new Map<string, number>()
  for (let offset = 0; offset < DAYS; offset += 1) {
    const day = localDay(new Date(from.getTime() + DAY_MS * offset + DAY_MS / 2), timeZone)
    counts.set(day, 0)
  }

  for (const row of rows) {
    const day = localDay(new Date(row.due), timeZone)
    const current = counts.get(day)
    if (current !== undefined) counts.set(day, current + 1)
  }

  return [...counts.entries()].map(([day, count]) => ({ day, count }))
}
