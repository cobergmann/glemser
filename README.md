# Glemser

Exam-driven spaced repetition for flashcards. FSRS does the scheduling, but no review is ever
scheduled after the exam it is preparing for.

Built spec-first. The specification, plan and task breakdown live in
[`specs/001-exam-driven-flashcards/`](specs/001-exam-driven-flashcards/), and the project's
governing principles are in [`.specify/memory/constitution.md`](.specify/memory/constitution.md).
Read the spec before changing behaviour.

## Current state

Phase 1 of nine is complete: the application builds, lints, type-checks and has working unit and
end-to-end test harnesses. There is no database, no sign-in and no flashcard behaviour yet —
those begin at T008 in [`tasks.md`](specs/001-exam-driven-flashcards/tasks.md).

## Prerequisites

- Node.js 24 or newer. `ts-fsrs` v6 requires it, and the deployment target is pinned to 24.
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
pnpm supabase db push
```

There are no migrations yet, so `db push` has nothing to apply until T008.

Environment variables are not needed yet. `.env.example` lists the three that will be, and
[`quickstart.md`](specs/001-exam-driven-flashcards/quickstart.md) documents the Supabase project
and Google OAuth client they come from. There is deliberately no service-role key: every
operation runs as the signed-in learner so that Row Level Security is the single enforcement
point.

## Scripts

| Script              | What it does                                                                             |
| ------------------- | ---------------------------------------------------------------------------------------- |
| `pnpm dev`          | Development server                                                                       |
| `pnpm build`        | Production build                                                                         |
| `pnpm start`        | Serve a production build                                                                 |
| `pnpm lint`         | ESLint                                                                                   |
| `pnpm typecheck`    | `tsc --noEmit`                                                                           |
| `pnpm format`       | Rewrite files with Prettier                                                              |
| `pnpm format:check` | Check formatting without writing                                                         |
| `pnpm test`         | Unit tests (Vitest, `tests/unit`)                                                        |
| `pnpm test:watch`   | Unit tests in watch mode                                                                 |
| `pnpm test:db`      | Database tests (Vitest, `tests/db`) — needs a Supabase project, so these fail until T008 |
| `pnpm test:e2e`     | End-to-end tests (Playwright, desktop and mobile viewports)                              |

`pnpm test:e2e` needs browsers once: `pnpm exec playwright install chromium`.

## Toolchain notes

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
