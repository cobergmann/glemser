'use client'

/**
 * The four grades (FR-012).
 *
 * Fixed to the bottom of the viewport so the buttons do not move with the
 * length of the answer (FR-033): a long answer must not push Easy under the
 * thumb that was reaching for Again. Keys 1–4 do the same thing on a desktop,
 * where the session is a keyboard loop rather than a thumb loop.
 *
 * The bar spans the viewport but its buttons do not: they sit in the same
 * `max-w-xl` column as the card and the navigation bar, so on a desktop the
 * four of them stay under the card rather than stretching to the window.
 */

import { useEffect } from 'react'
import { Grades, type Grade } from '@/lib/scheduler/scheduler'

const OPTIONS: { grade: Grade; label: string; key: string }[] = [
  { grade: Grades.Again, label: 'Again', key: '1' },
  { grade: Grades.Hard, label: 'Hard', key: '2' },
  { grade: Grades.Good, label: 'Good', key: '3' },
  { grade: Grades.Easy, label: 'Easy', key: '4' },
]

export function GradeBar({
  onGrade,
  disabled = false,
}: {
  onGrade: (grade: Grade) => void
  disabled?: boolean
}) {
  useEffect(() => {
    if (disabled) return

    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const option = OPTIONS.find((candidate) => candidate.key === event.key)
      if (!option) return
      event.preventDefault()
      onGrade(option.grade)
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onGrade, disabled])

  return (
    <div
      role="group"
      aria-label="Grade this card"
      className="fixed inset-x-0 bottom-0 border-t border-black/10 bg-white pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] dark:border-white/15 dark:bg-neutral-950"
    >
      <div className="mx-auto grid w-full max-w-xl grid-cols-4 gap-2 px-4">
        {OPTIONS.map((option) => (
          <button
            key={option.grade}
            type="button"
            disabled={disabled}
            onClick={() => onGrade(option.grade)}
            className="min-h-12 rounded-lg border border-black/15 text-sm font-medium disabled:opacity-40 dark:border-white/20"
          >
            {option.label}
            <span aria-hidden className="ml-1 hidden opacity-40 sm:inline">
              {option.key}
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}
