'use server'

/**
 * The learner's timezone (FR-039, T046).
 *
 * This is the day boundary. Due dates, the streak and the daily target are
 * all counted from midnight here, so changing it moves what "today" means on
 * every device at once — which is the point: a laptop in London and a phone
 * elsewhere must agree.
 *
 * Nothing is recomputed on change. Stored `due` instants are absolute; only
 * the boundaries used to bucket them move, so yesterday's reviews stay where
 * they happened.
 */

import { refresh } from 'next/cache'
import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { isValidTimeZone } from '@/lib/time-zone'

export type SetTimezoneOutcome = { ok: true } | { ok: false; reason: string }

export async function setTimezone(timeZone: string): Promise<SetTimezoneOutcome> {
  const learner = await requireLearner()

  if (!isValidTimeZone(timeZone)) {
    return { ok: false, reason: `"${timeZone}" is not a timezone this system knows.` }
  }

  const { supabase } = await createClient()

  // Upsert, because a learner who has never opened this screen has no
  // settings row — the column default is what has been answering for them.
  const { error } = await supabase
    .from('learner_settings')
    .upsert({ learner_id: learner.id, timezone: timeZone }, { onConflict: 'learner_id' })

  if (error) return { ok: false, reason: error.message }

  refresh()
  return { ok: true }
}
