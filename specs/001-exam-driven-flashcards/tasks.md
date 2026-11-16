# Tasks: Exam-Driven Flashcards

**Input**: Design documents from `/specs/001-exam-driven-flashcards/`

**Prerequisites**: [plan.md](./plan.md), [spec.md](./spec.md), [research.md](./research.md),
[data-model.md](./data-model.md), [contracts/](./contracts/)

**Tests**: Required, not optional. The constitution's workflow rules make tests mandatory for
the exam clamp, queue ordering and import idempotence, and those tests are written before the
code they cover. Other tests are specified where they protect a stated success criterion.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel — different files, no dependency on another incomplete task
- **[Story]**: the user story the task serves, for traceability
- One developer is assumed, so [P] marks "safe to reorder", not "staff it out"

## Path Conventions

Single Next.js application at the repository root, per plan.md: `app/`, `lib/`,
`components/`, `supabase/migrations/`, `tests/{unit,db,e2e}/`.

---

## Phase 1: Setup

**Purpose**: a buildable, deployable, empty application

- [x] T001 Scaffold Next.js 16.4 with TypeScript, App Router and Tailwind 4 at the repository
      root; set `engines.node` to `>=24` in `package.json`
- [x] T002 [P] Add runtime dependencies: `ts-fsrs@6`, `@supabase/supabase-js@2`,
      `@supabase/ssr@0`, `zod@4`, `papaparse@5`, `react-markdown@10`, `remark-gfm@4`,
      `rehype-sanitize@6`. (`serwist@9` was added here and later removed; see R7)
- [x] T003 [P] Configure ESLint and Prettier
- [x] T004 [P] Configure Vitest (`tests/unit`, `tests/db`) and Playwright (`tests/e2e`), with
      `pnpm test` and `pnpm test:e2e` scripts
