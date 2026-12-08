# Glemser

Exam-driven spaced repetition for flashcards. FSRS does the scheduling, but no review is ever
scheduled after the exam it is preparing for.

Built spec-first. The specification, plan and task breakdown live in
[`specs/001-exam-driven-flashcards/`](specs/001-exam-driven-flashcards/), and the project's
governing principles are in [`.specify/memory/constitution.md`](.specify/memory/constitution.md).
Read the spec before changing behaviour.

## Current state

All nine phases of the plan are built, bar one task that cannot be done yet — the last
paragraph of this section says which and why. The application works: a signed-in learner opens
it, sees what is due, and grades cards whose next review never falls after that subject's
exam. The schema and its RLS policies, the scheduler core, the CSV import and the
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
back into the queue.

The application installs to a phone home screen and opens without browser chrome. That leaves
no back button anywhere on the screen, so every signed-in page carries a navigation bar across
the top — Home, Readiness, Drill, Import, Settings — a session included. Leaving a card is a
tap, not an edge swipe the learner has to already know about.

`/study/drill` is the cram path: pick a subject, then the whole subject or one chapter, and
optionally only the cards that are not yet confident. Every card in the scope is offered
whether or not it is due, and a drill changes no schedule at all — it is written to review
history and nothing else, so cramming before an exam cannot corrupt the spacing that follows
it. Drills are also counted separately from scheduled review, so they do not feed the streak.

The home screen carries the whole motivation layer: a ring for the day's target, a streak of
consecutive days studied, and nothing else. Finishing a session shows what it came to —
grades recorded, how many were recalled, and how each subject's confident count moved.

`/settings` also hands the whole deck back: `GET /api/export` writes every card and every
review ever recorded to one JSON file, with the five CSV columns intact so the cards can be
imported again anywhere.

The one open task is T063 in
[`tasks.md`](specs/001-exam-driven-flashcards/tasks.md): the May 2027 exam dates for
Algorithmics and Databases are not published yet, so those two subjects schedule without a
clamp and queue behind the dated ones — which is what the spec says they should do until a
date exists. `/settings` sets them the day the timetable appears, and nothing else waits on
them.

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

### Environment variables

`.env.local` in development, Vercel project settings in production. Copy `.env.example` and
fill in all three — the Supabase clients in [`lib/supabase/`](lib/supabase/) read them and
throw a named error if one is missing.

| Variable                        | What it is                                                       |
| ------------------------------- | ---------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | The Supabase project URL                                         |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | The anon key. Safe in the browser, because RLS gates every table |
| `NEXT_PUBLIC_SITE_URL`          | Playwright's `baseURL`, and nothing else — see below             |

`NEXT_PUBLIC_SITE_URL` does **not** build the OAuth redirect. The sign-in button derives that
from `window.location.origin`, so the callback always matches the origin the browser is on;
which origins are accepted is Supabase's redirect allow-list, not this variable.

There is deliberately no service-role key. Every operation runs as the signed-in learner so
that Row Level Security is the single enforcement point — a service-role key in the
application would bypass the policies the constitution requires.

### Google sign-in

The interface offers Google and nothing else. Setting it up is four steps in two dashboards:

1. In Google Cloud, create an OAuth 2.0 **Web** client.
2. Give it one authorised redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`.
   The callback belongs to Supabase, not to this application.
3. In Supabase, Authentication → Providers → Google: paste the client ID and secret, and
   disable every other provider.
4. Authentication → URL Configuration → Redirect URLs: add `http://localhost:3000/**` and the
   production origin. Without the second one a learner completes the Google round-trip and is
   then bounced to whatever `site_url` says.

The client ID and secret live in the Supabase dashboard, not in `supabase/config.toml`. They
are credentials, and the file is committed.

Email sign-in may be left enabled if you need a test account that can reach the deployed
application; the interface never offers it. The spec's FR-034 amendment explains why this is
not simply "Google only".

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

Each migration creates its table together with its RLS policy and indexes, so a table cannot
arrive unprotected. `tests/db/rls.test.ts` proves it after the fact: it asserts that no table
in `public` is left without RLS.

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
| `pnpm clean`        | Delete build output and test artefacts (all regenerable)                  |

`pnpm test:e2e` needs browsers once:

```bash
pnpm exec playwright install chromium
```

### Disk usage

A checkout that has been developed in looks alarmingly large — `du -sh` will happily report
over a gigabyte — but most of that is not what it appears to be. Two things are worth knowing
before you go hunting for space.

`.next` is the only large directory that genuinely occupies the space attributed to it. A dev
server and a production build keep separate trees under it, and most of the bulk is Turbopack
cache, so it reaches 400 MB or more without anything being wrong. It is gitignored and fully
regenerable; `pnpm clean` deletes it, at the cost of a slower next build.

`node_modules` is the opposite case. pnpm hardlinks every file from the global store in
`~/Library/pnpm/store`, so the 600-odd megabytes `du` bills to the repo are blocks that exist
once on the volume and are shared with every other pnpm project. Deleting `node_modules`
reclaims almost no real disk — it only stops the double-counting. To actually free space held
by packages no project references any more, reinstall and then prune the store:

```bash
pnpm install --frozen-lockfile
pnpm store prune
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

### Continuous integration

[`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on every pull request, and on
`main` as well because a merge can break what neither branch broke alone. Two jobs:

- **Lint, types and unit tests** — `pnpm lint`, `pnpm format:check`, `pnpm typecheck`,
  `pnpm test`. No Docker, so it finishes in a minute or two.
