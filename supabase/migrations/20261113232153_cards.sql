-- T009: cards, and a record of each import that brought them in.
--
-- The CSV's own id is the card's permanent identity (FR-002), and the unique
-- constraint on it is what makes a re-import a no-op at the database level
-- (FR-003). lib/import/apply.ts decides the same thing in pure code so the
-- behaviour is unit-testable; this constraint is the guarantee of last resort.

create table import_batches (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references auth.users (id) on delete cascade,
  filename text not null,
  imported_at timestamptz not null default now(),
  added integer not null default 0 check (added >= 0),
  skipped integer not null default 0 check (skipped >= 0),
  -- [{ id, line, reason }] exactly as reported to the learner (FR-004, FR-006).
  rejected jsonb not null default '[]'::jsonb
);

alter table import_batches enable row level security;

create policy import_batches_own on import_batches
  for all
  using (learner_id = auth.uid())
  with check (learner_id = auth.uid());

create index import_batches_learner_time_idx
  on import_batches (learner_id, imported_at desc);

create table cards (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references auth.users (id) on delete cascade,
  -- The `id` column of the weekly CSV. Unique forever, never reused.
  external_id bigint not null,
  subject_id uuid not null references subjects (id) on delete cascade,
  chapter_id uuid not null references chapters (id) on delete cascade,
  question text not null check (length(btrim(question)) > 0),
  answer text not null check (length(btrim(answer)) > 0),
  -- Suspended cards leave the due queue but still count as not confident in
  -- readiness figures (FR-008).
  suspended boolean not null default false,
  flagged boolean not null default false,
  import_batch_id uuid references import_batches (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (learner_id, external_id)
);

alter table cards enable row level security;

create policy cards_own on cards
  for all
  using (learner_id = auth.uid())
  with check (learner_id = auth.uid());

create index cards_learner_subject_idx on cards (learner_id, subject_id);
create index cards_learner_chapter_idx on cards (learner_id, chapter_id);
