import 'server-only'

/**
 * Whether the signed-in learner may write the deck (FR-090, T115).
 *
 * This is a question about the interface, not the enforcement. The policies on
 * `subjects`, `chapters` and `cards` are what actually refuse a write, and
 * `import_cards` refuses one in as many words; this exists so a screen can say
 * why a control is absent instead of offering a control that fails.
 *
 * `deck_curators` has no insert, update or delete policy, so there is no
 * statement a learner can issue that makes them a curator. The row is added
 * with the service role, in the dashboard.
 */

import { cache } from 'react'
import { createClient } from '@/lib/supabase/server'
import { getLearner } from '@/lib/auth/session'

export const isCurator = cache(async (): Promise<boolean> => {
  if (!(await getLearner())) return false

  const { supabase } = await createClient()
  // RLS returns this learner's row or nothing, so the filter is the session.
  const { data } = await supabase.from('deck_curators').select('learner_id').maybeSingle()
  return data !== null
})
