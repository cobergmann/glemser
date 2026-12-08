# Implementation Plan: Accounts and One Shared Deck

**Branch**: `022-accounts-and-shared-deck` | **Spec**: [`spec.md`](./spec.md) | **Date**: 2026-12-08

## Summary

Two changes that have to land together, because either alone leaves the application incoherent.

1. **Identity.** The sign-in screen offers one form — address and password — handled by a Server
   Action that calls Supabase's password grant and creates the account's settings row. Google,
   its button and its OAuth callback are deleted.
2. **The deck.** `learner_id` comes off `subjects`, `chapters` and `cards`, which become one
   deck readable by every signed-in account and writable only by a curator. It stays on
   `card_states` and `reviews`, where `card_states` gains a composite key — one row per account
   per card — and takes over `suspended` and `flagged` from `cards`.

The application code barely filters by learner anywhere, because RLS has always done it. That is
what makes this tractable: the policies change, and most queries do not.

## Technical Context

**Language**: TypeScript, Next.js 16 App Router, React 19.
**Database**: Supabase Postgres, RLS as the single enforcement point, no service-role key.
**Auth**: Supabase Auth, email and password. No OAuth provider, no registration in the
application.
**Testing**: Vitest for units and for the database, Playwright for end to end.

### Three decisions worth stating

**Lazy scheduling rows, not a fan-out.** A card needs a `card_states` row per account. The
alternative — materialising every account's rows when a card is imported — would need a
privileged read of `auth.users` from the import, which the constitution's single-enforcement-point
rule forbids. So a missing row means unseen and due, which the queue already assumed
(`lib/scheduler/queue.ts` has read `dueAt ?? null` as "new" since T010), and the first grade
creates it. `submit_scheduled_review` becomes an upsert; nothing else needs to know.

**Curation in its own table, with no write policy.** `deck_curators` has one policy — select your
own row — and no insert, update or delete policy at all. A learner can therefore read whether
they curate and has no statement available that would make them one; the row is added with the
service role, in the dashboard. `is_deck_curator()` is `security definer` so the deck's own
policies can call it without recursing into that table's policy.

**Exam dates stay on the subject.** Shared, curator-set. Per-account dates would mean a fourth
per-learner table and a view to keep every read site unchanged, to model a difference that does
not exist in this cohort. Principle IV decides it; the spec records what to revisit if the
assumption fails.

## Constitution Check

This feature **amends** the constitution (2.0.0). The amendment is the first item of work, not a
footnote to it.

| Principle                      | Standing after this change                                                                                                                                                                                |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| I. Exam outcomes first         | Unchanged. The clamp is per subject and the subject's date is shared, so every account's schedule bends around the same exam.                                                                             |
| II. A physical stack           | Unchanged. No screen gains a step; the sign-in screen loses a round-trip.                                                                                                                                 |
| III. Evidence-based scheduling | Unchanged. FSRS is untouched. A new account's cards are new cards, produced by `newCardState()` exactly as an import's are.                                                                               |
| IV. Simplicity and YAGNI       | Three additions: a sign-in form, `deck_curators`, and a composite key. No registration, no roles beyond curator, no per-account exam dates, no second deck. Google is deleted rather than kept alongside. |
| V. Honest feedback             | Strengthened: progress cannot be borrowed from another account, and a non-curator is told why rather than shown a dead control. No leaderboards, and nothing says another learner exists.                 |
| VI. Data in, data out          | Import is still the only way cards enter, now once for everyone. Idempotence is now global, which is stronger. Export is unchanged in shape.                                                              |

**Technology Constraints**: the Google-only line is amended to email and password. No new service
is introduced; no service-role key is introduced.

## Project Structure

```
specs/022-accounts-and-shared-deck/
├── spec.md
├── plan.md
└── tasks.md

supabase/migrations/
└── 20261208120000_shared_deck_and_password_auth.sql    # the whole schema change, one file

app/sign-in/
├── page.tsx                  # the form, replacing the Google button
└── sign-in-form.tsx          # client component, useActionState
app/auth/callback/route.ts    # deleted
app/sign-in/google-button.tsx # deleted

lib/auth/
├── session.ts                # unchanged boundary; gains isCurator()
└── sign-in.ts                # the Server Action
```

## Implementation Phases

1. **Amendment and spec** — constitution 2.0.0, spec 001's FR-034 and FR-035 marked superseded,
   this spec and plan.
2. **Schema** — one migration: the guard, `deck_curators`, the deck's policies, the composite
   key, the moved flags, the three functions, the recreated view.
3. **Auth** — the Server Action, the form, the deletions, the proxy's public paths.
4. **Queries** — the places that read `cards.suspended` or assume a scheduling row exists.
5. **Curation** — `isCurator()`, the import screen, the two actions that write the deck.
6. **Tests** — units for what is pure, database tests for the policies, end-to-end through the
   real form.
7. **Docs** — README's auth, database and testing sections.

## Requirement Traceability

| Requirement | Where it is satisfied                                                         |
| ----------- | ----------------------------------------------------------------------------- |
| FR-080      | `app/sign-in/page.tsx`, `app/sign-in/sign-in-form.tsx`, `lib/auth/sign-in.ts` |
| FR-081      | No registration route exists; README says where accounts come from            |
| FR-082      | One `MESSAGES.invalid` string for every failure mode in `lib/auth/sign-in.ts` |
| FR-083      | The settings upsert in `signIn()`                                             |
| FR-084      | `app/auth/sign-out/route.ts`, unchanged                                       |
| FR-085      | Migration: `learner_id` dropped, read-for-all policies                        |
| FR-086      | Migration: composite key on `card_states`, flags moved, policies kept         |
| FR-087      | `orderDueQueue`, `loadCardForReview`, `submit_scheduled_review` upsert        |
| FR-088      | Migration: `unique (external_id)`                                             |
| FR-089      | `setCardFlags` writes `card_states`; no code path writes `cards`              |
| FR-090      | `is_deck_curator()` in the deck's policies and in `import_cards`              |
| FR-091      | `deck_curators` has no write policy                                           |
| FR-092      | `app/import/page.tsx`                                                         |
| FR-093      | `setExamDate`, settings screen copy                                           |
| FR-094      | `app/api/export/route.ts` merges the flags back on to each card               |

## Complexity Tracking

| Addition                       | Why it is not avoidable                                                                                        |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `deck_curators` table          | A shared deck with no write gate is one upload away from everyone's revision. One table, one policy, no UI.    |
| `is_deck_curator()` definer    | A policy that reads the curator table would recurse into that table's own policy. Supabase's documented shape. |
| Composite key on `card_states` | It is the feature: one row per account per card is what gating progress means.                                 |
| Flags on `card_states`         | They are per account by definition, and `cards` must hold no per-learner state.                                |
