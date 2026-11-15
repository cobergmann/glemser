/**
 * The stack: how much is cleared, how much lies ahead (FR-024, T043).
 *
 * A physical stack of cards answers this without being asked — you can see
 * the two piles. The constitution's second principle is that the application
 * must do the same, so the proportion is always drawn and never reduced to a
 * bare number. The figures are there too, because "about two thirds" is not
 * what someone three weeks from an exam wants to hear.
 */

export function StackMeter({
  confident,
  total,
  label = 'confident',
}: {
  confident: number
  total: number
  label?: string
}) {
  const remaining = Math.max(0, total - confident)
  const share = total === 0 ? 0 : confident / total

  return (
    <div className="flex flex-col gap-1.5">
      <div
        role="meter"
        aria-valuenow={confident}
        aria-valuemin={0}
        aria-valuemax={total}
        aria-label={`${confident} of ${total} ${label}`}
        className="flex h-2.5 overflow-hidden rounded-full bg-black/10 dark:bg-white/15"
      >
        <div
          className="bg-emerald-600 transition-[width] dark:bg-emerald-500"
          style={{ width: `${share * 100}%` }}
        />
      </div>
      <p className="text-xs opacity-70">
        <span className="font-medium opacity-100">{confident}</span> {label},{' '}
        {/* "remaining", not "to do": a card can be reviewed and still not be
            confident, and calling that outstanding work would be a lie of a
            different kind. */}
        {remaining} remaining
      </p>
    </div>
  )
}
