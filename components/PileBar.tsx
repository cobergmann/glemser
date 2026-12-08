/**
 * The pile bar: the two piles and what is left of the pass (FR-129).
 *
 * This is the one thing a desk full of cards shows without being asked — how
 * big each pile has got — and the feedback whose absence sent a three-hour
 * sitting past with nothing to show for it. Three segments rather than a
 * percentage, because the constitution's second principle asks for a stack or
 * a proportion, and because "68%" is not what the two piles look like.
 *
 * `StackMeter` is not reused here: it draws one quantity against a total, and
 * this draws two against it. Bending it to take a second segment would make
 * the readiness screens read a prop they have no use for.
 */

export function PileBar({
  cleared,
  again,
  total,
}: {
  cleared: number
  again: number
  total: number
}) {
  const share = (count: number) => (total === 0 ? 0 : (count / total) * 100)

  return (
    <div className="flex flex-col gap-1.5">
      <div
        role="meter"
        aria-valuenow={cleared}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={`${cleared} of ${total} cleared, ${again} going again`}
        className="flex h-2.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/15"
      >
        <div
          data-testid="pile-cleared"
          className="bg-emerald-600 transition-[width] dark:bg-emerald-500"
          style={{ width: `${share(cleared)}%` }}
        />
        <div
          data-testid="pile-again"
          className="bg-orange-600 transition-[width] dark:bg-orange-500"
          style={{ width: `${share(again)}%` }}
        />
      </div>
      <p className="flex justify-between text-xs opacity-70">
        <span data-testid="pile-counts">
          <span className="font-medium opacity-100">{cleared}</span> cleared
        </span>
        <span>
          <span className="font-medium opacity-100">{again}</span> going again
        </span>
      </p>
    </div>
  )
}
