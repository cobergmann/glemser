# Implementation Plan: Exam-Driven Flashcards

**Branch**: `001-exam-driven-flashcards` | **Date**: 2026-11-13 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `/specs/001-exam-driven-flashcards/spec.md`

## Summary

A single-learner spaced-repetition web application whose scheduler is subordinated to exam
dates. FSRS does the scheduling through `ts-fsrs`; exam awareness is achieved by
constructing the scheduler per subject with `maximumInterval` set to the number of days
remaining until that subject's exam, so no interval FSRS produces can ever land after the
exam. Scheduling runs server-side in Next.js on Vercel against Supabase Postgres, so the
laptop and the phone share one authoritative deck state. Cards enter only by weekly CSV
import, keyed on the CSV's own `id` column, which makes import idempotent.

## Technical Context

**Language/Version**: TypeScript 6.0, Node.js 24 LTS (required by `ts-fsrs` v6, available on
Vercel for builds and functions). TypeScript 7 is released but `typescript-eslint` refuses to
load against it, so the whole toolchain pins to 6.0 — see R14.

**Primary Dependencies**: Next.js 16.4 (App Router), React 19.3, `ts-fsrs` 6.0 (FSRS-7),
`@supabase/supabase-js` 2.119, `@supabase/ssr` 0.12, Tailwind CSS 4.3, Zod 4.6,
Papa Parse 5.7 (CSV), a hand-written manifest and service worker (installability only; see R7)

**Storage**: Supabase Postgres, Row Level Security on every table, SQL migrations under
`supabase/migrations/`. No ORM.

**Testing**: Vitest 5.1 for unit tests (exam clamp, queue ordering, pace arithmetic, import
idempotence, day boundary); Playwright 1.65 for end-to-end (sign-in, due session, import,
readiness view)

**Target Platform**: Vercel, Node 24 runtime. Mobile Safari and Chrome on current iOS and
Android, installable to the home screen. Desktop Chrome and Safari.

**Project Type**: Web application — one Next.js app with server-side scheduling, no separate
backend service.

**Performance Goals**: first card interactive within 2.5 s on a 4G phone; grade submission
round trip p95 under 400 ms; a session fetches its whole queue in one request so that
card-to-card advance is instant and unaffected by latency.

**Constraints**: online-first, with grades buffered client-side across a connectivity drop
and flushed on reconnect (FR-031). Grade controls fixed to the bottom of the viewport
regardless of answer length (FR-033). No new-card cap (FR-019).

**Scale/Scope**: one learner; 144 cards today growing by roughly 35 a week, so under 2,000
cards and under 100,000 review rows within a year. This is small enough that no caching
layer, read replica or background job system is justified.

## Constitution Check

_GATE: passed before Phase 0 research; re-checked after Phase 1 design._

| Principle                            | How this plan satisfies it                                                                                                                                                                                                                                           | Status |
| ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| I. Exam Outcomes First               | Clamp realised as `maximumInterval = max(1, daysUntilExam)` on a per-subject scheduler instance; queue ordered by exam proximity in `lib/scheduler/queue.ts`; required pace computed in `lib/scheduler/pace.ts` and surfaced on the entry screen and readiness view. | PASS   |
| II. A Physical Stack, Not a Database | `app/page.tsx` is the session entry: one tap, no configuration. `StackMeter` renders every count as a proportion. `GradeBar` is thumb-anchored.                                                                                                                      | PASS   |
| III. Evidence-Based Scheduling       | `ts-fsrs` v6 at FSRS-7 defaults. The exam clamp uses the library's own `maximumInterval` policy rather than arithmetic applied to FSRS output, so there is no second scheduler to reason about. Grades map directly onto `Rating.Again/Hard/Good/Easy`.              | PASS   |
| IV. Simplicity and YAGNI             | One app, one database, no ORM, no state-management library, no component library. Mutations are Server Actions; only two route handlers exist, both with a reason (OAuth callback, batched grade flush). No service beyond Vercel and Supabase.                      | PASS   |
| V. Honest Feedback, No Dark Patterns | Readiness and streak figures are derived from stored reviews by SQL view, never stored as a separately maintained score that could flatter. Shortfall is rendered, not suppressed. Motivation limited to the four features in the spec.                              | PASS   |
| VI. Data In, Data Out                | Import keyed on `cards.external_id` unique per learner, so re-import is a no-op. FSRS state stored as `jsonb` so an FSRS model upgrade is a migration, not a history reset. `/api/export` returns cards plus full review history.                                    | PASS   |
| Workflow: spec first                 | `spec.md` committed before this plan; no implementation code exists yet.                                                                                                                                                                                             | PASS   |
| Workflow: docs in same PR            | The implementation PR must create `README.md` covering the environment variables and setup steps listed in [quickstart.md](./quickstart.md). Tracked as a task, not left to memory.                                                                                  | PASS   |
| Workflow: RLS everywhere             | Every table in [data-model.md](./data-model.md) carries a `learner_id` and an RLS policy in the same migration file as the table.                                                                                                                                    | PASS   |
| Workflow: scheduler tests first      | Phase order below puts `lib/scheduler` unit tests ahead of UI work.                                                                                                                                                                                                  | PASS   |

