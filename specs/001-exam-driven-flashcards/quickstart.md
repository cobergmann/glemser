# Quickstart: Exam-Driven Flashcards

**Phase 1 output** | **Date**: 2026-11-13 | **Plan**: [plan.md](./plan.md)

Setup for a working local instance and a deployed one. The implementation pull request must
copy the substance of this into `README.md` — the constitution requires setup docs to land
with the code that needs them.

## Prerequisites

- Node.js 24 LTS (`ts-fsrs` v6 requires `>=24.0.0`)
- pnpm
- A Supabase project
- A Google Cloud OAuth 2.0 client

The Supabase CLI is a dev dependency (`supabase@3.1.0`), not a global install, so it is
pinned per project and arrives with `pnpm install`. Run it as `pnpm supabase …`. Installing it
globally with `npm install -g supabase` is unsupported by Supabase and `npm install supabase`
inside this pnpm project fails outright.

## Environment variables

`.env.local` for development, Vercel project settings for deployment. An `.env.example`
with these keys and no values is committed; `.env*` is otherwise git-ignored.

| Variable                        | Purpose                                                                     |
| ------------------------------- | --------------------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Supabase project URL                                                        |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon key; safe in the browser because RLS gates every table        |
| `NEXT_PUBLIC_SITE_URL`          | Playwright `baseURL` only; the OAuth redirect uses `window.location.origin` |

There is deliberately no service-role key. Every operation runs as the signed-in learner so
that RLS is the single enforcement point; a service-role key in the application would bypass
the policies the constitution requires.

## Google sign-in

1. In Google Cloud, create an OAuth 2.0 Web client.
2. Authorised redirect URI: `https://<project-ref>.supabase.co/auth/v1/callback`.
3. In Supabase, Authentication → Providers → Google: paste the client ID and secret.
4. Leave email sign-in enabled only if you need a test account that can reach the deployed
   application; the interface never offers it. Disable every other provider. See the FR-034
   amendment in [spec.md](./spec.md) for why this is not simply "Google only".
5. Authentication → URL Configuration → Redirect URLs: add `http://localhost:3000/**` and the
   production origin.

## Database

`pnpm supabase init` has already created `supabase/config.toml`, so a fresh checkout needs only
to authenticate and link. These are three separate commands — the CLI treats a second command
pasted on the same line as positional arguments and rejects it:

```bash
pnpm supabase login
```

```bash
pnpm supabase link --project-ref <project-ref>
```

```bash
pnpm supabase db push
```

`login` opens a browser to authorise the CLI against your Supabase account, so it is the one
step that cannot be automated.

Each migration under `supabase/migrations/` creates its table together with its RLS policy and
indexes. After pushing, confirm no table is left unprotected:

```sql
select relname
from pg_class
where relnamespace = 'public'::regnamespace
  and relkind = 'r'
  and not relrowsecurity;
```

That query must return zero rows. It belongs in CI.

## Run it

```bash
pnpm install
pnpm dev
```

Then sign in with Google at `http://localhost:3000`.

To work with real cards rather than an empty deck, seed the local database:

```bash
pnpm seed
```

The seed imports through `lib/import/`, so development cards arrive by the same path as
production ones and a second run adds nothing. It writes as the learner under RLS, and refuses
any database that is not local.

## Tests

```bash
pnpm test
```

Vitest, covering what the constitution names: the exam clamp, due-queue ordering, pace
arithmetic, import idempotence and the day boundary. These run against plain functions in
`lib/` with no database. The `confident` and `covered` predicates are defined in SQL, so
they are covered by the database tests alongside the RLS checks.

```bash
pnpm test:db
```

The database tests need the local stack, and only its Postgres container:

```bash
pnpm supabase start -x gotrue,realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector,supavisor
```

They run against that local database and never against the hosted project, so no database
password is needed anywhere and no test touches real data. `supabase start` applies the
migrations on the way up; `supabase db reset` rebuilds the database but ignores the exclusion
list and pulls every service image, so reach for it only when you mean it.

```bash
pnpm test:e2e
```

Playwright, one journey per user story, against a local instance with a seeded deck. Unlike
the database tests it needs the API and auth services as well as Postgres, so start the whole
stack:

```bash
pnpm supabase start
```

The suite serves the application on port 3100 with the local Supabase URL and key in its
environment, and never reuses a `pnpm dev` already running. Both guards exist for the same
reason: `process.env` outranks `.env.local` in Next's load order, so a test run cannot be
pointed at the hosted project by accident, and a dev server that already is cannot be
adopted by one.

The sign-in screen offers only Google and Playwright cannot drive Google, so the suite signs
in through `@supabase/ssr` against the local stack and copies the cookies it writes into the
browser. The cookie format therefore comes from the library rather than from a fixture that
would drift the next time it changes. The local stack is the target because these tests write
data — a reason that holds however the hosted project is configured.

## First run with real data

1. Sign in.
2. Import `flashcards_2026-11-10.csv` — 144 cards, four subjects, 29 chapters, all unseen.
3. The import prompts for an exam date for each subject it has just created. Set COMP0066
   Programming → 2026-12-14 and COMP0068 CA&OS → 2026-12-15, and leave COMP0070 and COMP0178
   blank until the May dates are published. Changing a date afterwards needs the settings
   screen, which arrives with T046.
4. Confirm the entry screen shows a daily target of roughly four unseen cards plus whatever is
   due, and that COMP0066 and COMP0068 cards are offered before the other two subjects.

Each Wednesday thereafter, import that week's file. It contains only new cards, and importing
it twice is a no-op.

## Deploy

```bash
vercel link
vercel env add NEXT_PUBLIC_SUPABASE_URL
vercel env add NEXT_PUBLIC_SUPABASE_ANON_KEY
vercel env add NEXT_PUBLIC_SITE_URL
```

Set the Node.js version to 24.x in Vercel project settings, and keep `package.json` and
`.nvmrc` on the same major so development and production do not drift:

```json
{ "engines": { "node": ">=24" } }
```

Vercel checks the project's Node version against `engines` and fails the build when the two
disagree, so changing one without the other breaks deployment rather than quietly differing.

The production origin must also be in Supabase's redirect allow-list, or the learner completes
the Google round-trip and is then bounced to whatever `site_url` says. Those values are declared
in the `[remotes.production]` block of `supabase/config.toml`; check them with
`pnpm supabase config diff`.

After the first deployment, add the production origin to Supabase's redirect URLs, then install
the app to the phone home screen and confirm it resumes signed in.
