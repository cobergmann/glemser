# Tasks: Piles

**Branch**: `023-piles` | **Plan**: [`plan.md`](./plan.md)

Scheduler tests come before scheduler implementations, as the constitution requires.

## Phase 1 — the pass, pure and tested

- [ ] **T001** `tests/unit/piles.test.ts`: minimum lag honoured; a first pass smaller than the lag
      uses every other card; a later pass below the lag stops the session; pile tallies; stop
      reason is `cleared` or `too-few`; carry-over equals the cards still going again.
- [ ] **T002** `lib/scheduler/piles.ts`: `PASS_MINIMUM_LAG`, `nextPass`, `sortByGrade`,
      `passTally`, `stopReason`. Pure, no dates, no I/O.

## Phase 2 — the queue

- [ ] **T003** `tests/unit/queue.test.ts`: rename the drill cases to subject cases; a subject queue
      is every unsuspended card in the subject in deck order; the confident filter is gone.
- [ ] **T004** `lib/scheduler/queue.ts`: `orderDrillQueue` → `orderSubjectQueue`, dropping
      `notConfidentOnly` and `DrillScope`.
- [ ] **T005** `lib/actions/getSessionQueue.ts`: `mode: 'subject'`; delete `drillCards` and
      `confidentCardIds`.

## Phase 3 — the session

- [ ] **T006** `lib/review/submit.ts`: `SessionMode` loses `'drill'`. A pile grade is a scheduled
      review, so `standing` is always replaced.
- [ ] **T007** `lib/activity/summary.ts` + test: `passTally` reporting — passes, cleared, carried.
- [ ] **T008** `lib/actions/getSessionSummary.ts`: accept the pass figures; drop the drill branch.
- [ ] **T009** `app/study/session.tsx`: pile bar, per-pass counts, pass-boundary screen, end screen
      with its stated reason.
- [ ] **T010** `app/study/[subjectId]/page.tsx`: the session route. Delete `app/study/page.tsx`
      and `app/study/drill/`.

## Phase 4 — entry and deletions

- [ ] **T011** `lib/actions/getEntryState.ts` + test: subject list with cleared counts, nearest
      exam first; `dailyTarget` and `reviewedToday` removed.
- [ ] **T012** `app/page.tsx`: subject list. Delete `components/TargetRing.tsx`.
- [ ] **T013** `lib/nav/items.ts` + test: drop the Drill item.
- [ ] **T014** Migration: drop `submit_drill_review`. Leave the `mode` check and every existing row.

## Phase 5 — close out

- [ ] **T015** `tests/e2e`: a session sorts, shows a pass boundary, and stops with a reason.
- [ ] **T016** Spec 001: mark FR-028 amended, FR-029, FR-030 and FR-042 retired, FR-043 extended.
- [ ] **T017** README: the session, the entry screen, and the removal of drill and the daily target.
- [ ] **T018** `pnpm lint`, `pnpm test`, `pnpm build`.
