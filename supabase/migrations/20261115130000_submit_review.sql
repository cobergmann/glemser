-- T030: applying a scheduled review atomically.
--
-- The contract requires the `reviews` row and the `card_states` advance to
-- land in one transaction. supabase-js issues one statement per call, so two
-- calls could leave a review recorded against a card that never moved — and
-- the replay check would then report that event as already applied, hiding the
-- loss for good. A function is the only way to get both writes or neither.
--
-- Deliberately SECURITY INVOKER (the default, stated here because it matters):
-- the function runs as the signed-in learner, so the RLS policies on `reviews`
-- and `card_states` are what authorise the writes. There is no privileged path
-- into these tables, which is the constitution's single-enforcement-point rule.

create function submit_scheduled_review(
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

  update card_states set
    fsrs_card = p_fsrs_card,
    due = p_due,
    scheduled_days = p_scheduled_days,
    reps = p_reps,
    lapses = p_lapses,
    last_grade = p_grade,
    last_review = p_reviewed_at,
    clamped = p_clamped,
    updated_at = now()
  where card_id = p_card_id
    and learner_id = auth.uid();

  -- RLS makes another learner's card invisible rather than forbidden, so a
  -- missing row here is both "no such card" and "not yours". Raising rolls
  -- back the review inserted above.
  if not found then
    raise exception 'no card_states row for card % owned by the caller', p_card_id
      using errcode = 'no_data_found';
  end if;
end;
$$;

revoke execute on function submit_scheduled_review from public;
grant execute on function submit_scheduled_review to authenticated;
