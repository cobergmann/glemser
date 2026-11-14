-- T011: the definitions behind every figure the learner is shown.
--
-- These are views, not stored counters. A counter can drift from the history it
-- claims to summarise; a view cannot. That is the constitution's fifth
-- principle in practice: progress may never be overstated.
--
-- All three are security_invoker, so the underlying tables' RLS policies apply
-- to the caller rather than to the view's owner.

-- Confident: a 21-day interval or longer, and the last answer was not a lapse
-- (FR-023). This is the single definition; there is no second one in
-- TypeScript to disagree with it.
create view card_confidence with (security_invoker = on) as
select
  card_states.card_id,
  card_states.learner_id,
  (card_states.scheduled_days >= 21 and coalesce(card_states.last_grade, 1) > 1)
    as is_confident
from card_states;

-- Covered: answered Good or Easy at least once in a scheduled review. This is
-- the exam readiness bar (SC-001) — full maturity on every card before
-- December is not achievable and is not the target.
create view card_coverage with (security_invoker = on) as
select
  cards.id as card_id,
  cards.learner_id,
  exists (
    select 1
    from reviews
    where reviews.card_id = cards.id
      and reviews.mode = 'scheduled'
      and reviews.grade >= 3
  ) as is_covered
from cards;

-- Daily activity, grouped by midnight in the learner's own timezone (FR-039).
-- Drills do not appear in the count: the streak tracks scheduled review, so
-- cramming cannot sustain it (FR-040).
create view daily_activity with (security_invoker = on) as
select
  reviews.learner_id,
  (reviews.reviewed_at at time zone learner_settings.timezone)::date as day,
  count(*) filter (where reviews.mode = 'scheduled') as scheduled_reviews,
  count(*) filter (where reviews.mode = 'drill') as drill_reviews
from reviews
join learner_settings on learner_settings.learner_id = reviews.learner_id
group by reviews.learner_id, 2;
