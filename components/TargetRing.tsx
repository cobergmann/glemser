/**
 * Today's target, and how much of it is done (FR-042, T055).
 *
 * A ring rather than a number, for the reason the stack is a bar: the
 * proportion is the information, and it should be readable without arithmetic.
 * The figures are beside it, because someone a month from an exam wants the
 * count as well as the shape.
 *
 * It fills to full and stops there. Going over the target draws no further —
 * there is nothing beyond done — but the real count is still printed, so a day
 * of catching up is not quietly rounded down to the target.
 */

const RADIUS = 26
const STROKE = 6
const CIRCUMFERENCE = 2 * Math.PI * RADIUS
const SIZE = (RADIUS + STROKE) * 2

export function TargetRing({ reviewed, target }: { reviewed: number; target: number }) {
  // No cards due and no exam asking for any: there is nothing to aim at, and
  // inventing a target would be inventing work.
  const open = target > 0
  const share = open ? Math.min(1, reviewed / target) : 1

  return (
    <div className="flex items-center gap-3" data-testid="target-ring">
      <svg
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        className="h-16 w-16 shrink-0 -rotate-90"
        role="meter"
        aria-valuenow={reviewed}
        aria-valuemin={0}
        aria-valuemax={open ? target : reviewed}
        aria-label={
          open
            ? `${reviewed} of ${target} cards reviewed today`
            : `${reviewed} cards reviewed today, with no target`
        }
      >
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          strokeWidth={STROKE}
          className="stroke-black/10 dark:stroke-white/15"
        />
        <circle
          cx={SIZE / 2}
          cy={SIZE / 2}
          r={RADIUS}
          fill="none"
          strokeWidth={STROKE}
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - share)}
          className="stroke-emerald-600 transition-[stroke-dashoffset] dark:stroke-emerald-500"
        />
      </svg>

      <div className="flex flex-col gap-0.5">
        <p className="text-sm font-medium" data-testid="target-progress">
          {open ? `${reviewed} of ${target} today` : `${reviewed} reviewed today`}
        </p>
        <p className="text-xs opacity-70">
          {open
            ? 'Today’s cards due, plus the share each exam needs to be covered in time.'
            : 'Nothing due and no exam asking for more, so there is no target today.'}
        </p>
      </div>
    </div>
  )
}
