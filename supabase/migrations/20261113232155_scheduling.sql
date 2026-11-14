-- T010: scheduling state and the review history.
--
-- card_states holds one row per card: the FSRS card kept opaque as jsonb, plus
-- the few fields the application actually queries on. Keeping it opaque means a
-- future FSRS model upgrade is a migration over a known shape rather than a
-- schema change and a history reset (research R4, Principle VI).
--
-- reviews is append-only. It is the record from which every figure the learner
-- sees is derived, so nothing else may be treated as the source of truth.

create table card_states (
  card_id uuid primary key references cards (id) on delete cascade,
  learner_id uuid not null references auth.users (id) on delete cascade,
  -- The ts-fsrs card. Its dueAt and lastReviewAt come back from jsonb as
  -- strings, which the library rejects, so lib/scheduler rehydrates them
  -- before use (research R4).
  fsrs_card jsonb not null,
  -- Denormalised from fsrs_card for querying; the due queue depends on this.
  due timestamptz not null,
  -- Fractional: FSRS-7 returns intervals like 4.7777 days.
  scheduled_days double precision not null default 0 check (scheduled_days >= 0),
  reps integer not null default 0 check (reps >= 0),
  lapses integer not null default 0 check (lapses >= 0),
  -- Null while the card is unseen. 1 = Again .. 4 = Easy.
  last_grade smallint check (last_grade between 1 and 4),
  last_review timestamptz,
  -- True when the subject's exam date shortened this interval. Reported by
  -- comparing against what FSRS would have done unconstrained, not inferred.
  clamped boolean not null default false,
  updated_at timestamptz not null default now()
);

alter table card_states enable row level security;

create policy card_states_own on card_states
  for all
  using (learner_id = auth.uid())
  with check (learner_id = auth.uid());

-- The one index the due queue depends on.
create index card_states_due_idx on card_states (learner_id, due);

create table reviews (
  id bigint generated always as identity primary key,
  learner_id uuid not null references auth.users (id) on delete cascade,
  card_id uuid not null references cards (id) on delete cascade,
  -- Minted on the device, one per grading event. This is what makes the
  -- offline grade buffer safe to replay: a repeated flush is rejected here
  -- rather than by hopeful application logic (FR-031).
  client_review_id uuid not null,
  grade smallint not null check (grade between 1 and 4),
  -- 'drill' reviews are logged but never reschedule the card (FR-030).
  mode text not null check (mode in ('scheduled', 'drill')),
  reviewed_at timestamptz not null,
  -- Null for drills, which produce no interval.
  scheduled_days double precision,
  revlog jsonb,
  unique (learner_id, client_review_id)
);

alter table reviews enable row level security;

create policy reviews_own on reviews
  for all
  using (learner_id = auth.uid())
  with check (learner_id = auth.uid());

create index reviews_learner_time_idx on reviews (learner_id, reviewed_at desc);
create index reviews_card_idx on reviews (card_id);

-- Coverage asks whether a card has ever been answered Good or Easy in a
-- scheduled review; this makes that lookup an index scan rather than a filter
-- over the whole history.
create index reviews_coverage_idx on reviews (card_id, grade)
  where mode = 'scheduled';