- **Database and end-to-end tests** — starts the local Supabase stack, then `pnpm test:db`
  (which carries the RLS check) and `pnpm test:e2e`. Traces from a failing run are uploaded
  as an artifact.

Every step is one of the commands above rather than a check rewritten in YAML, so CI and a
local run cannot drift apart. `pnpm build` is deliberately absent: Vercel builds every pull
request already.

The workflow has no secrets and cannot reach the hosted project. It starts its own stack, and
both suites refuse a non-local host.

### Running a session from the keyboard

A session needs no mouse: **space** reveals the answer, then **1**, **2**, **3** and **4**
grade it Again, Hard, Good and Easy. Both hints are shown on the buttons from the `sm`
breakpoint up, where there is room for them and a keyboard to use them.

Space is bound only while the answer is hidden. Once the grade bar is up it is a plain button
bar again, so space cannot reveal a card and grade it in the same press.

### Why the navigation bar is at the top

On a phone the bottom is the better place for navigation, and it is already taken: the grade
bar is fixed there so a long answer cannot push Easy under the thumb reaching for Again
(FR-033). A tab bar below it would cover it or move it. The top is free on every screen, and
leaving a page happens once, not four times a card.

The bar is sticky, so a long readiness list cannot scroll the way out off the screen. It is
absent from exactly two pages — `/sign-in`, where every link would bounce straight back, and
`/offline`, where a navigation is the one thing the service worker will not serve from a
cache. Which item is current is decided in [`lib/nav/items.ts`](lib/nav/items.ts), which is
plain functions over a pathname and is unit-tested as such. There is no Study item: the due
count on the entry screen is what says whether a session is worth starting, and a link
straight into a card would skip it — the same reason `start_url` is `/`.

Installed, two details carry it. The viewport is `viewport-fit=cover`, without which
`env(safe-area-inset-*)` is zero and both bars ignore the safe area — iOS draws a standalone
window's status bar over the page, so the top row would otherwise sit under the clock. And
leaving a session by the bar is a client-side transition, which fires neither `pagehide` nor
`visibilitychange`: the session drains its grade buffer over `sendBeacon` when it unmounts as
well. A replay costs nothing, because the server settles a grade by its client review id.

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

### Importing cards

The upload screen and `pnpm seed` accept either of two headers, matched exactly and
case-sensitively:

```csv
id,subject,chapter,question,answer
subject,chapter,question,answer
```

Extra trailing columns are ignored in both forms, so an upstream addition does not break a
Wednesday import. Anything else rejects the whole file, with nothing applied.

`id` is a card's permanent identity, and the import's idempotence rests on it: re-importing a
file must skip every row rather than add it twice. A file that supplies its own ids keeps that
guarantee outright and remains the preferred shape. A file that omits the column — or leaves a
cell blank — has each id **derived from the card's own text** instead of being refused, so the
same four fields always produce the same id and a second import of the same file still changes
nothing. The trade is real and the import report states it: editing a card's wording in an
id-less file changes its identity, so the next import adds it as a new card. Derived ids live
in a reserved range above `10^12`, where they cannot collide with an id written by hand. See
[`lib/import/derive-id.ts`](lib/import/derive-id.ts) for why this is a derivation rather than a
counter — a counter would duplicate the whole deck on re-import.

### Exporting the deck

`GET /api/export`, linked from `/settings`, is the whole of FR-038: every card, its scheduling
state, and every review ever recorded, as one JSON file named for the learner's own day.

Each card begins with the five columns the weekly CSV uses — `id`, `subject`, `chapter`,
`question`, `answer` — under those names and in that order, with `id` the CSV's own id rather
than the database uuid, so a deck can be imported again from its own export.
[`tests/unit/export.test.ts`](tests/unit/export.test.ts) feeds the result back through
`parseCardCsv` rather than trusting a comment about it.

Two details are there for honesty rather than neatness. Every read is paged, because PostgREST
caps a single response and a truncated history would look exactly like a complete one. And the
file's counts are computed from what it actually contains, with any review whose card is not
in the file listed under `unmatchedReviews` instead of dropped — the reads behind an export
are several queries rather than one snapshot.

A signed-out request gets a 401 and not a redirect. [`proxy.ts`](proxy.ts) sends page requests
to the sign-in screen but leaves `/api/*` to answer for itself: redirected, a download would
save the sign-in page as the learner's export, with a 200 on it.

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

## Deployment

Vercel, from `main`.

```bash
vercel link
```

```bash
vercel env add NEXT_PUBLIC_SUPABASE_URL
```

```bash
vercel env add NEXT_PUBLIC_SUPABASE_ANON_KEY
```

```bash
vercel env add NEXT_PUBLIC_SITE_URL
```

Set the Node version to 24.x in the project settings and keep it in step with `.nvmrc` and
`package.json`'s `engines` field. Vercel checks the project's version against `engines` and
fails the build when the two disagree, which is the behaviour you want: changing one without
the other breaks the deployment rather than quietly differing from development.

The migrations are pushed separately, with `pnpm supabase db push --remote` as above — a
deployment does not run them. And the production origin has to be in Supabase's redirect
allow-list, or sign-in completes and then lands somewhere else.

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

The May 2027 exam dates for Algorithmics and Databases are not set, because they are not
published. Those two subjects schedule without an exam clamp until they are, and queue behind
the subjects that have a date.
