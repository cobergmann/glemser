/**
 * Reading and writing a stored session (FR-139 — FR-143).
 *
 * Everything here is transport. The arrangement's rules live in
 * `lib/study/position.ts`, which is pure and tested without a database; this
 * file knows only how that shape reaches Postgres and comes back.
 *
 * No operation takes a learner id. RLS derives it from the session, so a query
 * that forgot to filter returns nothing rather than someone else's row — the
 * same arrangement `lib/review/store.ts` relies on.
 *
 * Nothing here throws, and everything here is logged.
 *
 * Not throwing is deliberate: a session that cannot store its arrangement is a
 * worse session, while a study page that refuses to render is no session at
 * all, and the grades are safe either way. But the first version of this file
 * only had the first half of that rule, and silence turned out to be the whole
 * of the problem. `study_sessions` reached production as code before it
 * reached it as a table — a deployment does not run migrations, which the
 * README has warned about since it happened to six migrations at once — and
 * resume simply did nothing, indistinguishable from a learner who had never
 * started a session. A missing table, a refused policy and an honestly absent
 * row are three different facts and must read as three different facts.
 */

import 'server-only'

import type { SupabaseClient } from '@supabase/supabase-js'
import { localDay } from '@/lib/day'
import type { SubjectConfidence } from '@/lib/activity/summary'
import {
  freshPosition,
  positionSchema,
  resumable,
  resumePosition,
  worthResuming,
  type ResumedPosition,
  type StoredPosition,
} from '@/lib/study/position'

type SessionRow = {
  day: string
  position: unknown
  baseline: unknown
}

export type OpenedSession = {
  /**
   * The arrangement to resume, or null for a session starting now. Null is the
   * runner's signal to open on the queue it was given.
   */
  resume: ResumedPosition | null
  /**
   * Readiness as it stood when this session opened — today's row if one was
   * resumed, otherwise the snapshot just stored (FR-143).
   */
  baseline: SubjectConfidence[]
}

/**
 * Resume today's session for a subject, or start one.
 *
 * The baseline passed in is used only when a session is created. A resumed
 * session keeps the baseline it was opened with, which is the whole point of
 * storing it: a learner interrupted three times still sees the movement of the
 * sitting rather than of its last fragment.
 *
 * A stored position that no longer parses is treated as absent. The shape is
 * the application's own and changes with it, so a row written by an older
 * version is a thing to step over rather than to repair — the grades it
 * belongs to are in `reviews` either way.
 */
export async function openSession({
  supabase,
  timeZone,
  subjectId,
  queueIds,
  baseline,
}: {
  supabase: SupabaseClient
  timeZone: string
  subjectId: string
  queueIds: readonly string[]
  baseline: SubjectConfidence[]
}): Promise<OpenedSession> {
  const today = localDay(new Date(), timeZone)

  const { data, error } = await supabase
    .from('study_sessions')
    .select('day, position, baseline')
    .eq('subject_id', subjectId)
    .maybeSingle<SessionRow>()

  if (error) {
    // Degrade to a session that starts now — but say so, loudly enough to find
    // in the deployment's logs, because the learner cannot see this and the
    // symptom they *can* see is indistinguishable from working correctly.
    report('could not read the stored session', error)
    return { resume: null, baseline }
  }

  if (data && resumable(data, today)) {
    const parsed = positionSchema.safeParse(data.position)
    if (parsed.success && worthResuming(parsed.data)) {
      return {
        resume: resumePosition(parsed.data, queueIds),
        baseline: storedBaseline(data.baseline) ?? baseline,
      }
    }
  }

  // Either there is no session, there is one with nothing graded in it yet, or
  // the one there belongs to an earlier day — and all three are overwritten
  // rather than resumed (FR-141). Two branches rather than an
  // upsert, because the row's identity is half-defaulted — `learner_id` comes
  // from the JWT — and naming a conflict target on a column the payload does
  // not carry is a thing to avoid rather than to reason about.
  const session = {
    day: today,
    position: freshPosition(queueIds),
    baseline,
    updated_at: new Date().toISOString(),
  }

  const { error: writeError } = data
    ? await supabase.from('study_sessions').update(session).eq('subject_id', subjectId)
    : await supabase.from('study_sessions').insert({ ...session, subject_id: subjectId })

  if (writeError) report('could not open a session', writeError)

  return { resume: null, baseline }
}

/**
 * Store where the session has got to.
 *
 * An update, never an upsert: the row is created when the session opens, with
 * a baseline the server derived. If there is no row to update the position is
 * simply not stored — the grade it travelled with has already been applied,
 * and the constitution's online-first stance means a lost arrangement is a
 * worse session rather than lost work.
 *
 * Matched on today's day as well as the subject, so a write that arrives after
 * midnight cannot resurrect yesterday's arrangement as this day's session.
 * That is the same rule FR-141 states from the reading side.
 */
export async function writePosition({
  supabase,
  timeZone,
  subjectId,
  position,
}: {
  supabase: SupabaseClient
  timeZone: string
  subjectId: string
  position: StoredPosition
}): Promise<void> {
  const today = localDay(new Date(), timeZone)

  const { error } = await supabase
    .from('study_sessions')
    .update({ position, updated_at: new Date().toISOString() })
    .eq('subject_id', subjectId)
    .eq('day', today)

  if (error) report('could not store the session position', error)
}

/**
 * A session finished, so nothing is left to resume.
 *
 * The row is removed rather than emptied: an absent session and a finished one
 * are the same situation, and keeping a spent arrangement around would mean
 * deciding later which of the two a row represented.
 */
export async function clearSession({
  supabase,
  subjectId,
}: {
  supabase: SupabaseClient
  subjectId: string
}): Promise<void> {
  const { error } = await supabase.from('study_sessions').delete().eq('subject_id', subjectId)

  if (error) report('could not clear the finished session', error)
}

/**
 * Says what went wrong, where a deployment's logs will keep it.
 *
 * `console.error` rather than a thrown error or a learner-facing message: the
 * learner can do nothing about a missing table or a refused policy, and the
 * session in front of them still works. Whoever deployed it can, and this is
 * the only place that knows.
 */
function report(what: string, error: { message: string; code?: string }): void {
  console.error(`study_sessions: ${what} — ${error.message}`, error.code ? `(${error.code})` : '')
}

/** The stored baseline, if it is the shape this version wrote. */
function storedBaseline(value: unknown): SubjectConfidence[] | null {
  if (!Array.isArray(value)) return null

  const baseline: SubjectConfidence[] = []
  for (const entry of value) {
    if (typeof entry !== 'object' || entry === null) return null
    const { subjectId, subject, confident } = entry as Record<string, unknown>
    if (typeof subjectId !== 'string' || typeof subject !== 'string') return null
    if (typeof confident !== 'number') return null
    baseline.push({ subjectId, subject, confident })
  }
  return baseline
}
