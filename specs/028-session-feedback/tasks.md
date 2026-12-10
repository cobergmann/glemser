# Tasks: The next session learns from the last

**Spec**: [`spec.md`](./spec.md) | **Plan**: [`plan.md`](./plan.md)

## Phase 1 — The criterion, defined once

- [x] **T001** Migration: `card_criterion`, a security-invoker view over `reviews` joined to
      `learner_settings` for the day boundary. `correct_days` counts separate days graded Good or
      Easy after the card's most recent failure; `failed_days` counts separate days graded Again or
      Hard; `at_criterion` is `correct_days >= 3` (FR-145).
- [x] **T002** `tests/db/views.test.ts`: three recalls in one day count once; a failure resets the
      count; a card never failed counts its whole history; `at_criterion` turns at the third day.

## Phase 2 — The stack

- [x] **T003** `tests/unit/queue.test.ts`: the four bands in order; deck order within a band; a
      card at criterion and not due is set aside; one short of criterion is not, due or not; a
      failure returns a card to the first band; the day before the exam sets nothing aside
      (FR-144, FR-146, FR-147).
- [x] **T004** `lib/scheduler/queue.ts`: `subjectStack` returning the ordered cards and the number
      set aside; `STUBBORN_FAILED_DAYS`. Delete `orderDueQueue` and its tests.

## Phase 3 — Wiring

- [x] **T005** `lib/actions/getSessionQueue.ts`: read `card_criterion`, return `{ cards, setAside }`,
      drop `mode: 'scheduled'` and `dueCards`.
- [x] **T006** `lib/actions/getEntryState.ts` + test: per-subject stack sizes from the one card load.
- [x] **T007** `app/study/[subjectId]/page.tsx`: pass the figures through; the subject-learned case
      when the stack is empty but cards remain.
- [x] **T008** `app/study/session.tsx`: the stack line on the opening pass (FR-148).
- [x] **T009** `app/page.tsx`: "in today's stack" in place of "due today".

## Phase 4 — Close out

- [x] **T010** `tests/e2e`: a subject session opens on a failed card and states the set-aside count.
- [x] **T011** README: the session's stack, how a card leaves it, and the removal of the due queue.
- [x] **T012** `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build`.

## Not verified here

T002 and T010 are written but unrun: Docker on this machine could not pull the Supabase images
(`read-only file system`), so neither `pnpm test:db` nor `pnpm test:e2e` could start. The unit
suite, lint, typecheck and build all pass. CI starts its own stack and will run both.
