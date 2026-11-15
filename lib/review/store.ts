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
 */

import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import type { CardForReview, GradeResult, PersistInput, ReviewStore } from '@/lib/review/submit'
import type { Grade, StoredFsrsCard } from '@/lib/scheduler/scheduler'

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

      if (!state) return null

      return {
        cardId: review.card_id,
        nextDueAt: new Date(state.due).toISOString(),
        scheduledDays: review.scheduled_days ?? state.scheduled_days,
        clamped: state.clamped,
        repeatInSession: review.grade === 1,
      }
    },

    async loadCardForReview(cardId: string): Promise<CardForReview | null> {
      const { data } = await supabase
        .from('card_states')
        .select('fsrs_card, due, scheduled_days, clamped, cards!inner(subjects!inner(exam_date))')
        .eq('card_id', cardId)
        .maybeSingle<{
          fsrs_card: StoredFsrsCard
          due: string
          scheduled_days: number
          clamped: boolean
          cards: { subjects: { exam_date: string | null } }
        }>()

      if (!data) return null

      return {
        fsrsCard: data.fsrs_card,
        examDate: data.cards.subjects.exam_date,
        timeZone,
        // Read from the denormalised columns rather than out of `fsrs_card`,
        // because these are the values every other query in the application
        // reads, and a drill must report exactly what the next page will show.
        standing: {
          dueAt: new Date(data.due).toISOString(),
          scheduledDays: data.scheduled_days,
          clamped: data.clamped,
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
