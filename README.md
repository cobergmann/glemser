# Glemser

Exam-driven spaced repetition for flashcards. FSRS does the scheduling, but no review is ever
scheduled after the exam it is preparing for.

Built spec-first. The specification, plan and task breakdown live in
[`specs/001-exam-driven-flashcards/`](specs/001-exam-driven-flashcards/), and the project's
governing principles are in [`.specify/memory/constitution.md`](.specify/memory/constitution.md).
Read the spec before changing behaviour.

## Current state

Phases 1 to 8 of nine are complete, which means the application works: a signed-in learner
opens it, sees what is due, and grades cards whose next review never falls after that
subject's exam. The schema and its RLS policies, the scheduler core, the CSV import and the
`pnpm seed` command are in place. The deployment at <https://glemser.vercel.app> serves the
sign-in screen and its database now holds the full schema, but no signed-in session has been run
against it — treat the hosted side as unverified rather than confirmed.

Grades are buffered on the device and flushed in the background, so a session continues
through a tunnel and nothing is lost when the page is closed. The weekly CSV is imported from
`/import`, which reports every row as added, skipped or rejected and asks for an exam date for
any subject it has just created.

`/readiness` shows the stack per subject and per chapter, the countdown to each exam, the
cards-a-day that exam demands, and a seven-day forecast. A pace beyond reach is stated plainly
rather than softened.

`/settings` holds the exam dates, the timezone and the cards that have been suspended or
flagged, so a date can be set, changed or cleared at any time and a suspended card has a way
back into the queue. The application installs to a phone home screen and opens without browser
chrome.

`/study/drill` is the cram path: pick a subject, then the whole subject or one chapter, and
optionally only the cards that are not yet confident. Every card in the scope is offered
whether or not it is due, and a drill changes no schedule at all — it is written to review
history and nothing else, so cramming before an exam cannot corrupt the spacing that follows
it. Drills are also counted separately from scheduled review, so they do not feed the streak.

The home screen carries the whole motivation layer: a ring for the day's target, a streak of
consecutive days studied, and nothing else. Finishing a session shows what it came to —
grades recorded, how many were recalled, and how each subject's confident count moved.

What is not there yet: the close-out — the JSON export of cards and history, continuous
integration on pull requests, and the constitution re-check. The next task is T059 in
[`tasks.md`](specs/001-exam-driven-flashcards/tasks.md).

### The auth boundary

`requireLearner()` in [`lib/auth/session.ts`](lib/auth/session.ts) is the boundary, and every
page or action that reads learner data must call it. It is deliberately **not** in
`app/layout.tsx`: Next 16 does not re-render layouts on client-side navigation, so the session
would go unchecked on every route change, and a layout cannot stop its child segments from
running or keep their data out of the RSC payload. `proxy.ts` redirects signed-out requests
before a page renders, but that is an optimistic check and a session refresh — not the
boundary. Next's own guidance is that proxy must not be used as an authorization solution.

## Prerequisites

- Node.js 24, as recorded in `.nvmrc`. `ts-fsrs` v6 needs 24 or newer, and the Vercel project
  runs 24.x, so development matches production.
- pnpm 10.

The Supabase CLI is a pinned dev dependency, so `pnpm install` brings it. Run it as
`pnpm supabase …` — do not install it globally, and do not reach for `npm install` in this
repository.

## Setup

```bash
pnpm install
pnpm dev
```

The application runs at `http://localhost:3000`.

### Database

`supabase/config.toml` is committed, so a fresh checkout authenticates and links. Run each on
its own — the CLI rejects two commands pasted on one line:

```bash
pnpm supabase login
```

```bash
pnpm supabase link --project-ref <project-ref>
```

```bash
pnpm supabase db push --remote
```

`db push` applies the migrations in `supabase/migrations/`, but **only to the local stack unless
`--remote` is given**. Without the flag the CLI targets `127.0.0.1:54322` and reports "up to date"
while the linked project stays untouched — which is how this project's hosted database sat empty
through six migrations without anyone noticing. `pnpm supabase migration list --remote` shows what
the linked project actually has, and is worth running before and after a push.

Copy `.env.example` to `.env.local` and fill in all three values before running the app — the
Supabase clients in `lib/supabase/` read them and throw a named error if one is missing.
[`quickstart.md`](specs/001-exam-driven-flashcards/quickstart.md) documents the Supabase project
and Google OAuth client they come from. There is deliberately no service-role key: every
operation runs as the signed-in learner so that Row Level Security is the single enforcement
point.

