-- T008: the learner, their subjects and the chapters within them.
--
-- Subjects and chapters are derived from imported data (FR-010); the exam date
-- is the one thing the learner sets by hand, and it is what the whole scheduler
-- bends around (FR-021).
--
-- Every table carries learner_id with its RLS policy in this same file, as the
-- constitution's workflow rules require.

create table learner_settings (
  learner_id uuid primary key references auth.users (id) on delete cascade,
  -- IANA name. The day boundary is midnight here, so a laptop and a phone in
  -- different places still agree on what "today" is (FR-039).
  timezone text not null default 'Europe/London',
  created_at timestamptz not null default now()
);

alter table learner_settings enable row level security;

create policy learner_settings_own on learner_settings
  for all
  using (learner_id = auth.uid())
  with check (learner_id = auth.uid());

create table subjects (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  -- Null until the learner sets it. A subject with no exam date schedules
  -- unclamped and ranks after the dated ones (FR-016, FR-020).
  exam_date date,
  created_at timestamptz not null default now(),
  unique (learner_id, name)
);

alter table subjects enable row level security;

create policy subjects_own on subjects
  for all
  using (learner_id = auth.uid())
  with check (learner_id = auth.uid());

create table chapters (
  id uuid primary key default gen_random_uuid(),
  learner_id uuid not null references auth.users (id) on delete cascade,
  subject_id uuid not null references subjects (id) on delete cascade,
  name text not null check (length(btrim(name)) > 0),
  created_at timestamptz not null default now(),
  unique (subject_id, name)
);

alter table chapters enable row level security;

create policy chapters_own on chapters
  for all
  using (learner_id = auth.uid())
  with check (learner_id = auth.uid());

create index chapters_learner_subject_idx on chapters (learner_id, subject_id);
