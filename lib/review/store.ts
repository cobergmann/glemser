/**
 * The Supabase-backed `ReviewStore`.
 *
 * Everything here is transport: loading the three facts a review needs, and
 * handing the write to the database function that makes it atomic. The rules
 * live in lib/review/submit.ts, which this file knows nothing about beyond the
 * port's shape.
 *
 * No operation takes a learner id. RLS derives it from the session, so a
 * query that forgot to filter returns nothing rather than someone else's row.
 *
 * Since spec 022 a card may have no scheduling row for this learner at all —
 * the deck is shared, and a card imported before the account existed is simply
 * unseen by it (FR-087). Both reads below therefore treat a missing row as a
 * new card rather than as a missing card, and the first scheduled review is
 * what creates it.
 */

import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { CardForReview, GradeResult, PersistInput, ReviewStore } from '@/lib/review/submit'
import { dueOf, newCardState, type Grade, type StoredFsrsCard } from '@/lib/scheduler/scheduler'
import { embeddedOne } from '@/lib/supabase/embed'

/** Matches the column default on learner_settings.timezone. */
export const DEFAULT_TIME_ZONE = 'Europe/London'

/**
 * The learner's timezone, or the schema's default when they have never opened
 * settings. Reading the default from one place keeps the day boundary the same
 * whether the row exists or not.
 */
export async function learnerTimeZone(supabase: SupabaseClient): Promise<string> {
  const { data } = await supabase.from('learner_settings').select('timezone').maybeSingle()
  const timezone = (data as { timezone?: string } | null)?.timezone
  return timezone && timezone.length > 0 ? timezone : DEFAULT_TIME_ZONE
}

type ReviewRow = {
  grade: number
  scheduled_days: number | null
  card_id: string
}

type StateRow = {
  due: string
  clamped: boolean
  scheduled_days: number
}

type StoredStateRow = {
  fsrs_card: StoredFsrsCard
  due: string
  scheduled_days: number
  clamped: boolean
}

export function createReviewStore(supabase: SupabaseClient, timeZone: string): ReviewStore {
  return {
    async findResultByClientReviewId(clientReviewId: string): Promise<GradeResult | null> {
      const { data: review } = await supabase
        .from('reviews')
        .select('grade, scheduled_days, card_id')
        .eq('client_review_id', clientReviewId)
        .maybeSingle<ReviewRow>()

      if (!review) return null

      // The result is reconstructed from the card's current state rather than
      // stored alongside the review. If a later review has since moved the
      // card, the learner is told where it stands now, which is the more
      // useful answer than replaying a superseded one.
      const { data: state } = await supabase
        .from('card_states')
        .select('due, clamped, scheduled_days')
        .eq('card_id', review.card_id)
        .maybeSingle<StateRow>()

      // No row means the event was a drill against a card this learner has
      // never been scheduled: a drill writes no schedule (FR-030), so there
      // was nothing to create. The card stands where an unseen card stands,
      // which is where the drill left it. Returning null here instead would
      // report a stored event as unapplied, and the replay would then fail on
      // the unique index rather than being answered.
      if (!state) {
        return {
          cardId: review.card_id,
          nextDueAt: new Date().toISOString(),
          scheduledDays: review.scheduled_days ?? 0,
          clamped: false,
          repeatInSession: review.grade === 1,
        }
      }

      return {
        cardId: review.card_id,
        nextDueAt: new Date(state.due).toISOString(),
        scheduledDays: review.scheduled_days ?? state.scheduled_days,
        clamped: state.clamped,
        repeatInSession: review.grade === 1,
      }
    },

    async loadCardForReview(cardId: string): Promise<CardForReview | null> {
      // From the card, not from the scheduling row: the card is what must
      // exist, and whether this learner has a row for it is the question this
      // read answers rather than a precondition of it.
      const { data } = await supabase
        .from('cards')
        .select(
          'id, subjects!inner(exam_date),' +
            ' card_states(fsrs_card, due, scheduled_days, clamped)',
        )
        .eq('id', cardId)
        .maybeSingle<{
          id: string
          subjects: { exam_date: string | null }
          card_states: StoredStateRow[] | StoredStateRow | null
        }>()

      if (!data) return null

      const examDate = data.subjects.exam_date
      const state = embeddedOne(data.card_states)

      if (!state) {
        // Unseen by this learner. A fresh FSRS card, due now — the same call
        // the import makes, so the first review of a shared card is not a
        // different kind of event from the first review of an imported one.
        const now = new Date()
        const fsrsCard = await newCardState(now)
        return {
          fsrsCard,
          examDate,
          timeZone,
          standing: { dueAt: dueOf(fsrsCard, now), scheduledDays: 0, clamped: false },
        }
      }

      return {
        fsrsCard: state.fsrs_card,
        examDate,
        timeZone,
        // Read from the denormalised columns rather than out of `fsrs_card`,
        // because these are the values every other query in the application
        // reads, and a drill must report exactly what the next page will show.
        standing: {
          dueAt: new Date(state.due).toISOString(),
          scheduledDays: state.scheduled_days,
          clamped: state.clamped,
        },
      }
    },

    async persist({ event, reviewedAt, state, revlog }: PersistInput): Promise<void> {
      // No advance to write means a drill, and the drill function cannot
      // touch `card_states` even if this file one day passes it something it
      // should not have (FR-030).
      if (state === null) {
        const { error } = await supabase.rpc('submit_drill_review', {
          p_card_id: event.cardId,
          p_client_review_id: event.clientReviewId,
          p_grade: event.grade,
          p_reviewed_at: reviewedAt.toISOString(),
        })

        if (error) throw new Error(error.message)
        return
      }

      const { error } = await supabase.rpc('submit_scheduled_review', {
        p_card_id: event.cardId,
        p_client_review_id: event.clientReviewId,
        p_grade: event.grade,
        p_reviewed_at: reviewedAt.toISOString(),
        p_fsrs_card: state.fsrsCard,
        p_due: state.dueAt.toISOString(),
        p_scheduled_days: state.scheduledDays,
        p_reps: state.reps,
        p_lapses: state.lapses,
        p_clamped: state.clamped,
        p_revlog: revlog,
      })

      if (error) throw new Error(error.message)
    },
  }
}

export type { Grade }
