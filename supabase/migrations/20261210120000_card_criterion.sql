-- T001: the criterion a card reaches before it may rest (FR-145).
--
-- The third definition of its kind, and it follows the first two exactly:
-- security_invoker, so `reviews`' own RLS answers for it, and defined here
-- once so that no TypeScript anywhere gets to hold a second opinion about what
-- "learned" means. `card_confidence` says the same thing in its own comment.
--
-- Three separate days, not three recalls. Rawson et al. (2018) ran precisely
-- this comparison: three correct recalls massed into one session returned 26%
-- at a week, and one correct recall in each of three sessions returned 68%.
-- Counting recalls rather than days would credit the 26% condition, and the
-- piles re-present a failed card within a sitting, so it would credit it often.
--
-- The count restarts after a failure. A card missed this morning has not
-- banked three spaced recalls of the state it is in now, whatever it banked
-- before, and FR-146 puts it back in the stack on that basis.
--
-- Drills are excluded, as they are from `card_coverage` and the streak: the
-- mode is retired but its rows are still in history, and FR-030 guaranteed
-- they achieved nothing. The day boundary is `daily_activity`'s — midnight in
-- the learner's own timezone (FR-039) — so "a separate day" means one thing in
-- this application and not two.
create view card_criterion with (security_invoker = on) as
with scheduled as (
  select
    reviews.learner_id,
    reviews.card_id,
    reviews.grade,
    reviews.reviewed_at,
    (reviews.reviewed_at at time zone learner_settings.timezone)::date as day
  from reviews
  join learner_settings on learner_settings.learner_id = reviews.learner_id
  where reviews.mode = 'scheduled'
),
failed as (
  select learner_id, card_id, max(reviewed_at) as last_failed_at
  from scheduled
  where grade < 3
  group by learner_id, card_id
)
select
  scheduled.learner_id,
  scheduled.card_id,
  count(distinct scheduled.day) filter (
    where scheduled.grade >= 3
      and scheduled.reviewed_at > coalesce(failed.last_failed_at, '-infinity'::timestamptz)
  ) as correct_days,
  -- Separate days, not lapses: a card failed three times in one evening has
  -- been failed on one day. `card_states.lapses` counts the other thing, which
  -- is why the ordering in lib/scheduler/queue.ts does not read it.
  count(distinct scheduled.day) filter (where scheduled.grade < 3) as failed_days,
  (
    count(distinct scheduled.day) filter (
      where scheduled.grade >= 3
        and scheduled.reviewed_at > coalesce(failed.last_failed_at, '-infinity'::timestamptz)
    ) >= 3
  ) as at_criterion
from scheduled
left join failed
  on failed.learner_id = scheduled.learner_id
  and failed.card_id = scheduled.card_id
group by scheduled.learner_id, scheduled.card_id, failed.last_failed_at;
