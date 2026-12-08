'use server'

/**
 * The paper-stack glance (T041).
 *
 * Three reads and an aggregation in TypeScript, rather than one clever query.
 * The arithmetic is the part the learner trusts, so it lives in
 * lib/readiness/compute.ts where worked examples can be asserted against it;
 * SQL that only runs against a live database gets checked by looking at it.
 *
 * What is *not* recomputed here is what "confident" and "covered" mean. Those
 * are defined once by the `card_confidence` and `card_coverage` views and are
 * read, not re-derived — the views say so in as many words.
 */

import { requireLearner } from '@/lib/auth/session'
import { createClient } from '@/lib/supabase/server'
import { learnerTimeZone } from '@/lib/review/store'
import { selectAllRows } from '@/lib/supabase/page'
import { embeddedOne } from '@/lib/supabase/embed'
import {
  chapterReadiness,
  subjectReadiness,
  type CardRow,
  type ChapterReadiness,
  type SubjectReadiness,
} from '@/lib/readiness/compute'

type RawCard = {
  id: string
  subject_id: string
  chapter_id: string
  subjects: { name: string; exam_date: string | null }
  chapters: { name: string }
  /** Empty for a card this learner has never been scheduled (FR-087). */
  card_states: { suspended: boolean }[] | { suspended: boolean } | null
}

// Suspension is the signed-in learner's own, on their own scheduling row: the
// deck is shared, so a card one learner sets aside is still offered to the
// rest (FR-086). A card with no row has not been set aside by anybody.
const CARD_COLUMNS =
  'id, subject_id, chapter_id, subjects!inner(name, exam_date), chapters!inner(name),' +
  ' card_states(suspended)'

async function load(subjectId?: string) {
  const { supabase } = await createClient()
  const timeZone = await learnerTimeZone(supabase)

  const [cards, confident, covered] = await Promise.all([
    selectAllRows<RawCard>((from, to) => {
      const query = supabase.from('cards').select(CARD_COLUMNS).order('id', { ascending: true })
      return (subjectId ? query.eq('subject_id', subjectId) : query).range(from, to)
    }),
    selectAllRows<{ card_id: string; is_confident: boolean }>((from, to) =>
      supabase
        .from('card_confidence')
        .select('card_id, is_confident')
        .eq('is_confident', true)
        .order('card_id', { ascending: true })
        .range(from, to),
    ),
    selectAllRows<{ card_id: string; is_covered: boolean }>((from, to) =>
      supabase
        .from('card_coverage')
        .select('card_id, is_covered')
        .eq('is_covered', true)
        .order('card_id', { ascending: true })
        .range(from, to),
    ),
  ])

  const rows: CardRow[] = cards.map((card) => ({
    cardId: card.id,
    subjectId: card.subject_id,
    subject: card.subjects.name,
    chapterId: card.chapter_id,
    chapter: card.chapters.name,
    examDate: card.subjects.exam_date,
    suspended: embeddedOne(card.card_states)?.suspended ?? false,
  }))

  return {
    rows,
    options: {
      now: new Date(),
      timeZone,
      confident: new Set(confident.map((row) => row.card_id)),
      covered: new Set(covered.map((row) => row.card_id)),
    },
  }
}

export async function getReadiness(): Promise<SubjectReadiness[]> {
  await requireLearner()
  const { rows, options } = await load()
  return subjectReadiness(rows, options)
}

export type SubjectDetail = {
  subject: SubjectReadiness | null
  chapters: ChapterReadiness[]
}

export async function getChapterReadiness(subjectId: string): Promise<SubjectDetail> {
  await requireLearner()
  const { rows, options } = await load(subjectId)

  return {
    subject: subjectReadiness(rows, options)[0] ?? null,
    chapters: chapterReadiness(rows, options),
  }
}
