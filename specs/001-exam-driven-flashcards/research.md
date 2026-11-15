# Research: Exam-Driven Flashcards

**Phase 0 output** | **Date**: 2026-11-13 | **Plan**: [plan.md](./plan.md)

Decisions taken before design, with the alternatives that were rejected and why. Versions
were checked against the npm registry on 2026-11-13.

## R1. How exam-date awareness is implemented

**Decision**: construct the `ts-fsrs` scheduler per subject with
`maximumInterval = max(1, daysUntilExam)`.

`DefaultScheduler({ maximumInterval })` caps intervals in days as part of the library's own
scheduling policy, so FSRS itself never produces a date beyond the exam. The clamp is one
argument at one call site, and it is exactly provable: no review can be scheduled past the
exam because no interval longer than the remaining days exists.

**Rejected — clamping FSRS output after the fact** (`due = min(fsrsDue, examDate)`): it makes
the application a second scheduler layered on FSRS, which Principle III forbids. It also
leaves `scheduled_days` disagreeing with the stored due date, which would quietly corrupt
the confidence predicate in FR-023.

**Rejected — raising `desiredRetention` as the exam approaches**: the effect is diffuse,
cannot be explained to the learner in one sentence, and offers no guarantee that any given
card is seen before the exam. It also changes memory-state maths rather than just dates.

**Consequence, accepted**: in the final week before an exam the cap shortens towards one day,
so each card in that subject surfaces roughly once or twice over the week. For the 96
December cards that is on the order of fifteen to thirty reviews a day in the last few days
— which is the intended pre-exam sweep, not a defect.

## R2. Where scheduling runs

**Decision**: server-side only. `lib/scheduler` is imported from Server Actions and route
handlers, never from a client component.

Two devices must agree on one schedule, and `ts-fsrs` v6 requires Node 24, which Vercel
offers for builds and functions (R9). Keeping it server-side gives one authoritative answer
and keeps the Node requirement where Node exists.

**Rejected — computing in the browser and writing the result**: two devices could compute
from stale state and overwrite each other with plausible-looking schedules, and the stored
schedule would no longer be verifiable from the review history.

## R3. FSRS model version

**Decision**: `ts-fsrs` 6.0.0 with `DefaultScheduler()`, which selects FSRS-7 when `version`
is omitted, `desiredRetention: 0.9`, `enableFuzz: false`, default learning steps.

Fuzz is off because it makes the exam clamp non-deterministic and the unit tests
non-reproducible, for a benefit (avoiding review clustering) that is meaningless for one
learner with 144 cards.

**Note**: `DefaultScheduler()` is asynchronous and must be awaited; `review()` returns a new
card and a revlog without mutating its input, so both are persisted (`card_states.fsrs_card`
and `reviews.revlog`).

## R4. How FSRS state is stored

**Decision**: the library's card object as `jsonb`, with `due`, `scheduled_days`, `reps`,
`lapses`, `last_grade`, `last_review` denormalised into columns for querying.

FSRS-7 carries `stability`, `stabilityFast` and `difficulty`, and earlier models carry
different fields. An opaque column means a future model upgrade is a data migration over a
known shape instead of a schema change — Principle VI's "migrations, not resets".

**Rejected — a column per FSRS field**: couples the schema to one model version, and the
application does not query on any of those fields.

**Found during T018**: `ts-fsrs` rejects a card whose `dueAt` and `lastReviewAt` have become
strings, with `Expected valid Date fields` — which is exactly what a round trip through
`jsonb` does to them. Every card is therefore rehydrated by `hydrateFsrsCard` before being
handed back to the library, and there is a test that stores a card as JSON, reloads it and
reviews it. The model version is also pinned explicitly to FSRS-7 rather than left to the
library's default, so the stored card shape is fixed by this application and not by a future
release.

## R5. Streak, readiness and mastery figures

**Decision**: derive them in SQL views over `reviews` and `card_states`.

Principle V forbids overstated progress. A stored counter can drift from the history it
claims to summarise; a view cannot.

**Rejected — maintained counters in a `daily_activity` table**: faster, and irrelevantly so
at this scale (under 100,000 review rows in a year).

## R6. Not losing grades on the Underground

**Decision**: the device holds a queue of `GradeEvent`s with a `clientReviewId` UUID each, and
flushes to `POST /api/grades` on reconnect or page hide. The database's
`unique (learner_id, client_review_id)` makes replay safe.

This is the one deliberate deviation from the constitution's online-first posture, recorded
in the plan's Complexity Tracking. It buys reliability for the named core use case at the
cost of a bounded client queue, and nothing else: the deck is not cached and a session cannot
be started without a connection.

**Rejected — full offline study**: needs deck caching, client-side scheduling and conflict
resolution, which contradicts both the stated constraint and Principle IV.

## R7. What the PWA layer does

**Decision**: a web app manifest, icons and an app-shell service worker, so the application
installs to the home screen and opens without browser chrome (FR-037).

The service worker caches the shell only. Card data, schedules and review history are never
cached, so "installed" never implies "usable offline" — which keeps the honest limitation in
the spec honest.

**Revised 2026-11-15: written by hand, not with Serwist.** The original decision named
Serwist 9.5. Its Next.js integration, `@serwist/next`, is built on `@serwist/webpack-plugin`,
and Next 16 makes Turbopack the default bundler — adopting it would mean building the whole
application with `--webpack` for the sake of a service worker. The alternative, `@serwist/cli`,
brings esbuild and a second build step.

