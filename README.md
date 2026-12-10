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
it, sees what each subject has to study today, and grades cards whose next review never falls
after that subject's exam. The schema and its RLS policies, the scheduler core, the CSV import and the
`pnpm seed` command are in place. The deployment at <https://glemser.vercel.app> serves the
sign-in screen and its database now holds the full schema, but no signed-in session has been run
against it — treat the hosted side as unverified rather than confirmed.

Several people can use it, over **one deck**. That is the whole of
[`specs/022-accounts-and-shared-deck/`](specs/022-accounts-and-shared-deck/), and it came with a
constitution amendment (2.0.0) because the application had been written for one learner. Content
is shared and progress is personal: subjects, chapters and cards belong to the deck, which only
a curator may write, while each account's schedule, history, suspensions, flags, streak and
figures are its own and are visible to nobody else. Signing in is an address and a password —
Google is gone — and accounts are made in the Supabase dashboard, not by a form. See
[Accounts, and signing in](#accounts-and-signing-in).

Grades are buffered on the device and flushed in the background, so a session continues
through a tunnel. Closing the app or reloading the page does not end the sitting either: the
session comes back on the card it was left on, in the pass it was in, with both piles as they
stood. The weekly CSV is imported from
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
the top — Home, Readiness, Import, Settings — a session included. Leaving a card is a tap,
not an edge swipe the learner has to already know about.

A session is a subject. The entry screen lists the subjects nearest exam first, with the size
of the stack each one will serve, and a tap opens `/study/<subjectId>`. Inside, the session
runs the way a deck of physical cards does: it shows each card once, the grade sorts it into
the pile that is cleared or the pile going again, and at the end of the pass the pile going
again is named and picked up as the next pass. Both piles are on screen the whole time. The
session ends when the pile is empty, or when too few cards are left in it to space them
honestly — and it says which of the two ended it. Cards left over open the next sitting.

**The stack is built from how the last sittings went.** It is ordered by prospect: what was
missed last time first, then cards never seen, then cards being held, and last the cards missed
on three or more separate days — a card nearly recalled is a better use of a minute before an
exam than one that has been missed again and again, and the stubborn card still gets its turn.
A card that has been recalled correctly on **three separate days**, with no failure since, has
reached criterion and rests until FSRS asks for it again; a card short of that is in the stack
whatever its due date says. The session states how many cards are resting before the first
card, rather than quietly serving a shorter stack. On the day before a subject's exam nothing
is held back and the stack is the whole subject.

Three separate days rather than three recalls, because that is the comparison the evidence
turns on: three correct recalls massed into one session returned 26% at a week, and one correct
recall in each of three sessions returned 68% (Rawson et al., 2018). The count restarts when a
card is missed.

A session survives being interrupted. The arrangement — which pass, which cards are in it, how
far through, and the grades given in it — is stored with each grade and picked up when the
subject is opened again, on a phone or a desktop. It belongs to the day it was worked: an
unfinished session from yesterday is not resumed, because the due dates beneath it have moved
and the streak keys on the same boundary. A session that reached its end screen is forgotten,
so the subject can be studied again the same day. Opening a subject and grading nothing is not a
sitting and is not resumed — otherwise merely looking at a subject would fix the cards the next
session offers, and a card put back in the queue from `/settings` would be shut out until
midnight.

The home screen carries the whole motivation layer: a streak of consecutive days studied, and
nothing else. Finishing a session shows what it came to — passes taken, cards cleared, cards
carried, grades recorded, how many were recalled, and how each subject's confident count
moved.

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

Two things sit beside it. [`lib/auth/sign-in.ts`](lib/auth/sign-in.ts) is a Server Action: the
password never passes through application JavaScript, the session cookies land on a real
response, and the form works with scripting disabled. There is no OAuth callback any more.
[`lib/auth/curator.ts`](lib/auth/curator.ts) answers whether this learner may write the deck —
presentation only, so a screen can explain an absent control; the policies on the deck's tables
are what refuse the write. `app/layout.tsx` reads it, for the one purpose of leaving Import out
of the navigation bar; that is not the boundary moving.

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

`NEXT_PUBLIC_SITE_URL` is read by Playwright and by nothing else. Signing in is a password
grant in a Server Action on this origin, so there is no redirect to build and no allow-list to
keep in step with it.

There is deliberately no service-role key. Every operation runs as the signed-in learner so
that Row Level Security is the single enforcement point — a service-role key in the
application would bypass the policies the constitution requires.

### Accounts, and signing in

The interface offers one form: an email address and a password. There is no provider to choose,
no registration and no password reset — a form that created accounts would hand the shared deck
to anyone who found the URL. Accounts are made by hand and given out, which is what spec 022
asks for.

Three settings in the Supabase dashboard, under Authentication:

1. **Providers → Email**: enabled. Leave "Confirm email" on — a user created in the dashboard
   with "Auto Confirm User" ticked is confirmed on the spot, so there is nothing to gain by
   weakening it. One created _without_ that tick cannot sign in until the address is confirmed.
2. **Providers**: every other provider disabled, Google included.
3. **Sign Ups**: "Allow new users to sign up" **off**. The application offers no sign-up form,
   and this is what closes the endpoint behind it. `supabase/config.toml` pins it off for the
   hosted project and for the local stack, so a `config push` cannot reopen it.

**To add someone**: Authentication → Users → Add user, with an address and a password, "Auto
confirm user" ticked. Give them the two. They sign in, the application creates their settings
row on that first sign-in, and the whole deck is offered to them as unseen.

**A forgotten password** is reset in the same place. The sign-in screen says to ask rather than
offering a flow.

**The account that used to sign in with Google** keeps everything. Its address is already in
`auth.users`, so set a password on it in the dashboard and it signs in here unchanged — same
uuid, same history. The deck it owned becomes _the_ deck, and the migration makes it the first
curator.

#### Curators

Only a curator may write the deck: the import, and an exam date. Everyone else reads it, and the
screens that would offer those controls explain themselves instead.

`deck_curators` has a select policy and **no insert, update or delete policy at all**. That
absence is the mechanism: there is no statement an account can issue that makes it a curator, so
the row is added with the service role — the SQL editor in the dashboard:

```sql
insert into deck_curators (learner_id)
select id from auth.users where email = 'them@example.com'
on conflict (learner_id) do nothing;
```

Revoking is the same statement with `delete from deck_curators where learner_id = …`. The
migration seeds the table with whoever owned the deck before it was shared, so an existing
project needs this only for a second curator. A database that had no deck yet gets no curator,
and the import refuses everyone until one is named.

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
through six migrations without anyone noticing.

```bash
pnpm migrations:check
```

That names any migration this checkout has and the hosted database does not, and exits non-zero
if there is one. It is read-only, so it is safe to run at any time, and it is worth running after
every deployment that added a migration — spec 026 shipped `study_sessions` as code a day before
it shipped as a table, and the symptom was a feature that silently did nothing.

Each migration creates its table together with its RLS policy and indexes, so a table cannot
arrive unprotected. `tests/db/rls.test.ts` proves it after the fact: it asserts that no table
in `public` is left without RLS.

#### Two kinds of table

Since spec 022 the policies come in two shapes, and which one a table gets is the difference
between content and progress.

| Table                                                                            | Read          | Write              |
| -------------------------------------------------------------------------------- | ------------- | ------------------ |
| `subjects`, `chapters`, `cards`                                                  | every account | a curator          |
| `learner_settings`, `card_states`, `reviews`, `import_batches`, `study_sessions` | own rows      | own rows           |
| `deck_curators`                                                                  | own row       | nobody (see above) |

`card_states` is keyed on `(learner_id, card_id)` — one row per account per card — and it carries
`suspended` and `flagged`, which used to be columns on `cards`. A card with **no** row for an
account is unseen by it and due now, which is how a newcomer is offered a deck imported before
they existed. The first grade creates the row; `submit_scheduled_review` is an upsert for that
reason.

#### Migrating a database that is already in use

`20261208120000_shared_deck_and_password_auth.sql` drops `learner_id` from the deck's tables, so
it **refuses to run** if more than one learner has written cards, subjects or chapters: merging
two decks would be silent, and the first duplicate CSV id would then fail somewhere arbitrary
with nothing said about why. The error names the count. Decide which deck is the shared one,
delete the others, and run it again.

## Scripts

| Script                  | What it does                                                              |
| ----------------------- | ------------------------------------------------------------------------- |
| `pnpm dev`              | Development server                                                        |
| `pnpm build`            | Production build                                                          |
| `pnpm start`            | Serve a production build                                                  |
| `pnpm lint`             | ESLint                                                                    |
| `pnpm typecheck`        | `tsc --noEmit`                                                            |
| `pnpm format`           | Rewrite files with Prettier                                               |
| `pnpm format:check`     | Check formatting without writing                                          |
| `pnpm test`             | Unit tests (Vitest, `tests/unit`)                                         |
| `pnpm test:watch`       | Unit tests in watch mode                                                  |
| `pnpm test:db`          | Database tests (Vitest, `tests/db`) — needs the local stack; see below    |
| `pnpm test:e2e`         | End-to-end tests (Playwright, desktop and mobile) — needs the local stack |
| `pnpm migrations:check` | Is the hosted database up to date with `supabase/migrations/`? Read-only  |
| `pnpm seed`             | Import a CSV into the local database for development                      |
| `pnpm clean`            | Delete build output and test artefacts (all regenerable)                  |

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

The learner it seeds is made a deck curator, because the import writes the shared deck and the
policies on it refuse anyone else. The curator row goes in before the connection switches to the
learner's own role — `deck_curators` has no insert policy, which is exactly the point — so a
seed is the development equivalent of the dashboard.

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
without RLS, that every view is `security_invoker`, and both halves of the line spec 022 draws:
that two learners share every card, subject and chapter, and that neither can see the other's
settings, scheduling rows or history. They also assert that a learner who does not curate cannot
write the deck, and that no account has a statement available that would make it a curator.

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
issued and the cookie format is the library's rather than a fixture's. It does it against the
local stack because these tests write data, which is a reason that stands however the hosted
project's providers are configured.

That shortcut used to be a necessity — the sign-in screen offered only Google, which Playwright
cannot drive. It is now a choice: `tests/e2e/sign-in.spec.ts` types an address and a password
into the real form, and it is the only suite that depends on that screen. The rest keep the
shortcut, which is faster and means a change to the sign-in page fails one file instead of ten.

**The suite runs one test at a time** (`workers: 1`, `fullyParallel: false`). There is one deck
now: subject names are unique across it and the entry screen counts every card in it, so a
fixture cannot write its subjects beside another test's and then assert on a total.
`helpers/learner.ts` empties the deck before seeding, which two tests at once would do to each
other mid-assertion. The same thing means **a local run deletes whatever deck `pnpm seed` left
in the local stack**; CI starts a fresh one every time.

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
plain functions over a pathname and is unit-tested as such. There is no Study item: a session
is a subject, so there is no single study destination to link to — the entry screen's list of
subjects is the choice, which is also why `start_url` is `/`.

Installed, two details carry it. The viewport is `viewport-fit=cover`, without which
`env(safe-area-inset-*)` is zero and both bars ignore the safe area — iOS draws a standalone
window's status bar over the page, so the top row would otherwise sit under the clock. And
leaving a session by the bar is a client-side transition, which fires neither `pagehide` nor
`visibilitychange`: the session drains its grade buffer over `sendBeacon` when it unmounts as
well. A replay costs nothing, because the server settles a grade by its client review id.

### One measure, everywhere

Every screen is a `max-w-xl` column, centred. The navigation bar and the grade bar span the
window so their rules and backgrounds reach the edges, but their contents sit in that same
column, so on a desktop the four grade buttons stay under the card instead of stretching to
the window's width.

Each `<main>` carries `w-full` alongside `max-w-xl`, and it has to: `<body>` is a flex column,
which makes every `<main>` a flex item, and an `mx-auto` on a flex item cancels the default
cross-axis stretch. Without `w-full` the column takes its width from whatever is on screen —
which is how a card used to widen the moment its answer was revealed. The regression test for
that is in [`tests/e2e/study.spec.ts`](tests/e2e/study.spec.ts).

### What "confident" and "learned" mean

`card_confidence`, `card_coverage` and `card_criterion` are SQL views, and they are the only
definitions of confident, covered and learned in the project —
[`lib/readiness/compute.ts`](lib/readiness/compute.ts) and
[`lib/scheduler/queue.ts`](lib/scheduler/queue.ts) read them rather than re-deriving them, so
they cannot drift apart.

Confident and learned are different claims and are not interchangeable. **Confident** is a
scheduling fact: an interval of 21 days or more. During the run-up to an exam the clamp caps
every interval at the days remaining, so the confident count falls as the exam approaches and
cannot be made to rise — that is the clamp being honest, not a loss of knowledge.
**Learned** is a retrieval fact: three correct recalls on three separate days, which is what
decides whether a card may rest, and it keeps working in the last week when confident cannot.

Two rules there are easy to get backwards, and both come from the spec. A suspended card still
counts as **not confident** and stays in the subject's total (FR-008); it is left out of the
**pace** denominator, because a card the learner has set aside is not work the exam demands.

### What the streak counts

The streak is consecutive days with at least one **scheduled** review, counted at midnight in
the learner's own timezone. `daily_activity` still counts the drill rows left in history
separately, so the retired cram path cannot retrospectively pad the number. There are no
freezes, rest days or repairs (FR-041): a missed day ends the run, and the screen says so without reproaching
anyone, which FR-046 requires. A run that ended yesterday is reported as it stands with
"today is not counted yet", because the day is not over; that is a statement about the
calendar, not a grace period.

There is no daily target. It was a figure on the entry screen standing in for feedback the
session itself never gave, and the pile bar gives that where the work happens. The required
pace in cards per day is not gone with it — Principle I makes it non-negotiable — and
`/readiness` is where it is stated.

The end-of-session summary reads its figures back from `reviews` rather than counting the
grades the session collected. A grade still in the buffer, or one the server rejected, has not
happened as far as the deck is concerned, and the screen reports those counts separately. The
"before" half of the readiness movement is a snapshot the server takes when the session opens:
reconstructing each card's confidence from its history would mean re-deriving the
`card_confidence` view's rule in TypeScript, and the two definitions would drift. Since the
session is stored, so is that snapshot — it is written once, by the server, and never travels
through the browser, so a session interrupted three times still reports the movement of the
whole sitting rather than of its last fragment.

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

### How a pass decides to stop

[`lib/scheduler/piles.ts`](lib/scheduler/piles.ts) holds all of it, and it is three small
functions over grades: which pile a grade sorts into, how a graded pass splits, and whether
the pile going again becomes another pass. Nothing repeats **inside** a pass, which is what
makes the gap between a card's two sightings something the application can promise rather than
hope for: a pile of `n` gives the worst-placed card `n - 1` intervening cards, because the
failure order is preserved.

`PASS_MINIMUM_LAG` is 10, and a later pass smaller than that ends the sitting instead of
running. Karpicke and Roediger's 2007 lags were 1, 5 and 9 intervening items with massed
repetition at 0, and massed came last at every retention interval they measured — so running
a pass of three cards would be the condition the evidence ranks below simply stopping. An
**opening** pass of any size is fine; it is the pile picked up a second time that has to be
big enough. Cards below the threshold are carried into the next sitting, where a night's sleep
is the gap.

There is one kind of review now. The drill — a session forbidden to move any schedule — is
retired (FR-030 → FR-138): it was the only per-subject session on offer, and being forbidden
to move anything is exactly why hours in it reported nothing achieved.
`supabase/migrations/20261208220000_retire_drill.sql` drops `submit_drill_review`, so there is
no longer a path by which a review could be recorded without a schedule. The drill rows
already in history stay as they are, `reviews.mode` keeps its check constraint, and the views
keep filtering on it.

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
deployment does not run them. Signing in is a password grant on this origin, so there is no
redirect allow-list to keep in step with the deployment any more.

## Toolchain notes

`supabase/config.toml` configures the **local** stack. The hosted project's auth settings live
in the `[remotes.production]` block at the end of that file, because the two need different URLs
and a `supabase config push` carrying the local ones would point production's auth at localhost.
Run `pnpm supabase config diff` before and after any push. Which providers are enabled, and
whether sign-ups are open, are dashboard settings rather than file settings — see
[Accounts, and signing in](#accounts-and-signing-in).

TypeScript is pinned to 6.0 even though 7.0 is released, because `typescript-eslint` throws when
loaded against TypeScript 7 and takes `eslint-config-next` with it. Linting is a required gate,
so the compiler waits. See R14 in
[`research.md`](specs/001-exam-driven-flashcards/research.md).

## Limitations

Cards enter only by CSV import; the application never authors content. A session is a whole
subject and cannot be narrowed from the interface: there is no chapter picker and no card
limit, because choosing which cards to leave out is the scheduler's job. There is no offline
study — the app installs to a phone home screen and resumes signed in, but it needs a connection
to start a session. Grades given during a brief drop mid-session are buffered and flushed on
reconnect, so no work is lost on the Underground. The session's place is stored with those
grades rather than before them, so a drop that outlasts the sitting can cost the arrangement
while the grades themselves survive: coming back then reopens the subject a card or two
earlier, and those cards are simply graded again.

There is no registration and no password reset in the application: accounts are made in the
Supabase dashboard and handed over. Exam dates are shared, because everyone here sits the same
exams — one date per subject, set by the curator. If that stops being true it is the first thing
to revisit, and it is a schema change rather than a setting.

The May 2027 exam dates for Algorithmics and Databases are not set, because they are not
published. Those two subjects schedule without an exam clamp until they are, and queue behind
the subjects that have a date.