## Scripts

| Script              | What it does                                                              |
| ------------------- | ------------------------------------------------------------------------- |
| `pnpm dev`          | Development server                                                        |
| `pnpm build`        | Production build                                                          |
| `pnpm start`        | Serve a production build                                                  |
| `pnpm lint`         | ESLint                                                                    |
| `pnpm typecheck`    | `tsc --noEmit`                                                            |
| `pnpm format`       | Rewrite files with Prettier                                               |
| `pnpm format:check` | Check formatting without writing                                          |
| `pnpm test`         | Unit tests (Vitest, `tests/unit`)                                         |
| `pnpm test:watch`   | Unit tests in watch mode                                                  |
| `pnpm test:db`      | Database tests (Vitest, `tests/db`) — needs the local stack; see below    |
| `pnpm test:e2e`     | End-to-end tests (Playwright, desktop and mobile) — needs the local stack |
| `pnpm seed`         | Import a CSV into the local database for development                      |

`pnpm test:e2e` needs browsers once:

```bash
pnpm exec playwright install chromium
```

### Seeding local data

An empty database makes for a dull development session, so `pnpm seed` imports a CSV into the
local stack:

```bash
pnpm seed
```

```bash
pnpm seed --file path/to/cards.csv --email me@example.test
```

It defaults to the deck committed at the repository root. Cards arrive through `lib/import/`,
the same code the upload screen uses, so development data and production data cannot diverge
in how they were created — and because that path is idempotent, running the command twice adds
nothing the second time. The seed writes as the learner, with the `authenticated` role and the
JWT claims PostgREST would set, so RLS applies to it exactly as it applies to the application:
a policy mistake fails the seed rather than passing unnoticed.

It refuses any database that is not on this machine. Development cards written into a real deck
are not something you can tidy up afterwards.

There is no TypeScript runner in the dependencies, so the command runs under plain Node with a
small resolver at [`scripts/ts-alias.mjs`](scripts/ts-alias.mjs) that teaches it the `@/…`
alias. A runner such as `vite-node` or `tsx` would replace it.

### Database tests

`pnpm test:db` runs against the **local** Supabase stack, never the hosted project, so it can
create and destroy learners freely. Only Postgres is needed — the tests insert into
`auth.users` by SQL — so every other service is excluded, which keeps the image pull to about
a gigabyte:

```bash
pnpm supabase start -x gotrue,realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
```

```bash
pnpm test:db
```

```bash
pnpm supabase stop
```

Two things to know. `supabase start` applies the migrations itself, so running
`supabase db reset` straight afterwards can race with it and fail with "relation already
exists"; wait for `start` to finish, and only reset when you actually want the database
rebuilt. And `db reset` ignores the exclusion list, pulling every service image — several
gigabytes — so avoid it unless you have the disk to spare.

The tests exercise RLS the way Supabase enforces it: switching to the `authenticated` role
and setting the JWT claims PostgREST would set. They assert that no table in `public` is left
without RLS, that every view is `security_invoker`, and that two learners cannot see each
other's rows.

### End-to-end tests

`pnpm test:e2e` needs the API and auth services too, not just Postgres, so the exclusion list
above is not enough for it:

```bash
pnpm supabase start
```

The suite serves the application itself on port 3100, with the local Supabase URL and key in
the dev server's environment, and never reuses a server that is already running. Both are
deliberate: `process.env` comes first in Next's environment load order, so `.env.local` cannot
put the hosted project back, and a `pnpm dev` already pointed at the hosted project cannot be
adopted by a test run that is about to write data. `tests/e2e/helpers/local-stack.ts` refuses
to run at all against a non-local host.

The suite signs in through `@supabase/ssr` against the local stack and copies the cookies it
writes into the browser context, so the session is exactly the one the application would have
issued and the cookie format is the library's rather than a fixture's. It does this because
the sign-in screen offers only Google and Playwright cannot drive Google — and it does it
against the local stack because these tests write data, which is a reason that stands however
the hosted project's providers are configured.

### What "confident" means

`card_confidence` and `card_coverage` are SQL views, and they are the only definitions of
confident and covered in the project — [`lib/readiness/compute.ts`](lib/readiness/compute.ts)
reads them rather than re-deriving them, so the two cannot drift apart.

