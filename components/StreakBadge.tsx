/**
 * The streak (FR-040, FR-041, FR-046, T055).
 *
 * A count of consecutive days studied and a line saying where today stands.
 * Nothing else: no flame, no freeze to buy, no best-ever to fall short of.
 *
 * What it must not do is reproach anyone. FR-046 rules out guilt messaging,
 * so a streak of zero is stated as a fact with the way back beside it, and a
 * run that has not yet been extended today says so plainly rather than
 * warning that it is about to be lost.
 */

export function StreakBadge({
  days,
  countsToday,
}: {
  days: number
  /** A scheduled review has landed today, so today is in the count. */
  countsToday: boolean
}) {
  return (
    <div className="flex flex-col gap-0.5" data-testid="streak">
      <p className="text-sm font-medium">
        {days === 0 ? 'No streak' : days === 1 ? '1 day streak' : `${days} day streak`}
      </p>
      <p className="text-xs opacity-70">
        {days === 0
          ? 'A scheduled review today starts one.'
          : countsToday
            ? 'Today is counted.'
            : 'Today is not counted yet.'}
      </p>
    </div>
  )
}