Neither is worth it here, because the requirement is unusual: this worker must cache almost
nothing. What it does cache is expressed as an allow-list of one prefix, `/_next/static/`,
which is content-hashed and holds no learner data. A deny-list would have been one forgotten
pattern away from caching a page of someone's cards, and a cache is per-origin rather than
per-session. Forty lines that can be read in full are a better guarantee of that than a
framework configured to do very little. The `serwist` dependency is removed, since nothing
imports it.

## R8. CSV parsing

**Decision**: Papa Parse 5.7 in header mode, with Zod 4.6 validating each row.

The live deck contains quoted fields with embedded commas, so splitting on commas would
corrupt data. Unknown extra columns are ignored rather than rejected, so an upstream column
addition does not break a Wednesday import.

## R9. Runtime version

**Decision**: pin Node 24 in `package.json` `engines` and in Vercel project settings.

`ts-fsrs` v6 requires Node `>=24.0.0`. Vercel has made Node.js 24 LTS generally available for
builds and functions, selectable as 24.x in project settings or via `engines`; newer docs also
list 26.x. Node 20 is deprecated as of 1 October 2026. Pinning 24 explicitly avoids inheriting
a default that moves.

## R10. Authentication

**Decision**: Supabase Auth via `@supabase/ssr` 0.12 and cookie-based sessions, so Server
Actions and route handlers see the session. Google is the only provider the interface offers.

**Revised 2026-11-15.** Email sign-in is enabled at the service as well. The original
decision disabled it so that FR-034 held at the service and not only in the client; that
stopped being workable once the account holder's Google sign-in required a passkey, which no
automated check can complete. Email is a way in for a test account, not a product feature —
nothing in the interface mentions it. Registration is open, and R2's per-learner RLS is what
makes that acceptable rather than merely survivable.

## R11. How unseen cards enter the queue

**Decision**: a card created by import gets an initial state from `scheduler.newCard()` with
`due` set to its creation time, so it is immediately available. With no new-card cap (FR-019),
all unseen cards are eligible every day, and the ordering rule puts them after due reviews
within their subject (FR-017).

The daily target, not a cap, is what paces the learner: `due_today` plus the share of unseen
cards needed to cover each exam. The learner can always do more; the application never
withholds cards.

## R12. Day boundary

**Decision**: store an IANA timezone per learner; compute every day boundary server-side as
midnight in that timezone.

A laptop in London and a phone in another timezone must agree on what "today" is for due
dates, streak and target. Deriving the boundary from each device's clock would make the streak
depend on which device was used.

## R13. Rendering card text

**Decision**: `react-markdown` 10.1 with `remark-gfm` 4.0 and `rehype-sanitize` 6.0, raw HTML
disabled, no mathematical typesetting.

The deck's mathematics is ASCII (`2^n`, `16^k`, `2^(n-1) - 1`) and reads correctly as prose,
so KaTeX would add a dependency and a rendering mode for no gain (FR-009). Sanitisation stays
even though the learner authors their own CSV, because the import path is the one place
untrusted text could enter.

## R14. TypeScript and ESLint versions

**Decision**: TypeScript 6.0.3 and ESLint 10.15.0.

Found while executing T001, and recorded here because it contradicts this plan's first draft.
TypeScript 7.0.2 is the current release, but `typescript-eslint` 8.72 declares
`typescript: ">=4.8.4 <6.1.0"` and throws on load against TS 7 — which takes `eslint-config-next`
down with it, since that config imports it. Linting is a constitution workflow gate, so the
compiler yields to the linter until `typescript-eslint` ships TS 7 support.

ESLint 10 rather than 9: `eslint-config-next` 16 accepts `eslint >=9.0.0` and exports native
flat configs, so no `FlatCompat` shim is needed, and npm marks the 9.x line deprecated. Verified
by a clean `pnpm lint` run.

**Rejected — keeping TypeScript 7 and dropping `next/typescript`**: would silence the
TypeScript lint rules entirely to keep a version number current.

**Rejected — running TS 6 side by side for the linter only**: two compiler versions in one
project for no benefit the application can feel.

**Revisit** when `typescript-eslint` supports TS 7
([typescript-eslint#10940](https://github.com/typescript-eslint/typescript-eslint/issues/10940)).

## R15. Import logic stays pure

**Decision**: `lib/import/apply.ts` exports `planImport`, which computes what an import would
do — added, skipped, rejected — from the parsed rows and the set of ids already held. It does
not touch the database. The insert belongs to the Server Action in T037.

tasks.md described `apply.ts` as performing the idempotent insert. Written that way it could
only be tested against a live database, while the constitution requires import idempotence to
be proven by a unit test and plan.md requires `lib/` to hold plain functions with no database
imports. Purity satisfies all three: SC-006 is now a test that imports a file, feeds the
resulting ids back in, and asserts the second pass adds nothing.

The `unique (learner_id, external_id)` constraint stays as the guarantee of last resort, so
two concurrent imports cannot defeat it.

## Open question carried from the spec

The exact May 2027 exam dates for COMP0070 Algorithmics and COMP0178 Databases are unknown.
Until they are set, those subjects schedule with no `maximumInterval` and rank after the
December subjects in the queue, which is the correct behaviour and does not block
implementation.