Two rules there are easy to get backwards, and both come from the spec. A suspended card still
counts as **not confident** and stays in the subject's total (FR-008); it is left out of the
**pace** denominator, because a card the learner has set aside is not work the exam demands.

### What the streak and the target count

The streak is consecutive days with at least one **scheduled** review, counted at midnight in
the learner's own timezone. Drills are excluded — `daily_activity` counts them separately —
so cramming cannot sustain the habit the number is about. There are no freezes, rest days or
repairs (FR-041): a missed day ends the run, and the screen says so without reproaching
anyone, which FR-046 requires. A run that ended yesterday is reported as it stands with
"today is not counted yet", because the day is not over; that is a statement about the
calendar, not a grace period.

The daily target is the day's whole review load — what has already been done today, plus what
is still due, plus the share of each exam's remaining cards that the days left demand. Built
from the outstanding cards alone it would shrink with every answer, and a goal that retreats
as it is approached is not one. It is not frozen either: covering a card genuinely lowers what
the exam still asks for.

The end-of-session summary reads its figures back from `reviews` rather than counting the
grades the session collected. A grade still in the buffer, or one the server rejected, has not
happened as far as the deck is concerned, and the screen reports those counts separately. The
"before" half of the readiness movement is the snapshot the server rendered when the session
opened: reconstructing each card's confidence from its history would mean re-deriving the
`card_confidence` view's rule in TypeScript, and the two definitions would drift.

### The service worker caches almost nothing

[`public/sw.js`](public/sw.js) exists so the application installs to a home screen, not so it
works offline. Its caching rule is an **allow-list of one prefix**, `/_next/static/`, which is
content-hashed and holds no learner data. Navigations always go to the network and fall back
to [`/offline`](app/offline/page.tsx), which says so.

That shape is deliberate. A deny-list would have been one forgotten pattern away from caching
a page of someone's cards or an RSC payload, and a cache is per-origin rather than
per-session, so a stale authenticated page would be a real hazard. There is a test that reads
every cache the worker has filled and fails on anything outside the allow-list.

There are no push or notification handlers, because FR-045 forbids reminders.

### A drill cannot move a card

FR-030 says a drill is recorded and changes nothing, and the code is arranged so that there is
no path by which it could. [`lib/review/submit.ts`](lib/review/submit.ts) hands the store a
`state` to write for a scheduled review and `null` for a drill, so a drill never carries a
schedule to persist — rather than carrying one behind a flag the store is trusted to honour.
The store then calls `submit_drill_review`, a function whose only statement is the `reviews`
insert: it cannot touch `card_states` even if a future edit passes it something it should not
have. `tests/unit/drill.test.ts` asserts the absence, and `tests/e2e/drill.spec.ts` compares
the whole `card_states` row either side of a drilled grade.

### Grades and the network

A grade is the one thing in the application that cannot be asked for again, so it is recorded
on the device the moment it is given and the card advances at once;
[`lib/review/buffer.ts`](lib/review/buffer.ts) holds the outstanding events and
`POST /api/grades` saves them. Reconnecting flushes, and so does the page being hidden or
closed — over `navigator.sendBeacon`, which outlives the document where a `fetch` would be
cancelled with it.

Every event carries a `clientReviewId` minted on the device, and `(learner_id,
client_review_id)` is unique, so replaying a flush is safe at the database and not merely by
convention. An event the server does not mention in its reply stays queued: assuming silence
means success is how a grade disappears.

## Toolchain notes

`supabase/config.toml` configures the **local** stack. The hosted project's auth settings live
in the `[remotes.production]` block at the end of that file, because the two need different
URLs and a `supabase config push` carrying the local ones would break Google sign-in in
production. Run `pnpm supabase config diff` before and after any push. The Google client ID and
secret are not in the file; they are credentials and stay in the Supabase dashboard.

TypeScript is pinned to 6.0 even though 7.0 is released, because `typescript-eslint` throws when
loaded against TypeScript 7 and takes `eslint-config-next` with it. Linting is a required gate,
so the compiler waits. See R14 in
[`research.md`](specs/001-exam-driven-flashcards/research.md).

## Limitations

Cards enter only by CSV import; the application never authors content. There is no offline
study — the app installs to a phone home screen and resumes signed in, but it needs a connection
to start a session. Grades given during a brief drop mid-session are buffered and flushed on
reconnect, so no work is lost on the Underground.

This README is completed at T059, once the setup steps it describes actually exist.
