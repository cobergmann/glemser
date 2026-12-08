# Implementation Plan: Piles

**Branch**: `023-piles` | **Spec**: [`spec.md`](./spec.md) | **Date**: 2026-12-08

## Summary

One session type replaces two. A session is scoped to a subject, runs in passes, and sorts each
card by its grade into cleared or going again. The pile that is going again becomes the next pass.
The session ends when that pile empties or when it is too small to space honestly, and the
remainder is carried.

Most of this is new pure logic plus a changed queue mode. Three things are deletions: the drill
route, the daily target, and the global due queue as the entry point.

## Technical Context

**Language**: TypeScript, Next.js 16 App Router, React 19.
**Scheduler**: FSRS via `ts-fsrs`, unchanged. A pile session is a scheduled session (FR-138), so
`reviewCard()` and the exam clamp are untouched.
**Testing**: Vitest for the pure logic, Playwright for the session flow.

### Four decisions worth stating

**The pass is client-side; the queue arrives whole.** `getSessionQueue` returns the subject's cards
once, as it already does, and `lib/scheduler/piles.ts` decides order, repeats and pass boundaries
in the runner. No request per card, and the pass logic is unit-tested without a browser.

**Minimum lag is 10, and it has one home.** `PASS_MINIMUM_LAG = 10` in `piles.ts`, beside
`PRACTICAL_DAILY_CEILING`'s precedent. Karpicke & Roediger's schedules used lags of one, five and
nine items, with massed at zero; ten clears their largest tested lag. It is a judgement, so it is
a named constant and not a literal.

**Two different small-pass rules, which read as a contradiction and are not.** A _first_ pass over
a subject smaller than the lag is legitimate — a six-card subject is studied by every other card
intervening (FR-131's fallback). A _later_ pass that has shrunk below the lag is the massing trap,
and ends the session instead (FR-132). The distinction is whether the pass is the opening one.

**`mode` keeps its two values in the database.** The check constraint stays
`('scheduled', 'drill')` and the derived views keep filtering on it, so the drill rows already in
`reviews` remain valid and coverage keeps excluding them — Principle VI forbids reaching history
through a reset. Only `submit_drill_review` is dropped, because nothing may call it again.

## Shape of the change

| Area         | File                                                          | Change                                                               |
| ------------ | ------------------------------------------------------------- | -------------------------------------------------------------------- |
| Pass logic   | `lib/scheduler/piles.ts`                                      | New. Pure: pass assembly, lag, pile tallies, stop reason.            |
| Queue        | `lib/scheduler/queue.ts`                                      | `orderDrillQueue` → `orderSubjectQueue`; drops the confident filter. |
| Queue action | `lib/actions/getSessionQueue.ts`                              | `mode: 'drill'` → `mode: 'subject'`.                                 |
| Entry        | `lib/actions/getEntryState.ts`                                | Returns the subject list; `dailyTarget` removed.                     |
| Entry screen | `app/page.tsx`                                                | Subject list, nearest exam first. `TargetRing` gone.                 |
| Session      | `app/study/session.tsx`                                       | Pile bar, pass boundary, end screen.                                 |
| Routes       | `app/study/page.tsx`, `app/study/drill/`                      | Drill route deleted; `/study/[subjectId]`.                           |
| Summary      | `lib/activity/summary.ts`, `lib/actions/getSessionSummary.ts` | Pile figures (FR-135).                                               |
| Nav          | `lib/nav/items.ts`                                            | Drill item removed.                                                  |
| Deleted      | `components/TargetRing.tsx`                                   | With the daily target.                                               |
| Database     | one migration                                                 | Drop `submit_drill_review`. Nothing else.                            |

## Principles touched

**II** — subject-first entry, with the nearest exam one tap away; the pile bar is a stack, not a
percentage. **III** — untouched: no new interval arithmetic. **IV** — a net deletion. **V** — the
summary gains figures a pile session can honestly claim, and the early stop is stated as a method
decision. **VI** — history migrates, never resets.

## What this plan does not do

Spec 024's crunch work: the exam-day rule, triage against a time budget, FSRS steps in hours. A
subject session draws the whole subject, so a subject larger than the sitting is simply a long
session for now, and the triage that would cut it is 024's.
