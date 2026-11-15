-- T051: recording a drill.
--
-- A drill writes one `reviews` row and nothing else (FR-030). That needs no
-- transaction — there is only one statement — but it does need an ownership
-- check that a plain insert cannot make. The RLS policy on `reviews` asks
-- whether the *review* belongs to the caller, not whether the card does, so a
-- direct insert could file a drill against someone else's card id. This
-- function asks the question the policy cannot.
--
-- It is also the structural half of FR-030: there is no code path from the
-- drill to `card_states` at all, so no future edit to the TypeScript store can
-- move a card by accident. The function simply has no way to.
--
-- SECURITY INVOKER, like submit_scheduled_review: it runs as the signed-in
-- learner and the RLS policies are what authorise the write.

create function submit_drill_review(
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
  -- RLS makes another learner's card invisible rather than forbidden, so a
  -- missing row is both "no such card" and "not yours".
  if not exists (
    select 1 from cards where id = p_card_id and learner_id = auth.uid()
  ) then
    raise exception 'no card % owned by the caller', p_card_id
      using errcode = 'no_data_found';
  end if;

  -- scheduled_days and revlog stay null: a drill produces no interval, and
  -- the derived views read `mode` to keep drills out of coverage and the
  -- streak. The unique index on (learner_id, client_review_id) is what makes
  -- a replayed flush safe.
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

revoke execute on function submit_drill_review from public;
grant execute on function submit_drill_review to authenticated;
