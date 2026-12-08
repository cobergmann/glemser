# Tasks: Accounts and One Shared Deck

**Branch**: `022-accounts-and-shared-deck` | **Spec**: [`spec.md`](./spec.md) |
**Plan**: [`plan.md`](./plan.md)

Numbered from T100. Spec 001 ends at T063 and crunch mode (spec 021) is specified but not built,
so T064–T099 are left to it.

## Phase 1 — Amendment and spec

- [x] **T100** Amend the constitution to 2.0.0: several learners, one deck, email and password as
      the identity provider, with the rationale recorded under Governance.
- [x] **T101** Mark FR-034 and FR-035 in spec 001 as superseded by FR-080 and FR-085/FR-086,
      without rewriting the history of why they said what they said.
- [x] **T102** Write `spec.md` and `plan.md` for this feature.

## Phase 2 — Schema (one migration)

- [x] **T103** Refuse to migrate a database whose deck belongs to more than one learner, rather
      than merging two decks the migration cannot choose between.
- [x] **T104** `deck_curators`, with RLS, a read-your-own-row policy, and no write policy at all;
      seed it with whoever owns the existing deck.
- [x] **T105** `is_deck_curator()`, `security definer` and `stable`, executable by
      `authenticated` only.
- [x] **T106** `card_states`: `suspended` and `flagged` added and backfilled from `cards`, primary
      key moved to `(learner_id, card_id)`, index for the join from `cards`.
- [x] **T107** `subjects`, `chapters`, `cards`: `learner_id` and the own-row policies dropped,
      read-for-all and curator-write policies added, `unique (external_id)` on cards, indexes
      rebuilt without the learner.
- [x] **T108** `card_coverage` recreated against the signed-in account's reviews now that cards
      carry no learner.
- [x] **T109** `submit_scheduled_review` upserts the scheduling row instead of requiring one, and
      preserves the account's own flags when it does.
- [x] **T110** `submit_drill_review` checks the card exists rather than that it is owned.
- [x] **T111** `import_cards` writes deck rows with no learner, refuses a non-curator with a
      sentence, and still writes the importer's own scheduling rows in the same transaction.

## Phase 3 — Auth

- [x] **T112** `lib/auth/sign-in.ts`: validate, call the password grant, create the settings row,
      redirect. One message for every failure.
- [x] **T113** `app/sign-in/sign-in-form.tsx` and the rewritten `page.tsx`.
- [x] **T114** Delete the Google button and the OAuth callback; drop the callback from the proxy's
      public paths.
- [x] **T115** `isCurator()` beside the auth boundary.

## Phase 4 — Queries

- [x] **T116** `getSessionQueue`: scheduling row read as a per-account embed, flags with it.
- [x] **T117** `getReadiness`: suspension read from the account's scheduling rows.
- [x] **T118** `getSettings`: the set-aside list read from the account's scheduling rows.
- [x] **T119** `getForecast`: suspension read without a join through `cards`.
- [x] **T120** `setCardFlags`: upserts the account's scheduling row, creating one for a card it
      has never seen.
- [x] **T121** `loadCardForReview`: a card with no scheduling row reviewable as a new card.
- [x] **T122** `import/supabase-store.ts`: deck inserts without a learner.
- [x] **T123** `app/api/export/route.ts`: flags merged back on to each card, so the file's shape
      does not change.

## Phase 5 — Curation in the interface

- [x] **T124** `app/import/page.tsx` explains itself to a non-curator instead of offering an
      uploader.
- [x] **T125** `importCsv` and `setExamDate` refuse a non-curator.
- [x] **T126** The navigation bar leaves Import out for a non-curator, decided by a pure function
      in `lib/nav/items.ts`.
- [x] **T127** The settings screen says the exam date is shared, and who sets it.

## Phase 6 — Tests

- [x] **T128** `tests/db/rls.test.ts`: the deck is shared, progress is not, a non-curator cannot
      write the deck, and no account can grant itself curation.
- [x] **T129** `tests/db/helpers.ts` and `tests/db/views.test.ts` against the new schema.
- [x] **T130** `tests/unit/nav.test.ts` for the curator-dependent bar.
- [x] **T131** `tests/e2e/helpers/learner.ts` seeds one deck and a curator.
- [x] **T132** `tests/e2e/sign-in.spec.ts`: sign in through the real form, which Google made
      impossible before.
- [x] **T133** `scripts/seed.mts` writes the shared deck and makes the seeded learner a curator.

## Phase 7 — Docs

- [x] **T134** README: sign-in, how an account and a curator are created, the shared-deck model,
      the migration's refusal, and the end-to-end suite now driving the real form.
