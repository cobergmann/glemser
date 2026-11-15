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
}

type RawCard = {
  id: string
  question: string
  suspended: boolean
  flagged: boolean
  subjects: { name: string }
  chapters: { name: string }
}

export async function getSettings(): Promise<Settings> {
  await requireLearner()

  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)

  const [subjects, cards] = await Promise.all([
    selectAllRows<{ id: string; name: string; exam_date: string | null }>((from, to) =>
      supabase
        .from('subjects')
        .select('id, name, exam_date')
        .order('name', { ascending: true })
        .range(from, to),
    ),
    selectAllRows<RawCard>((from, to) =>
      supabase
        .from('cards')
        .select('id, question, suspended, flagged, subjects!inner(name), chapters!inner(name)')
        .or('suspended.eq.true,flagged.eq.true')
        .order('id', { ascending: true })
        .range(from, to),
    ),
  ])

  return {
    timeZone,
    // Sorted, because an unsorted list of four hundred zones is a wall.
    timeZones: [...Intl.supportedValuesOf('timeZone')].sort(),
    subjects: subjects.map((row) => ({
      subjectId: row.id,
      subject: row.name,
      examDate: row.exam_date,
    })),
    cards: cards.map((row) => ({
      cardId: row.id,
      question: row.question,
      subject: row.subjects.name,
      chapter: row.chapters.name,
      suspended: row.suspended,
      flagged: row.flagged,
    })),
  }
}
