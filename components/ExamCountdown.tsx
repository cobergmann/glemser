/**
 * Days left, and what they demand (FR-022, FR-025, FR-026, T044).
 *
 * The shortfall is the reason this component exists. When the arithmetic says
 * the remaining days cannot cover the subject, it says so in a sentence, in
 * the same place as everything else, with the number that makes it true. It is
 * not styled as a warning to be dismissed and not softened into a suggestion:
 * the constitution's fifth principle is that progress is never overstated, and
 * a learner who is behind is better served by knowing it in November.
 */

import { PRACTICAL_DAILY_CEILING } from '@/lib/scheduler/pace'

export type ExamCountdownProps = {
  examDate: string | null
  daysLeft: number | null
  requiredPace: number | null
  shortfall: boolean
  examined: boolean
}

function days(count: number): string {
  return count === 1 ? '1 day' : `${count} days`
}

export function ExamCountdown({
  examDate,
  daysLeft,
  requiredPace,
  shortfall,
  examined,
}: ExamCountdownProps) {
  if (examDate === null) {
    return (
      <p className="text-sm opacity-70" data-testid="no-exam-date">
        No exam date set, so these cards schedule without a limit and queue behind every subject
        that has one.
      </p>
    )
  }

  if (examined) {
    return (
      <p className="text-sm opacity-70" data-testid="examined">
        Examined on {examDate}. These cards no longer compete for queue priority.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <p className="text-sm" data-testid="countdown">
        {daysLeft === 0 ? 'Exam today' : `${days(daysLeft ?? 0)} until the exam`} · {examDate}
      </p>

      {requiredPace !== null && (
        <p className="text-sm opacity-70" data-testid="required-pace">
          {requiredPace === 1 ? '1 card a day' : `${requiredPace} cards a day`} to cover the subject
          in time
        </p>
      )}

      {shortfall && (
        <p className="text-sm text-amber-700 dark:text-amber-500" data-testid="shortfall">
          That is more than {PRACTICAL_DAILY_CEILING} cards a day, which is beyond what the
          remaining days allow. Covering every card before this exam is no longer realistic — the
          queue will put the most valuable ones first.
        </p>
      )}
    </div>
  )
}
