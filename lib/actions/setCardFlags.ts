'use server'

/**
 * Suspending and flagging a card (FR-008, T046, T120).
 *
 * Suspending takes a card out of the due queue without deleting it or
 * touching its history. It still counts as not confident in the readiness
 * figures, which is the whole reason it is a flag and not a deletion: setting
 * a card aside must not make a subject look more finished than it is.
 *
 * Both flags are written to the learner's own scheduling row, never to the
 * card. The deck is shared since spec 022, so a card one learner sets aside
 * has to stay in everyone else's queue (FR-086) — and `cards` holds no
 * per-learner state at all, which makes that true by construction rather than
 * by remembering to filter (FR-089).
 */

import { refresh } from 'next/cache'
import { z } from 'zod'
import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { dueOf, newCardState } from '@/lib/scheduler/scheduler'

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
  const learner = await requireLearner()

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

  // No learner filter: RLS scopes the update to this learner's own row.
  const updated = await supabase
    .from('card_states')
    .update(patch)
    .eq('card_id', parsed.data.cardId)
    .select('card_id')

  if (updated.error) return { ok: false, reason: updated.error.message }
  if (updated.data && updated.data.length > 0) {
    refresh()
    return { ok: true }
  }

  // No row yet, which since spec 022 is an ordinary case rather than an
  // error: the learner has never been scheduled this card (FR-087). The card
  // is checked first so a bad id is "not found" rather than a foreign key.
  const card = await supabase.from('cards').select('id').eq('id', parsed.data.cardId).maybeSingle()

  if (card.error) return { ok: false, reason: card.error.message }
  if (!card.data) return { ok: false, reason: 'Card not found.' }

  // The row is created as what the card is — unseen and due now — with the
  // flags on it. `newCardState` is FSRS's own, the same call the import makes,
  // so a card set aside before its first review is not a different kind of
  // card from one that was never touched.
  const now = new Date()
  const fsrsCard = await newCardState(now)

  const inserted = await supabase.from('card_states').insert({
    learner_id: learner.id,
    card_id: parsed.data.cardId,
    fsrs_card: fsrsCard,
    due: dueOf(fsrsCard, now),
    suspended: patch.suspended ?? false,
    flagged: patch.flagged ?? false,
  })

  if (inserted.error) return { ok: false, reason: inserted.error.message }

  refresh()
  return { ok: true }
}