No principle is violated. One deliberate deviation from the constitution's "online-first"
posture is recorded under Complexity Tracking.

## Project Structure

### Documentation (this feature)

```text
specs/001-exam-driven-flashcards/
├── spec.md              # Feature specification
├── plan.md              # This file
├── research.md          # Phase 0 decisions and rejected alternatives
├── data-model.md        # Phase 1 schema, RLS, indexes
├── quickstart.md        # Phase 1 setup and deployment
├── contracts/
│   ├── csv-import.md    # The fixed CSV contract
│   └── server-actions.md# Operation signatures
└── tasks.md             # Phase 2 output — not created by this plan
```

### Source Code (repository root)

```text
app/
├── layout.tsx                   # shell, PWA manifest link, auth boundary
├── page.tsx                     # entry: due count, target ring, one-tap Study
├── study/
│   ├── page.tsx                 # scheduled-review session runner
│   └── drill/page.tsx           # subject/chapter drill (no rescheduling)
├── readiness/
│   ├── page.tsx                 # per-subject stacks, countdowns, required pace
│   └── [subjectId]/page.tsx     # chapter-level stacks and mastery
├── import/page.tsx              # weekly CSV upload and result report
├── settings/page.tsx            # exam dates, timezone, export, suspended cards
├── auth/callback/route.ts       # Supabase OAuth code exchange
└── api/
    ├── grades/route.ts          # batched grade flush, idempotent per client id
    └── export/route.ts          # cards + full review history download

lib/
├── scheduler/
│   ├── scheduler.ts             # ts-fsrs wrapper; per-subject maximumInterval
│   ├── queue.ts                 # due-queue assembly and ordering
│   └── pace.ts                  # required cards/day, readiness, shortfall
├── import/
│   ├── parse.ts                 # Papa Parse + Zod row validation
│   └── apply.ts                 # idempotent insert, batch reporting
├── supabase/
│   ├── client.ts                # browser client
│   └── server.ts                # server client (cookie session; no service-role key)
├── day.ts                       # midnight-in-learner-timezone arithmetic
└── actions/                     # Server Actions (see contracts/server-actions.md)

components/
├── CardFace.tsx                 # question/answer, Markdown + inline code
├── GradeBar.tsx                 # four FSRS grades, thumb-anchored
├── StackMeter.tsx               # confident vs remaining, as a stack
├── TargetRing.tsx               # daily target progress
├── StreakBadge.tsx              # consecutive days
└── ExamCountdown.tsx            # days remaining, required pace, shortfall

supabase/
└── migrations/                  # table + RLS policy + index per file

tests/
├── unit/                        # scheduler, pace, import, day boundary
├── db/                          # RLS coverage and the derived views (confidence, coverage)
└── e2e/                         # Playwright journeys per user story
```

**Structure Decision**: a single Next.js application at the repository root. The learner's
device never computes a schedule: `lib/scheduler` is imported only from Server Actions and
route handlers, which keeps one authoritative answer for both devices and keeps the Node 24
requirement of `ts-fsrs` on the server. `lib/` holds the scheduling and import logic as
plain functions with no framework or database imports, so the unit tests the constitution
requires can exercise them directly.

## Implementation Phases

Ordered so that the scheduler is correct before anything renders it, and so that each user
story from the spec lands as a usable slice.

1. **Foundation** — Next.js app, Supabase project, migrations with RLS, Google sign-in,
   deploy to Vercel on Node 24. Delivers a signed-in empty shell.
2. **Scheduler core (tests first)** — `lib/scheduler` and `lib/import` with Vitest covering
   the exam clamp, queue order, pace arithmetic, the day boundary and import idempotence,
   plus database tests for the derived views and RLS. The "confident" and "covered"
   predicates are defined once, in SQL, so they are tested there rather than duplicated in
   TypeScript. No UI.
