'use server'

/**
 * Forget a session that has ended (spec 026).
 *
 * A stored session exists to be resumed. Once the runner has reached its end
 * screen there is nothing left to pick up, so the row goes — otherwise
 * re-entering the subject later the same day would resume the end screen
 * rather than start a sitting, and the learner would have to wait for midnight
 * to study it again.
 *
 * Failure is not reported. The session is over, nothing depends on this, and
 * the row is replaced the next time the subject is opened in any case.
 */

import { z } from 'zod'
import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { clearSession } from '@/lib/review/session-store'

const input = z.object({ subjectId: z.uuid() })

export async function finishSession(raw: z.input<typeof input>): Promise<void> {
  await requireLearner()
  const { subjectId } = input.parse(raw)

  const { supabase } = await createClient()
  await clearSession({ supabase, subjectId })
}
