-- Spec 026: a session survives the page closing (FR-139).
--
-- One row per learner per subject, holding where that session had got to. It
-- is progress, not deck: it carries learner_id and is gated by the same policy
-- shape as card_states and reviews, so no learner can see that another has a
-- session open at all (Principle VI).
--
-- This table is NOT a second record of what was graded. `reviews` is still the
-- only source of every figure the learner sees. What lives here is the
-- arrangement — which pass, which cards are in it, how far through — which
-- `reviews` does not record and cannot be asked to, because a pass is a
-- decision the runner made rather than an event that happened.

create table study_sessions (
  -- Defaulted from the JWT so that no query in the application has to name a
  -- learner: RLS derives the owner, exactly as it does for a read. A query
  -- that forgot to filter then returns or writes nothing, rather than
  -- someone else's row.
  learner_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  subject_id uuid not null references subjects (id) on delete cascade,
  -- The local calendar day this session was worked, in the learner's own
  -- timezone (FR-141). A row from an earlier day is overwritten rather than
  -- resumed: the due dates beneath it have moved, and the streak and coverage
  -- key on the same boundary.
  day date not null,
  -- The arrangement, kept opaque: pass number, the pass's card ids in order,
  -- the grades given in it, and the client review ids of the session's grades.
  -- Opaque for the reason card_states.fsrs_card is — a shape the application
  -- owns and the database never queries on is a migration over a known shape
  -- later, rather than a schema change (research R4).
  --
  -- The index into the pass is absent on purpose. A pass is graded in order,
  -- one grade per card, so it is the number of grades; storing it as well
  -- would invite the two to disagree.
  position jsonb not null,
  -- Readiness as it stood when the session opened (FR-143), so a session
  -- interrupted any number of times still reports the movement of the whole
  -- sitting. Written once, by the server, from the same view the summary
  -- compares against — never accepted from the browser, which is what stops a
  -- learner overstating their own movement.
  baseline jsonb not null,
  updated_at timestamptz not null default now(),
  -- One live session per learner per subject, which is also FR-142's conflict
  -- rule: a phone and a desktop address the same row, and the last grade
  -- written wins.
  primary key (learner_id, subject_id)
);

alter table study_sessions enable row level security;

create policy study_sessions_own on study_sessions
  for all
  using (learner_id = auth.uid())
  with check (learner_id = auth.uid());