3. **User Story 1 (P1)** — due session, four-grade bar, immediate per-grade persistence,
   same-session re-presentation of Again.
4. **User Story 2 (P2)** — CSV import screen and batch report.
5. **User Story 3 (P3)** — readiness view: stacks, countdowns, required pace, shortfall,
   seven-day forecast.
6. **User Story 4 (P4)** — PWA manifest and installability, cross-device verification.
7. **User Story 5 (P5)** — drill mode with scheduling untouched.
8. **User Story 6 (P6)** — streak, target ring, session summary, chapter mastery.
9. **Close-out** — `README.md`, export endpoint, constitution re-check.

Foundation and Scheduler core are prerequisites for everything. Stories 2 through 6 are
independent of one another and can land in any order after Story 1.

## Requirement Traceability

Every functional requirement in the spec has a home in this design. Requirements phrased as
prohibitions (FR-007, FR-041, FR-045, FR-046) are satisfied by the absence of a surface: there
is no authoring screen, no streak-recovery path, no notification permission request and no
points system anywhere in the structure above.

| Requirements            | Satisfied by                                                                                    |
| ----------------------- | ----------------------------------------------------------------------------------------------- |
| FR-001 – FR-006, FR-010 | [contracts/csv-import.md](./contracts/csv-import.md); `lib/import/`                             |
| FR-002                  | `cards.external_id` with `unique (learner_id, external_id)` in [data-model.md](./data-model.md) |
| FR-008                  | `setCardFlags`; `cards.suspended`, `cards.flagged`                                              |
| FR-009, FR-033          | `components/CardFace.tsx`, `components/GradeBar.tsx`; R13                                       |
| FR-011 – FR-014         | `lib/scheduler/scheduler.ts`; `card_states`, `reviews`; R3, R4                                  |
| FR-015, FR-020          | `maximumInterval = max(1, daysUntilExam)` per subject; R1                                       |
| FR-016, FR-017          | `lib/scheduler/queue.ts`; `getSessionQueue` ordering rules                                      |
| FR-018                  | `GradeResult.repeatInSession`                                                                   |
| FR-019                  | No cap anywhere; R11                                                                            |
| FR-021, FR-022          | `setExamDate`, `SubjectReadiness`; `subjects.exam_date`                                         |
| FR-023, FR-024, FR-044  | `card_confidence` view, `getChapterReadiness`, `components/StackMeter.tsx`                      |
| FR-025, FR-026          | `lib/scheduler/pace.ts`; required-pace formula and `PRACTICAL_DAILY_CEILING`                    |
| FR-027                  | `getForecast`                                                                                   |
| FR-028                  | `app/page.tsx` entry screen                                                                     |
| FR-029, FR-030          | `app/study/drill/`; `submitGrade` writes no `card_states` row in drill mode                     |
| FR-031                  | Client grade buffer, `POST /api/grades`, `client_review_id`; R6                                 |
| FR-032                  | Queue derived from `due` on every call, so resume needs no stored session                       |
| FR-034 – FR-036         | Supabase Auth (Google in the interface; see the FR-034 amendment), RLS on all tables; R2, R10   |
| FR-037                  | Web app manifest and hand-written shell service worker; R7                                      |
| FR-038                  | `GET /api/export`                                                                               |
| FR-039                  | `learner_settings.timezone`, `lib/day.ts`, `daily_activity` view; R12                           |
| FR-040, FR-042          | `daily_activity` view, `getEntryState`, `TargetRing`, `StreakBadge`                             |
| FR-043                  | `getSessionSummary`                                                                             |

## Complexity Tracking

| Violation                                                                                       | Why Needed                                                                                                                                                                                            | Simpler Alternative Rejected Because                                                                                                                                                                                                                                                                                                                                                                                                                   |
| ----------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Client-side grade buffer with idempotency keys, against the constitution's online-first posture | Spec FR-031 and SC-007. The named core use case is studying on the Underground, where the connection drops mid-session; losing a grade loses real work and corrupts the schedule's view of that card. | Failing the grade and asking the learner to retry was rejected because it makes the primary use case unreliable. Full offline study was rejected as a much larger deviation: it needs deck caching, local scheduling and conflict resolution, which Principle IV and the stated constraints exclude. The buffer is bounded — it holds grades for the current session only, and flushes to `/api/grades`, where a `client_review_id` makes replay safe. |
