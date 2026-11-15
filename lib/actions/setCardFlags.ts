'use server'

/**
 * Suspending and flagging a card (FR-008, T046).
 *
 * Suspending takes a card out of the due queue without deleting it or
 * touching its history. It still counts as not confident in the readiness
 * figures, which is the whole reason it is a flag and not a deletion: setting
 * a card aside must not make a subject look more finished than it is.
 */

import { refresh } from 'next/cache'
import { z } from 'zod'
import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'

const input = z.object({
  cardId: z.uuid(),
  flags: z
    .object({ suspended: z.boolean().optional(), flagged: z.boolean().optional() })
    .refine(
      (value) => value.suspended !== undefined || value.flagged !== undefined,
      'nothing to change',
    ),
})

export type SetCardFlagsOutcome = { ok: true } | { ok: false; reason: string }

export async function setCardFlags(
  cardId: string,
  flags: { suspended?: boolean; flagged?: boolean },
): Promise<SetCardFlagsOutcome> {
  await requireLearner()

  const parsed = input.safeParse({ cardId, flags })
  if (!parsed.success) {
    return { ok: false, reason: 'Nothing to change on that card.' }
  }

  const { supabase } = await createClient()

  // Only the keys actually passed, so setting one flag never silently
  // rewrites the other.
  const patch: Record<string, boolean> = {}
  if (parsed.data.flags.suspended !== undefined) patch.suspended = parsed.data.flags.suspended
  if (parsed.data.flags.flagged !== undefined) patch.flagged = parsed.data.flags.flagged

  // No learner filter: RLS scopes the update, so another learner's card
  // matches nothing rather than being refused.
  const { data, error } = await supabase
    .from('cards')
    .update(patch)
    .eq('id', parsed.data.cardId)
    .select('id')

  if (error) return { ok: false, reason: error.message }
  if (!data || data.length === 0) return { ok: false, reason: 'Card not found.' }

  refresh()
  return { ok: true }
}
