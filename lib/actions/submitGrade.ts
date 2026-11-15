'use server'

/**
 * The hot path: one graded card.
 *
 * A Server Action is reachable by anyone who can POST to it, so the session is
 * verified here and not inferred from the fact that a study page rendered.
 * `requireLearner()` is the boundary; RLS is what actually authorises the write.
 */

import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { createReviewStore, learnerTimeZone } from '@/lib/review/store'
import { submitGradeWith, type GradeEvent, type SubmitOutcome } from '@/lib/review/submit'

/** Postgres unique violation: the replay lost a race rather than being first. */
const UNIQUE_VIOLATION = '23505'

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message.includes(UNIQUE_VIOLATION) ||
      error.message.includes('duplicate key value') ||
      error.message.includes('reviews_learner_id_client_review_id_key'))
  )
}

export async function submitGrade(event: GradeEvent): Promise<SubmitOutcome> {
  await requireLearner()

  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)
  const store = createReviewStore(supabase, timeZone)

  try {
    return await submitGradeWith({ store, event })
  } catch (error) {
    // Two flushes of the same event can both pass the replay check before
    // either writes. The unique index settles it; the loser reports what the
    // winner stored rather than failing a grade the learner really gave.
    if (isUniqueViolation(error)) {
      const stored = await store.findResultByClientReviewId(event.clientReviewId)
      if (stored) return { ok: true, result: stored, alreadyApplied: true }
    }
    throw error
  }
}
