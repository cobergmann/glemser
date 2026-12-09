# Implementation Plan: Session resume

**Branch**: `026-session-resume` | **Spec**: [`spec.md`](./spec.md) | **Date**: 2026-12-09

## Summary

One new table holding one row per learner per subject: the day, the arrangement, and the readiness
baseline. The arrangement is written by the request that already carries the grade. The subject page
reads it and hands the runner its opening state instead of the defaults.

No change to FSRS, the exam clamp, pass logic, the minimum lag or the queue.

## Technical Context

**Language**: TypeScript, Next.js 16 App Router, React 19.
**Data**: Supabase Postgres with RLS. One migration.
**Testing**: Vitest for the position logic, a `tests/db` case for the policy, Playwright for resume.

### Five decisions worth stating

**The position rides the grade.** `POST /api/grades` is already a route handler because `sendBeacon`
and `keepalive` fetches are the only requests that survive the page closing, and Server Actions
cannot be reached by either. The position travels in that same payload, so resume adds no request
per card (SC-039) and inherits the beacon for free.

**The client sends a whole snapshot; the server upserts it.** Not a read-modify-write. A complete
position is a few kilobytes for a session of tens of cards, and overwriting it wholesale means two
devices cannot interleave a partial update into nonsense. The last grade written wins, which is
FR-142's conflict rule in its entirety.

**The baseline is written by the server, once, when the session opens.** It never travels through
the browser. This is the one part of the row a learner could otherwise use to overstate their own
progress, and `getSessionSummary`'s own comment names that as the weakness of passing `before`
through the page. Moving it here closes that, which is why FR-143 is worth its own requirement
rather than being folded into FR-139.

**`position` is opaque `jsonb`, following `card_states.fsrs_card`.** The precedent is deliberate
there: a shape the application owns and the database never queries on is kept whole, so changing it
is a migration over a known shape rather than a schema change. The database queries on
`(learner_id, subject_id)` and `day`, and nothing else.

**The pass boundary is derived, not stored.** When the stored index has reached the end of the
stored pass, `decideNextPass` recomputes the boundary from the pass's grades. Storing the decision
as well would be a second copy of something already determined by the grades beside it.

## Shape of the change

| Area       | File                                   | Change                                                                    |
| ---------- | -------------------------------------- | ------------------------------------------------------------------------- |
| Position   | `lib/study/position.ts`                | New. Pure: the shape, its schema, resume against a queue, day comparison. |
| Store      | `lib/review/session-store.ts`          | New. `openSession`, `writePosition`. The only SQL.                        |
| Grades     | `app/api/grades/route.ts`              | Accept an optional `position`; upsert it with the applied grades.          |
| Page       | `app/study/[subjectId]/page.tsx`       | Open or resume the session; pass the opening state down.                  |
| Runner     | `app/study/session.tsx`                | Take an opening position; send the current one with every flush.          |
| Summary    | `lib/actions/getSessionSummary.ts`     | Unchanged signature; the page now sources `before` from the stored row.   |
| Database   | one migration                          | `study_sessions`, its policy, its index.                                  |

## The row

```
study_sessions
  learner_id  uuid    -- with subject_id, the primary key: one live session each (FR-142)
  subject_id  uuid
  day         date    -- the local day it was worked (FR-141)
  position    jsonb   -- pass number, the pass's card ids in order, the index, grades, review ids
  baseline    jsonb   -- readiness when the session opened (FR-143); server-written, once
  updated_at  timestamptz
```

RLS is the same shape as `card_states` and `reviews`: `learner_id = auth.uid()` for both `using`
and `with check`. `day` is compared against the learner's own timezone, which `learnerTimeZone`
already resolves for the queue and the streak.

## Principles touched

**II** — the stack keeps its place while the learner is away; this is the principle the feature
exists for. **III** — untouched: no interval arithmetic, no new deviation from FSRS. **IV** — one
table, one pure module, one store, and no setting. The justification is that FR-032 already
requires resumption and Principle II describes the behaviour; a derived rebuild was evaluated and
rejected because it hands back a different sitting. **V** — the baseline stops travelling through
the browser, so the one tamperable figure on the summary screen stops being tamperable. **VI** — a
learner's session is their own row under RLS, and the deck is untouched.

## What this plan does not do

Offline study, which the constitution forbids: a position lost to a dead connection stays lost and
the grades do not. Resume for the `scheduled` queue, which derives correctly already. Spec 024's
crunch work, which remains specification only.
