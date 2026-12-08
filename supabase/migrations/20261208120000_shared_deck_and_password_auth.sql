-- T103–T111: one deck, many learners.
--
-- The application was built for one learner, so every table carried
-- learner_id: the deck was that learner's property as much as their history
-- was. Spec 022 separates the two. Content becomes one deck that every
-- signed-in account reads and only a curator writes; progress — scheduling
-- state, history, suspensions, flags — stays scoped to the account, which is
-- the only thing being gated.
--
-- `card_states` is where that line is drawn. Its primary key becomes
-- (learner_id, card_id), one row per account per card, and it takes over
-- `suspended` and `flagged` from `cards`, which must now hold no per-learner
-- state at all (FR-089).
--
-- A card with no row for the signed-in account is unseen and due (FR-087).
-- That is deliberate and it is what makes a shared deck cheap: nothing has to
-- fan out rows to every account when a card is imported, which would need a
-- privileged read of auth.users that the constitution's single-enforcement-
-- point rule does not allow. `submit_scheduled_review` creates the row on the
-- first grade; `lib/scheduler/queue.ts` has treated a missing row as new since
-- the day it was written.

-- T103: refuse rather than merge.
--
-- Dropping learner_id from a deck that two accounts have written would silently
-- merge them, and the unique constraint on external_id would then fail at an
-- arbitrary row with nothing said about why. There is no way to choose between
-- two decks in SQL, so this stops and says so.
do $$
declare
  v_owners integer;
begin
  select count(*) into v_owners from (
    select distinct learner_id from subjects
    union
    select distinct learner_id from chapters
    union
    select distinct learner_id from cards
  ) owners;

  if v_owners > 1 then
    raise exception
      'this database holds % learners'' decks; spec 022 makes the deck shared and cannot '
      'choose between them. Decide which deck is the shared one, delete the others, then '
      'run this migration.', v_owners;
  end if;
end $$;

-- T104: who may write the deck.
--
-- There is no insert, update or delete policy on this table, and that absence
-- is the feature (FR-091): an account can read whether it curates and has no
-- statement available that would make it one. Rows are added with the service
-- role, in the dashboard — see the README.
create table deck_curators (
  learner_id uuid primary key references auth.users (id) on delete cascade,
  added_at timestamptz not null default now()
);

alter table deck_curators enable row level security;

create policy deck_curators_read_own on deck_curators
  for select
  to authenticated
  using (learner_id = auth.uid());

-- Whoever owns the deck today keeps it. Nothing is hardcoded: the existing
-- rows say who it is, and a database with no deck yet gets no curator, which
-- the README explains how to fix.
insert into deck_curators (learner_id)
select distinct learner_id from subjects
union
select distinct learner_id from cards
on conflict (learner_id) do nothing;

-- T105: the check the deck's policies call.
--
-- SECURITY DEFINER because a policy on `cards` that read `deck_curators`
-- directly would be subject to that table's own policy, which is the recursion
-- Supabase's own guidance avoids this way. It reads one boolean about the
-- caller and grants no access to anything else.
create function is_deck_curator() returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select exists (select 1 from deck_curators where learner_id = auth.uid());
$$;

revoke execute on function is_deck_curator from public;
grant execute on function is_deck_curator to authenticated;

-- T106: one scheduling row per account per card.
--
-- The flags move here before `cards` loses them, so the backfill has somewhere
-- to read from.
alter table card_states
  add column suspended boolean not null default false,
  add column flagged boolean not null default false;

update card_states
set suspended = cards.suspended,
    flagged = cards.flagged
from cards
where cards.id = card_states.card_id;

alter table card_states drop constraint card_states_pkey;
alter table card_states add primary key (learner_id, card_id);

-- The queue reads states through the card, so the join needs its own index now
-- that card_id is no longer a primary key on its own.
create index card_states_card_idx on card_states (card_id);

-- The set-aside list on the settings screen reads this table rather than
-- `cards`, and only ever for the signed-in account.
create index card_states_flags_idx on card_states (learner_id)
  where suspended or flagged;

-- T108: the view has to go before the column it reads does.
drop view card_coverage;

-- T107: the deck.
--
-- The own-row policies are dropped first: Postgres refuses to drop a column a
-- policy depends on, and dropping them explicitly is clearer than a CASCADE
-- that takes whatever it finds. Dropping learner_id then takes its unique
-- constraints and indexes with it.
drop policy subjects_own on subjects;
drop policy chapters_own on chapters;
drop policy cards_own on cards;

alter table subjects drop column learner_id;
alter table chapters drop column learner_id;
alter table cards
  drop column learner_id,
  drop column suspended,
  drop column flagged;

-- A subject is now named once for everyone, and a card's CSV id is unique
-- across the whole deck — which makes the import's idempotence global rather
-- than per learner (FR-088).
alter table subjects add constraint subjects_name_key unique (name);
alter table cards add constraint cards_external_id_key unique (external_id);

create index chapters_subject_idx on chapters (subject_id);
create index cards_subject_idx on cards (subject_id);
create index cards_chapter_idx on cards (chapter_id);

-- Read by everyone signed in, written only by a curator. Two policies rather
-- than one: permissive policies are OR-ed, so the read stands on its own and
-- the write stands on `is_deck_curator()` alone.
create policy subjects_read_all on subjects
  for select to authenticated using (true);

create policy subjects_curate on subjects
  for all to authenticated
  using (is_deck_curator())
  with check (is_deck_curator());

create policy chapters_read_all on chapters
  for select to authenticated using (true);

create policy chapters_curate on chapters
  for all to authenticated
  using (is_deck_curator())
  with check (is_deck_curator());

create policy cards_read_all on cards
  for select to authenticated using (true);