- [x] T005 [P] Add `.env.example` with `NEXT_PUBLIC_SUPABASE_URL`,
      `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `NEXT_PUBLIC_SITE_URL` and no values
- [x] T006 Create the Supabase project, enable Google as the auth provider the interface
      offers, and `supabase link` the CLI. Email sign-in was later enabled at the service so a
      test account can reach the deployment; see the FR-034 amendment in spec.md
- [x] T007 Create the Vercel project, pin Node 24.x, add the three environment variables

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: schema, auth, and the scheduling and import logic every story depends on.

**⚠️ CRITICAL**: no user story work begins until this phase is complete.

`lib/import/` sits here rather than under User Story 2 because no story can be tested without
cards in the database. User Story 2 delivers the learner-facing import screen on top of it.

### Schema

- [x] T008 Migration `20261113232137_learners_subjects_chapters.sql`: `learner_settings`, `subjects`,
      `chapters`, each with RLS enabled, an `own` policy and the indexes from data-model.md
- [x] T009 Migration `20261113232153_cards.sql`: `import_batches`, `cards` including
      `unique (learner_id, external_id)` and the non-blank checks, with RLS and indexes
- [x] T010 Migration `20261113232155_scheduling.sql`: `card_states`, `reviews` including
      `unique (learner_id, client_review_id)`, with RLS and indexes
- [x] T011 Migration `20261113232157_derived_views.sql`: `card_confidence`, `card_coverage`, `daily_activity`,
      all `with (security_invoker = on)`
- [x] T012 Database test in `tests/db/rls.test.ts`: the `pg_class` query from quickstart.md
      returns zero rows, and a second learner's rows are invisible across all seven tables
- [x] T013 [P] Database test in `tests/db/views.test.ts`: `card_confidence`,
      `card_coverage` and `daily_activity` return the expected values for a seeded fixture,
      including the timezone day boundary

### Auth and shared utilities

- [x] T014 `lib/supabase/client.ts` and `lib/supabase/server.ts` — cookie-based session, no
      service-role key
- [x] T015 Google sign-in: `app/auth/callback/route.ts`, a sign-in screen, and an auth
      boundary that admits nothing else when signed out. **Implemented in
      `lib/auth/session.ts`, not `app/layout.tsx`.** Next 16 is explicit that a layout must
      not be the boundary: layouts do not re-render on client-side navigation, so the session
      goes unchecked on every route change, and a layout does not control whether its child
      segments render — they would still execute and still appear in the RSC payload. The
      check therefore sits next to the data, with `proxy.ts` doing the optimistic redirect and
      the session refresh
- [x] T016 [P] `lib/day.ts` — midnight-in-learner-timezone arithmetic, with unit tests
      covering a timezone change between devices and a BST/GMT transition

### Scheduler core — tests first

- [x] T017 `tests/unit/clamp.test.ts` **before** T018: no exam date (uncapped); exam far away
      (FSRS interval unchanged); exam near (interval capped to days remaining); exam
      tomorrow (one-day floor, never zero or negative); exam passed (uncapped again)
- [x] T018 `lib/scheduler/scheduler.ts` — `DefaultScheduler` per subject with
      `maximumInterval = max(1, daysUntilExam)`, `desiredRetention: 0.9`, `enableFuzz: false`;
      make T017 pass
- [x] T019 `tests/unit/queue.test.ts` **before** T020: subject with nearest future exam first,
      then subjects with no exam date, then examined subjects; within a subject, lapsed, then
      longest overdue, then unseen; suspended cards absent
- [x] T020 `lib/scheduler/queue.ts` — make T019 pass
- [x] T021 `tests/unit/import.test.ts` **before** T022: a row added; a known `external_id`
      skipped; blank question rejected; duplicate id within one file rejected; wrong header
      rejects the whole file; a quoted field containing commas survives intact; re-importing
      the same file changes nothing (SC-006)
- [x] T022 `lib/import/parse.ts` and `lib/import/apply.ts` — Papa Parse in header mode, Zod
      row schema, unknown columns ignored; make T021 pass
- [x] T023 `tests/unit/pace.test.ts` and `lib/scheduler/pace.ts` — `required_pace` and
      `daily_target` per data-model.md, and the `PRACTICAL_DAILY_CEILING` shortfall flag
- [x] T024 Seed command that imports a CSV through `lib/import/` for local development, so
      development data and production data arrive by the same path. The shared orchestration
      is `lib/import/persist.ts`, behind an `ImportStore` port: the seed drives it over a
      direct Postgres connection, and T037 will drive the same code over the learner's
      Supabase client
- [x] T025 Deploy to Vercel and confirm Google sign-in works against the deployed origin

**Checkpoint**: signed-in empty shell, schema protected by RLS, scheduler and import logic
proven by tests. User stories can begin.

---

## Phase 3: User Story 1 - Study what is due, exam first (Priority: P1) 🎯 MVP

**Goal**: one tap from opening the app to grading the most valuable card, with every interval
bounded by the subject's exam date.

**Independent Test**: seed the 144-card CSV, open a session, grade a run of cards, and verify
each next review date is consistent with FSRS for the grade given and never falls after that
card's subject exam date.

- [x] T026 [US1] `tests/e2e/study.spec.ts` covering spec scenarios 1–6: exam-order queue, four
      grade options, clamped interval, Again re-presentation, the all-clear empty state, and a
      grade surviving a mid-session close
- [x] T027 [P] [US1] `components/CardFace.tsx` — question and answer as Markdown with
      `remark-gfm` and `rehype-sanitize`, raw HTML disabled, readable at phone width
- [x] T028 [P] [US1] `components/GradeBar.tsx` — Again, Hard, Good, Easy, fixed to the bottom
      of the viewport so it does not move with answer length (FR-033), keys 1–4 on desktop
- [x] T029 [US1] `lib/actions/getSessionQueue.ts` for `mode: 'scheduled'` — whole queue in one
      request, per the contract
- [x] T030 [US1] `lib/actions/submitGrade.ts` — load state and exam date, build the subject's
      scheduler, `scheduler.review()`, write `card_states` and `reviews` in one transaction,
      return `GradeResult`; idempotent on `clientReviewId`
- [x] T031 [US1] `tests/unit/submitGrade.idempotence.test.ts` — a replayed `clientReviewId`
      returns the stored result and does not advance the card a second time
- [x] T032 [US1] `app/study/page.tsx` — session runner holding the queue client-side,
      re-queueing a card graded Again before the session can end (FR-018)
- [x] T033 [US1] `app/page.tsx` — entry screen: due count, one-tap Study, and the all-clear
      state offering a drill instead of an empty screen
- [x] T034 [US1] Client grade buffer: queue `GradeEvent`s in memory, flush to
      `POST /api/grades` on reconnect and on page hide, show an unobtrusive unsaved indicator
      (FR-031)
- [x] T035 [US1] `app/api/grades/route.ts` — batched flush in `reviewedAt` order, per-event
      results, one failure not rolling back the others; test a sixty-second offline window
      losing no grade (SC-007)

**Checkpoint**: the product works. Everything after this adds visibility, convenience or
motivation.

---

## Phase 4: User Story 2 - Wednesday import (Priority: P2)

**Goal**: the learner uploads each week's CSV and sees what it did, with history untouched.

**Independent Test**: import a file into a deck that already has review history, then import it
again; the card count rises exactly once and no existing schedule or history changes.

- [x] T036 [US2] `tests/e2e/import.spec.ts` — a fresh file adds cards; the same file imported
      twice adds none and reports nothing new; a malformed header is rejected whole
- [x] T037 [US2] `lib/actions/importCsv.ts` — wrap `lib/import/`, write the `import_batches`
      row, return `ImportReport`
- [x] T038 [US2] `app/import/page.tsx` — upload, then the added / skipped / rejected report
      with reasons against ids
- [x] T039 [US2] Prompt for an exam date when an import creates a new subject (FR-021)

---

## Phase 5: User Story 3 - See how ready I am (Priority: P3)

**Goal**: the paper-stack glance, plus the honest pace each exam demands.

**Independent Test**: with a known deck and known exam dates, check the displayed counts, days
remaining and required pace against the stored data by hand.

- [x] T040 [US3] `tests/e2e/readiness.spec.ts` — counts, countdown, required pace, the
      shortfall message, and a subject with no exam date
- [x] T041 [US3] `lib/actions/getReadiness.ts` and `getChapterReadiness.ts` over
      `card_confidence` and `card_coverage`
- [x] T042 [P] [US3] `lib/actions/getForecast.ts` — seven-day review volume (FR-027)
- [x] T043 [P] [US3] `components/StackMeter.tsx` — confident versus remaining as a stack, never
      a bare number (Principle II)
- [x] T044 [P] [US3] `components/ExamCountdown.tsx` — days left, required pace, shortfall
      stated plainly
- [x] T045 [US3] `app/readiness/page.tsx` and `app/readiness/[subjectId]/page.tsx`
- [x] T046 [US3] `app/settings/page.tsx` — exam dates, timezone, suspended and flagged cards

---

## Phase 6: User Story 4 - Same deck on laptop and phone (Priority: P4)

**Goal**: installable on the phone, one deck across devices.

**Independent Test**: grade on one device, open the other, and confirm the schedule, counts and
streak agree.

- [x] T047 [US4] Web app manifest, icons and an app-shell service worker that caches the shell
      only — no card data, no schedules, no history (R7). Written by hand rather than with
      Serwist, which would have forced the build onto webpack; see the R7 revision
- [x] T048 [US4] `tests/e2e/install.spec.ts` — the app resumes signed in from a standalone
      launch
- [x] T049 [US4] Cross-device check: grade on desktop, confirm on a mobile viewport that the
      cards are no longer due and the counts match

---

## Phase 7: User Story 5 - Fast-track a chapter or a subject (Priority: P5)

**Goal**: cram a chapter before an exam without touching the schedule.

**Independent Test**: record a chapter's schedules, drill it, and verify every next review date
and FSRS state is unchanged while the drill appears in history.

- [x] T050 [US5] `tests/unit/drill.test.ts` **before** T051 — a drill grade writes `reviews`
      and leaves `card_states` byte-identical (FR-030)
- [x] T051 [US5] `mode: 'drill'` branches in `getSessionQueue` and `submitGrade`. FR-030 is
      enforced structurally rather than by a flag: a drill hands the store no `state` to
      write, and migration `20261115210000_submit_drill_review.sql` adds a function whose only
      statement is the `reviews` insert, so there is no path from a drill to `card_states`.
      The function also makes the ownership check the RLS policy on `reviews` cannot — that
      policy asks whether the review is the caller's, not whether the card is. Drill scope and
      ordering are `orderDrillQueue` in `lib/scheduler/queue.ts`, beside the due ordering and
      unit-tested with it
- [x] T052 [US5] `app/study/drill/page.tsx` — scope picker for subject, chapter, and
      not-yet-confident only. One route in three states keyed off the query string, built from
      links and a GET form: the scope is then shareable and reloadable, and the screen the
      learner reaches for under exam pressure needs no JavaScript to answer a question
- [x] T053 [US5] `tests/e2e/drill.spec.ts` — the summary labels the run a drill, not scheduled
      review. The schedule assertions compare the whole `card_states` row either side of the
      grade, so a change to any column fails rather than only the few a test thought to name

---

## Phase 8: User Story 6 - Keep me coming back (Priority: P6)

**Goal**: streak, daily target, session summary, chapter mastery. Nothing else.

**Independent Test**: study on consecutive days and watch the streak rise; skip a day and watch
it return to zero.

- [x] T054 [US6] Extend `lib/actions/getEntryState.ts` with streak and daily target from
      `daily_activity`. The streak walk is `lib/activity/streak.ts`, unit-tested apart from
      the query: a run ending yesterday is reported as it stands with `countsToday` false,
      because the day is still in progress — not a freeze, which FR-041 forbids. The target
      is `dailyTarget` over `getReadiness`, so the cards-a-day on the home screen is the same
      arithmetic over the same uncovered cards as the readiness screen, and it is computed
      from the whole day's load (done plus outstanding) rather than only what is left, which
      would make it retreat with every answer
- [x] T055 [P] [US6] `components/TargetRing.tsx` and `components/StreakBadge.tsx`
- [x] T056 [US6] `lib/actions/getSessionSummary.ts` and the end-of-session screen — reviewed,
      accuracy, readiness movement. Reviewed and accuracy are read back from `reviews` rather
      than counted on the device, so a grade still buffered or rejected is absent from the
      summary instead of inflating it; the screen reports those counts separately. The
      contract's `getSessionSummary(clientSessionId)` assumed a stored session id: the action
      takes the session's client review ids and the readiness snapshot the server rendered
      when the session opened. Reconstructing each card's confidence as it stood before the
      session would mean re-deriving the `card_confidence` view's rule in TypeScript, which
      is the one thing lib/readiness refuses to do
- [x] T057 [P] [US6] Chapter mastery marker in the readiness views (FR-044). The per-chapter
      marker is on the subject page; the subject list now says how many of a subject's
      chapters are mastered, from the same tally and one shared `isMastered`
- [x] T058 [US6] `tests/e2e/streak.spec.ts` — increments across consecutive days, resets to
      zero after a missed day, and shows no guilt message when it does. The earlier days are
      written to `reviews`, the history the figure derives from, and today's review is given
      through the interface. It also covers the target ring and the summary, including a
      drill's summary, which claim no movement they cannot account for

---

## Phase 9: Close-out

- [x] T059 `README.md` built from [quickstart.md](./quickstart.md): prerequisites, the three
      environment variables, Google OAuth setup, migrations, scripts, tests, deployment, and
      the stated limitation that there is no offline study. **Required by the constitution's
      workflow rules — not optional, and not deferrable to a later pull request.** The README
      had grown with each phase and already carried the prerequisites, migrations, scripts
      and tests; this task added what was still only a pointer to quickstart.md — the three
      environment variables in full, the Google OAuth steps and the deployment section — and
      removed the line that promised them
- [x] T060 `app/api/export/route.ts` — cards plus full review history as a JSON download, with
      the CSV columns intact (FR-038). The shaping is `lib/export/shape.ts`, so the format is
      asserted against worked examples instead of against a running server: each card opens
      with the five CSV columns under the import's own names, and the unit test feeds the
      result back through `parseCardCsv`. Every read is paged, because a truncated history
      looks exactly like a complete one. Linked from `/settings` — a route with no link to it
      would satisfy FR-038 only for whoever knew the URL. Writing the test for a signed-out
      request found that `proxy.ts` redirected `/api/*` as well as pages, so the download
      would have saved the sign-in screen with a 200 on it; route handlers now answer for
      themselves, which is also what `/api/grades` needed
- [x] T061 CI on pull requests: lint, `pnpm test`, the RLS check from T012, and Playwright.
      `.github/workflows/ci.yml`, in two jobs — the no-Docker gates, and the local Supabase
      stack with `pnpm test:db` and `pnpm test:e2e`. Every step is one of the project's own
      commands rather than a check rewritten in YAML, so CI and a local run cannot drift.
      `pnpm build` is left out: Vercel builds every pull request already
- [x] T062 Constitution re-check against the built application, and an audit of the
      requirement traceability table in plan.md against what shipped. Both are recorded in
      plan.md. The audit counted the requirements rather than trusting the table: 46 in the
      spec with no gaps, 42 in the table, and the four prohibitions named above it. Every
      name the table gives resolves to something in the repository
- [ ] T063 Set the May 2027 exam dates for COMP0070 and COMP0178 once published, closing the
      spec's open clarification. **Still open, and not closeable by this project**: UCL has
      not published the May 2027 timetable. Inventing a plausible date would put a false
      clamp on every card in two subjects, which is precisely what the fifth principle
      forbids. The spec's `[NEEDS CLARIFICATION]` marker therefore stays, and `/settings`
      sets both dates in a minute once they exist — no code change is waiting on it

---

## Dependencies & Execution Order

### Phase dependencies

- **Setup (Phase 1)**: no dependencies
- **Foundational (Phase 2)**: needs Setup; blocks every user story
- **User Story 1 (Phase 3)**: needs Foundational
- **User Stories 2–6 (Phases 4–8)**: need Foundational; independent of one another, and all
  independent of User Story 1 except that they are only worth demonstrating once it works
- **Close-out (Phase 9)**: T059 and T061 need the stories that are being shipped; T060, T062
  and T063 need everything

### Within Foundational

Migrations T008 → T011 are ordered by filename and must land in sequence. T012 and T013 need
T011. The three tests-first pairs (T017/T018, T019/T020, T021/T022) are independent of each
other and of the schema, because `lib/` holds plain functions with no database imports.

### Within each user story

Tests first where marked. Server Actions before the screens that call them. Components can be
built alongside the actions, since they share no files.

### Parallel opportunities

- T002–T005 together, after T001
- T013 alongside T012
- T016 alongside the whole scheduler-core group
- T017/T018, T019/T020 and T021/T022 as three independent streams
- T027 and T028 alongside T029–T031
- T042, T043 and T044 together
- Phases 4 through 8 in any order once Phase 3 is done

---

## Implementation Strategy

### MVP

Phase 1 → Phase 2 → Phase 3, then stop and study for a week with real cards. The two December
exams are the deadline this project exists for, and User Story 1 plus the Phase 2 seed command
is already a working spaced-repetition system with exam-bounded intervals. Everything after it
is visibility and motivation.

### Order after the MVP

Phase 4 (import) next, because the deck must keep up with the course, then Phase 5 (readiness)
and Phase 6 (phone install). Phase 7 (drill) is worth having before mid-December. Phase 8
(motivation) last — it is the least load-bearing and the easiest to over-build.

### Deadline note

This plan is dated 2026-11-13, 31 days before the COMP0066 exam. If Phases 1–3 are not usable
within about a week, the right response is to run the MVP on seeded data and defer Phases 4
onward rather than to arrive in December with a half-finished application and no revision done.

---

## Notes

- [P] means different files and no incomplete dependency
- Commit after each task or logical group
- Any task that adds a feature not traced to a requirement in plan.md's traceability table is
  out of scope under Principle IV — add it to the spec first, or do not build it
- Stop at any checkpoint and validate the story on its own
