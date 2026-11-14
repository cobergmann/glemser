# Data Model: Exam-Driven Flashcards

**Phase 1 output** | **Date**: 2026-11-13 | **Plan**: [plan.md](./plan.md)

Supabase Postgres. Every table carries `learner_id` and an RLS policy committed in the same
migration file as the table, per the constitution's workflow rules.

## Entity mapping

| Spec entity      | Table                               | Note                                                                           |
| ---------------- | ----------------------------------- | ------------------------------------------------------------------------------ |
| Learner          | `learner_settings` (+ `auth.users`) | Identity is Supabase Auth; this table holds the timezone that defines "today". |
| Subject          | `subjects`                          | Derived from imported data; holds the optional exam date.                      |
| Chapter          | `chapters`                          | Derived from imported data.                                                    |
| Card             | `cards`                             | `external_id` is the CSV `id` and the permanent identity.                      |
| Scheduling State | `card_states`                       | One row per card; FSRS state kept opaque as `jsonb`.                           |
| Review           | `reviews`                           | Append-only; one row per grading event.                                        |
| Session          | not a table                         | A session is a client-side run; its summary is computed from `reviews`.        |
| Import Batch     | `import_batches`                    | What each upload added, skipped and rejected.                                  |
| Daily Activity   | `daily_activity` view               | Derived from `reviews`, never stored (Principle V).                            |

## Schema

```sql
create table learner_settings (
  learner_id uuid primary key references auth.users(id) on delete cascade,
  timezone   text not null default 'Europe/London',
  created_at timestamptz not null default now()
);

create table subjects (
  id         uuid primary key default gen_random_uuid(),
  learner_id uuid not null references auth.users(id) on delete cascade,
  name       text not null,
  exam_date  date,
  created_at timestamptz not null default now(),
  unique (learner_id, name)
);

create table chapters (
  id         uuid primary key default gen_random_uuid(),
  learner_id uuid not null references auth.users(id) on delete cascade,
  subject_id uuid not null references subjects(id) on delete cascade,
  name       text not null,
  unique (subject_id, name)
);

create table import_batches (
  id          uuid primary key default gen_random_uuid(),
  learner_id  uuid not null references auth.users(id) on delete cascade,
  filename    text not null,
  imported_at timestamptz not null default now(),
  added       int  not null default 0,
  skipped     int  not null default 0,
  rejected    jsonb not null default '[]'::jsonb
);

create table cards (
  id              uuid primary key default gen_random_uuid(),
  learner_id      uuid not null references auth.users(id) on delete cascade,
  external_id     bigint not null,
  subject_id      uuid not null references subjects(id) on delete cascade,
  chapter_id      uuid not null references chapters(id) on delete cascade,
  question        text not null check (length(btrim(question)) > 0),
  answer          text not null check (length(btrim(answer))   > 0),
  suspended       boolean not null default false,
  flagged         boolean not null default false,
  import_batch_id uuid references import_batches(id),
  created_at      timestamptz not null default now(),
  unique (learner_id, external_id)
);

create table card_states (
  card_id        uuid primary key references cards(id) on delete cascade,
  learner_id     uuid not null references auth.users(id) on delete cascade,
  fsrs_card      jsonb not null,
  due            timestamptz not null,
  scheduled_days double precision not null default 0,
  reps           int  not null default 0,
  lapses         int  not null default 0,
  last_grade     smallint check (last_grade between 1 and 4),
  last_review    timestamptz,
  clamped        boolean not null default false,
  updated_at     timestamptz not null default now()
);

create table reviews (
  id               bigint generated always as identity primary key,
  learner_id       uuid not null references auth.users(id) on delete cascade,
  card_id          uuid not null references cards(id) on delete cascade,
  client_review_id uuid not null,
  grade            smallint not null check (grade between 1 and 4),
  mode             text not null check (mode in ('scheduled','drill')),
  reviewed_at      timestamptz not null,
  scheduled_days   double precision,
  revlog           jsonb,
  unique (learner_id, client_review_id)
);
```

### Why `fsrs_card` is opaque

`ts-fsrs` v6 supports FSRS-3 through FSRS-7, and FSRS-7 carries memory state fields
(`stability`, `stabilityFast`, `difficulty`) that earlier models do not. Storing the
library's card object as `jsonb` and denormalising only what the application queries on
(`due`, `scheduled_days`, `reps`, `lapses`, `last_grade`) means an FSRS model upgrade is a
data migration over a known shape rather than a schema change plus a history reset. This is
Principle VI in practice.

