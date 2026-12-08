'use server'

/**
 * The exam date — the one thing the learner sets by hand, and what the whole
 * scheduler bends around (FR-021).
 *
 * Setting or clearing it changes future scheduling only. Existing
 * `card_states.due` values are left alone, because a past clamp is history and
 * recomputing it would rewrite decisions FSRS already made on evidence
 * (contracts/server-actions.md). Shortening an exam date therefore tightens
 * cards as they come up, not retroactively.
 *
 * The date belongs to the shared subject, so it is one date for everyone and
 * only a curator may move it (FR-093). The policy on `subjects` refuses the
 * write on its own; the check here exists so the answer is a sentence rather
 * than "Subject not found", which is what an update matching no row looks
 * like.
 */

import { refresh } from 'next/cache'
import { z } from 'zod'
import { requireLearner } from '@/lib/auth/session'
import { isCurator } from '@/lib/auth/curator'
import { createClient } from '@/lib/supabase/server'

const input = z.object({
  subjectId: z.uuid(),
  // A calendar date, not an instant: the exam is on a day, in the learner's
  // own timezone, and storing a timestamp would invent a precision nobody has.
  examDate: z.iso.date().nullable(),
})

export type SetExamDateOutcome = { ok: true } | { ok: false; reason: string }

export async function setExamDate(
  subjectId: string,
  examDate: string | null,
): Promise<SetExamDateOutcome> {
  await requireLearner()

  const parsed = input.safeParse({ subjectId, examDate })
  if (!parsed.success) {
    return { ok: false, reason: 'That is not a valid date. Use YYYY-MM-DD.' }
  }

  if (!(await isCurator())) {
    return {
      ok: false,
      reason: 'Exam dates are shared by everyone, and only the deck curator can change them.',
    }
  }

  const { supabase } = await createClient()

  // No learner filter: the subject belongs to the deck, and the policy on it
  // is what authorises this write.
  const { data, error } = await supabase
    .from('subjects')
    .update({ exam_date: parsed.data.examDate })
    .eq('id', parsed.data.subjectId)
    .select('id')

  if (error) return { ok: false, reason: error.message }
  if (!data || data.length === 0) return { ok: false, reason: 'Subject not found.' }

  refresh()
  return { ok: true }
}
