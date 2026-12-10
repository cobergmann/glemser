# Implementation Plan: The next session learns from the last

**Branch**: `028-session-feedback` | **Spec**: [`spec.md`](./spec.md) | **Date**: 2026-12-10

## Summary

One view defining criterion, one comparator in `lib/scheduler/queue.ts`, and the two call sites
that need the figure it produces. No change to FSRS, the exam clamp, the piles, the minimum lag or
the stored session.

The data the ordering needs is already in `orderSubjectQueue`: `dueAt`, `lastGrade` and the FSRS
state arrive on every `SubjectCard` and are discarded by the comparator. This change adds two more
signals, reads all of them, and deletes the queue the entry screen no longer needs.

## Technical Context

**Language**: TypeScript, Next.js 16 App Router, React 19.
**Data**: Supabase Postgres with RLS. One migration, adding a view and no table.
**Testing**: Vitest for the ordering and the set-aside rule, `tests/db` for the view, Playwright
for the stated figure.

### Three judgement calls, each in one place

**Three days for criterion (`CRITERION_DAYS`, in SQL).** Rawson et al. (2018) ran three correct
recalls and compared massing them against spreading them: 26% against 68% at a week. Three is their
number, not a round one chosen here. Counting resets after a failure because a card that has just
been missed has not banked three spaced recalls of its current state.

**Three separate failed days for the last band (`STUBBORN_FAILED_DAYS`, in `queue.ts`).** A
judgement, named and placed beside `PASS_MINIMUM_LAG` for the same reason that one is. It counts
separate days rather than lapses: the piles re-present a failed card within a sitting, so a lifetime
lapse count would banish a card failed three times in one evening, which is the opposite of what
FR-144 intends.

**The day before the exam holds nothing back.** Principle I: a feature that improves long-term
retention at the cost of exam-day coverage loses. The last full day is a complete pass over the
subject, and the criterion resumes afterwards with no special case.

### Why the criterion lives in SQL

`card_confidence` and `card_coverage` are the precedent and their comments say why: a second
definition in TypeScript drifts from the first and both look right. `card_criterion` joins them.
The timezone grouping is `daily_activity`'s, so "a separate day" means the same thing in both.

## Shape of the change

| Area      | File                                               | Change                                                                                   |
| --------- | -------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| View      | `supabase/migrations/*_card_criterion.sql`         | New. `correct_days` since the last failure, `failed_days`, `at_criterion`.               |
| Ordering  | `lib/scheduler/queue.ts`                           | `subjectStack`: bands, set-aside, the full-pass day. `orderDueQueue` deleted.            |
| Queue     | `lib/actions/getSessionQueue.ts`                   | Reads `card_criterion`; returns `{ cards, setAside }`. `mode: 'scheduled'` deleted.      |
| Entry     | `lib/actions/getEntryState.ts`                     | Per-subject stack sizes from one load, replacing the due count.                          |
| Screens   | `app/page.tsx`, `app/study/[subjectId]/page.tsx`   | "in today's stack" instead of "due today"; the set-aside line; the learned-subject case. |
| Runner    | `app/study/session.tsx`                            | States the stack and what was set aside, on the opening pass.                            |

## Testing

Scheduler tests before implementation, as the constitution requires: `tests/unit/queue.test.ts`
gains the four bands, the set-aside rule, the failure reset and the eve-of-exam full pass.
`tests/db/views.test.ts` gains `card_criterion`, including three recalls in one day counting once
and a failure resetting the count.

## Risks

**The stack could be much smaller than the learner expects on the first day this ships**, because
cards with three correct days banked long ago qualify at once. That is the rule working, and
FR-148's stated count is what keeps it from reading as cards gone missing. The eve-of-exam full
pass (FR-147) bounds the worst case.

**Deleting `orderDueQueue` removes the only cross-subject ordering.** Principle I's "nearest exam
first" is still served, by the entry screen's subject order, which `getReadiness` already decides.
The deleted queue had no screen left to order.
