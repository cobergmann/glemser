/**
 * The end-of-session figures (FR-043, T056).
 *
 * Pure, like the readiness arithmetic, because these are numbers the learner
 * is asked to believe about work they have just done. Three of them are
 * simple counts; the fourth is a comparison, and the comparison is the one
 * worth testing.
 *
 * "How readiness moved" is a before-and-after, and the before is a snapshot
 * the server took when the session opened. The after is read back at the end.
 * Nothing is stored in between and no figure is accumulated as the session
 * runs: a tally kept on the device would count grades that never reached the
 * database, and the summary would then overstate the session in exactly the
 * way the constitution's fifth principle forbids.
 */

import { Grades } from '@/lib/scheduler/scheduler'

/** A subject's confident count at one moment. */
export type SubjectConfidence = {
  subjectId: string
  subject: string
  confident: number
}

export type ReadinessMovement = {
  subject: string
  confidentBefore: number
  confidentAfter: number
}

/**
 * The share of grades that were Good or Easy, or null when nothing was
 * recorded. Null rather than zero: no reviews is not nought per cent.
 */
export function accuracy(grades: readonly number[]): number | null {
  if (grades.length === 0) return null

  const right = grades.filter((grade) => grade >= Grades.Good).length
  return right / grades.length
}

/**
 * How the subjects this session touched moved, in the order `after` gives —
 * which is the readiness view's order, nearest exam first.
 *
 * Only the subjects touched are reported, and they are reported whether or
 * not they moved: a session where nothing crossed into confident is a real
 * result, and hiding those rows would leave the learner to infer that every
 * subject on the screen improved.
 */
export function readinessMovement(
  before: readonly SubjectConfidence[],
  after: readonly SubjectConfidence[],
  touchedSubjectIds: ReadonlySet<string>,
): ReadinessMovement[] {
  const earlier = new Map(before.map((subject) => [subject.subjectId, subject.confident]))

  return after
    .filter((subject) => touchedSubjectIds.has(subject.subjectId))
    .map((subject) => ({
      subject: subject.subject,
      // A subject absent from the snapshot was not there when the session
      // began, so it had nothing confident in it.
      confidentBefore: earlier.get(subject.subjectId) ?? 0,
      confidentAfter: subject.confident,
    }))
}