create policy cards_curate on cards
  for all to authenticated
  using (is_deck_curator())
  with check (is_deck_curator());

-- T108: covered, for the signed-in account.
--
-- `cards` no longer says whose it is, so the account comes from the session.
-- The `exists` is scoped twice over: by auth.uid() in the view and by the RLS
-- policy on `reviews`, which a security_invoker view applies to the caller.
-- Still one row per card, so uncovered cards can be counted by their absence
-- from the covered set.
create view card_coverage with (security_invoker = on) as
select
  cards.id as card_id,
  auth.uid() as learner_id,
  exists (
    select 1
    from reviews
    where reviews.card_id = cards.id
      and reviews.learner_id = auth.uid()
      and reviews.mode = 'scheduled'
      and reviews.grade >= 3
  ) as is_covered
from cards;

-- T109: a scheduled review, when the account may have no row for the card yet.
--
-- The update became an insert ... on conflict for one reason: a card imported
-- before this account existed has no scheduling row, and the old function
-- raised on exactly that case. The first grade is where the row legitimately
-- comes from.
--
-- `suspended` and `flagged` are absent from the update list on purpose. They
-- belong to the learner, not to this review, and listing them would reset a
-- suspension every time a card was graded.
create or replace function submit_scheduled_review(
  p_card_id uuid,
  p_client_review_id uuid,
  p_grade smallint,
  p_reviewed_at timestamptz,
  p_fsrs_card jsonb,
  p_due timestamptz,
  p_scheduled_days double precision,
  p_reps integer,
  p_lapses integer,
  p_clamped boolean,
  p_revlog jsonb
) returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  -- The deck is shared, so this is now only "no such card" — there is no
  -- longer anyone else's card to confuse it with. Checked before the insert
  -- so the error names the cause rather than a foreign key.
  if not exists (select 1 from cards where id = p_card_id) then
    raise exception 'no card %', p_card_id using errcode = 'no_data_found';
  end if;

  -- The unique index on (learner_id, client_review_id) is what makes a
  -- replayed flush safe. It raises here rather than being checked first,
  -- because a check-then-insert race would let two flushes both pass.
  insert into reviews (
    learner_id, card_id, client_review_id, grade, mode,
    reviewed_at, scheduled_days, revlog
  )
  values (
    auth.uid(), p_card_id, p_client_review_id, p_grade, 'scheduled',
    p_reviewed_at, p_scheduled_days, p_revlog
  );

  insert into card_states (
    learner_id, card_id, fsrs_card, due, scheduled_days,
    reps, lapses, last_grade, last_review, clamped
  )
  values (
    auth.uid(), p_card_id, p_fsrs_card, p_due, p_scheduled_days,
    p_reps, p_lapses, p_grade, p_reviewed_at, p_clamped
  )
  on conflict (learner_id, card_id) do update set
    fsrs_card = excluded.fsrs_card,
    due = excluded.due,
    scheduled_days = excluded.scheduled_days,
    reps = excluded.reps,
    lapses = excluded.lapses,
    last_grade = excluded.last_grade,
    last_review = excluded.last_review,
    clamped = excluded.clamped,
    updated_at = now();
end;
$$;

-- T110: a drill.
--
-- The ownership question this used to ask no longer exists: every card belongs
-- to the deck. What is left is whether the card exists at all, which the RLS
-- policy on `reviews` cannot ask on its own.
create or replace function submit_drill_review(
  p_card_id uuid,
  p_client_review_id uuid,
  p_grade smallint,
  p_reviewed_at timestamptz
) returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if not exists (select 1 from cards where id = p_card_id) then
    raise exception 'no card %', p_card_id using errcode = 'no_data_found';
  end if;

  -- scheduled_days and revlog stay null: a drill produces no interval, and
  -- the derived views read `mode` to keep drills out of coverage and the
  -- streak. There is still no code path from here to `card_states` (FR-030).
  insert into reviews (
    learner_id, card_id, client_review_id, grade, mode,
    reviewed_at, scheduled_days, revlog
  )
  values (
    auth.uid(), p_card_id, p_client_review_id, p_grade, 'drill',
    p_reviewed_at, null, null
  );
end;
$$;

-- T111: importing into the shared deck.
--
-- Cards no longer carry a learner; the scheduling rows this writes are the
-- importer's own, which is both correct and the cheapest way to leave the
-- curator's deck in the state the old function left it in. Every other account
-- picks the cards up as unseen (FR-087).
--
-- The curator check is a sentence rather than an RLS failure. The policy on
-- `cards` would refuse the insert anyway — this function is SECURITY INVOKER,
-- so the policies are still the enforcement — but "new row violates row-level
-- security policy" is not an answer anyone can act on.
create or replace function import_cards(p_rows jsonb) returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
  if not is_deck_curator() then
    raise exception 'only a deck curator may import cards'
      using errcode = 'insufficient_privilege';
  end if;

  with input as (
    select * from jsonb_to_recordset(p_rows) as row (
      external_id bigint,
      subject_id uuid,
      chapter_id uuid,
      question text,
      answer text,
      import_batch_id uuid,
      fsrs_card jsonb,
      due timestamptz
    )
  ),
  inserted as (
    insert into cards (
      external_id, subject_id, chapter_id, question, answer, import_batch_id
    )
    select external_id, subject_id, chapter_id, question, answer, import_batch_id
    from input
    returning id, external_id
  ),
  states as (
    insert into card_states (card_id, learner_id, fsrs_card, due)
    select inserted.id, auth.uid(), input.fsrs_card, input.due
    from inserted
    join input on input.external_id = inserted.external_id
    returning card_id
  )
  select count(*) into v_count from states;

  return v_count;
end;
$$;
