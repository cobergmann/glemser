'use server'

/**
 * Everything the settings screen shows (T046).
 *
 * Exam dates, the timezone, and the cards that have been set aside or marked
 * for attention. The last two are listed rather than merely counted: a
 * suspended card the learner has forgotten about quietly drags a subject's
 * readiness down for ever, so the way back is on the same screen as the way
 * out.
 */

import { requireLearner } from '@/lib/auth/session'
import { isCurator } from '@/lib/auth/curator'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { selectAllRows } from '@/lib/supabase/page'

export type SubjectSetting = {
  subjectId: string
  subject: string
  examDate: string | null
}

export type FlaggedCard = {
  cardId: string
  question: string
  subject: string
  chapter: string
  suspended: boolean
  flagged: boolean
}

export type Settings = {
  timeZone: string
  /** Every zone this runtime knows, for the picker. */
  timeZones: string[]
  subjects: SubjectSetting[]
  cards: FlaggedCard[]
  /**
   * Whether this learner may move an exam date. The dates belong to the shared
   * subjects, so they are one date for everyone (FR-093) — the screen says so
   * either way rather than offering a control that would be refused.
   */
  curator: boolean
}

/**
 * Read from `card_states` rather than from `cards`: the flags are the
 * signed-in learner's own since the deck became shared (FR-086), and RLS
 * scopes this table to them. The card comes along as an inner embed, which
 * also means a card with no row for this learner — never set aside, never
 * flagged — cannot appear here at all.
 */
type RawFlagged = {
  suspended: boolean
  flagged: boolean
  cards: { id: string; question: string; subjects: { name: string }; chapters: { name: string } }
}

export async function getSettings(): Promise<Settings> {
  await requireLearner()

  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)

  const [curator, subjects, cards] = await Promise.all([
    isCurator(),
    selectAllRows<{ id: string; name: string; exam_date: string | null }>((from, to) =>
      supabase
        .from('subjects')
        .select('id, name, exam_date')
        .order('name', { ascending: true })
        .range(from, to),
    ),
    selectAllRows<RawFlagged>((from, to) =>
      supabase
        .from('card_states')
        .select(
          'suspended, flagged,' +
            ' cards!inner(id, question, subjects!inner(name), chapters!inner(name))',
        )
        .or('suspended.eq.true,flagged.eq.true')
        .order('card_id', { ascending: true })
        .range(from, to),
    ),
  ])

  return {
    timeZone,
    curator,
    // Sorted, because an unsorted list of four hundred zones is a wall.
    timeZones: [...Intl.supportedValuesOf('timeZone')].sort(),
    subjects: subjects.map((row) => ({
      subjectId: row.id,
      subject: row.name,
      examDate: row.exam_date,
    })),
    cards: cards.map((row) => ({
      cardId: row.cards.id,
      question: row.cards.question,
      subject: row.cards.subjects.name,
      chapter: row.cards.chapters.name,
      suspended: row.suspended,
      flagged: row.flagged,
    })),
  }
}
