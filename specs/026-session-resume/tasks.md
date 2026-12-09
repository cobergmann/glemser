# Tasks: Session resume

**Branch**: `026-session-resume` | **Plan**: [`plan.md`](./plan.md)

Tests before implementations for the position logic, as the constitution requires of scheduling.

## Phase 1 — the position, pure and tested

- [ ] **T001** `tests/unit/position.test.ts`: a fresh position over a queue; resume returns the
      stored card, pass number and pile counts; an id no longer in the queue drops and the pass
      shortens; an index past the end derives the pass boundary; a stored day that is not today is
      refused; the schema rejects a malformed position.
- [ ] **T002** `lib/study/position.ts`: the `Position` shape, its zod schema, `freshPosition`,
      `resumePosition`, and the day check. Pure — no dates from the clock, no I/O.

## Phase 2 — the row

- [ ] **T003** Migration `study_sessions`: the table, `learner_id = auth.uid()` policy for both
      `using` and `with check`, and the primary key on `(learner_id, subject_id)`.
- [ ] **T004** `tests/db`: a learner reads and writes only their own session row, and cannot see
      another learner's.
- [ ] **T005** `lib/review/session-store.ts`: `openSession` (resume today's row, or create one with
      a server-derived baseline) and `writePosition` (upsert, position only).

## Phase 3 — the write path

- [ ] **T006** `app/api/grades/route.ts`: accept an optional validated `position` beside `events`
      and upsert it after the grades are applied. A malformed position must not fail the grades.
- [ ] **T007** `app/study/session.tsx`: send the current position with every flush and with the
      `pagehide` beacon.

## Phase 4 — the read path

- [ ] **T008** `app/study/[subjectId]/page.tsx`: open or resume, and pass the opening position and
      the stored baseline to the runner.
- [ ] **T009** `app/study/session.tsx`: take an opening position, seed the pass, pass number, index,
      pass grades and review ids from it, and derive the boundary when the pass is complete.

## Phase 5 — close out

- [ ] **T010** `tests/e2e/resume.spec.ts`: grade part of a subject, reload, and land on the same
      card with the same pile counts; a session from an earlier day starts fresh.
- [ ] **T011** Spec 001: mark FR-032 amended for the subject session, and note the contract change.
- [ ] **T012** README: the session survives a reload, what is kept, and what a new day does.
- [ ] **T013** `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, `pnpm test`, `pnpm build`.