`scheduled_days` is `double precision` rather than an integer because FSRS-7 returns
fractional intervals — a new card graded Good comes back at 4.7777 days, not 5. Rounding it
to an integer at the storage boundary would make the stored interval disagree with the stored
`due`, and the confidence predicate reads `scheduled_days`.

### Why `client_review_id`

The grade buffer (FR-031) may replay a flush after a connection drop. The device generates
one UUID per grading event, so `unique (learner_id, client_review_id)` makes the flush
idempotent: a replayed grade is rejected by the database, not by hopeful application logic.

## Row Level Security

Enabled on all seven tables, with the same shape:

```sql
alter table cards enable row level security;

create policy cards_own on cards
  for all
  using      (learner_id = auth.uid())
  with check (learner_id = auth.uid());
```

Views are created `with (security_invoker = on)` so the underlying tables' policies apply to
the caller rather than the view owner.

## Indexes

```sql
create index chapters_learner_subject_idx on chapters (learner_id, subject_id);
create index cards_learner_subject_idx    on cards (learner_id, subject_id);
create index cards_learner_chapter_idx    on cards (learner_id, chapter_id);
create index card_states_due_idx          on card_states (learner_id, due);
create index reviews_learner_time_idx     on reviews (learner_id, reviewed_at desc);
create index reviews_card_idx             on reviews (card_id);
create index import_batches_learner_time_idx
  on import_batches (learner_id, imported_at desc);

-- Coverage asks whether a card was ever answered Good or Easy in a scheduled
-- review, so that lookup is an index scan rather than a filter over history.
create index reviews_coverage_idx on reviews (card_id, grade)
  where mode = 'scheduled';
```

`card_states (learner_id, due)` is the one index the due queue depends on. The others support
readiness aggregation and session summaries.

## Derived definitions

These live in SQL so that the figures the learner sees cannot drift from the review history.

**Confident** (FR-023) — interval of 21 days or more, and the last review was not a lapse:

```sql
create view card_confidence with (security_invoker = on) as
select cs.card_id,
       cs.learner_id,
       (cs.scheduled_days >= 21 and coalesce(cs.last_grade, 1) > 1) as is_confident
from card_states cs;
```

**Covered** — a card has had at least one successful scheduled review, which is the exam
readiness bar (SC-001):

```sql
create view card_coverage with (security_invoker = on) as
select c.id as card_id,
       c.learner_id,
       exists (
         select 1 from reviews r
         where r.card_id = c.id and r.mode = 'scheduled' and r.grade >= 3
       ) as is_covered
from cards c;
```

**Daily activity** (FR-040, FR-042) — grouped by midnight in the learner's own timezone:

```sql
create view daily_activity with (security_invoker = on) as
select r.learner_id,
       (r.reviewed_at at time zone s.timezone)::date as day,
       count(*) filter (where r.mode = 'scheduled') as scheduled_reviews,
       count(*) filter (where r.mode = 'drill') as drill_reviews
from reviews r
join learner_settings s on s.learner_id = r.learner_id
group by 1, 2;
```

`drill_reviews` is carried so the end-of-session summary can report cramming separately
without a second query. It deliberately plays no part in the streak.

The streak is the run of consecutive days ending today (or yesterday) present in this view
with `scheduled_reviews > 0`. Drills do not sustain a streak, because the streak tracks
scheduled review.

## Required pace

For each subject with a future exam date, where `days_left = greatest(1, exam_date - today)`
and `uncovered` counts unsuspended cards that are not yet covered:

```text
required_pace = ceil(uncovered / days_left)
daily_target  = due_today + sum(required_pace) over subjects with a future exam
```

`due_today` counts `card_states.due <= end of today`, which is what the learner must clear to
stay on the schedule FSRS has set. The sum of `required_pace` adds the share of unseen cards
needed to cover each exam. Against today's deck this yields roughly four unseen cards a day
for the two December subjects, plus whatever is due.

A **shortfall** (FR-026) is reported when `required_pace` exceeds `PRACTICAL_DAILY_CEILING`,
a single named constant set to 40 cards per subject per day. This is a judgement call about
what a person can actually sustain, not a derived figure, and it is kept as one constant so
it can be changed in one place.
