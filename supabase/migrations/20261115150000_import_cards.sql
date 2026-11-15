-- T037: importing a batch of cards atomically.
--
-- The seed command writes cards and their scheduling state inside one
-- transaction, with the note that "a card with no state would never reach the
-- due queue". The same has to hold for the import screen, and supabase-js
-- issues one statement per call, so the two inserts are joined here instead.
--
-- Worse than invisible, in fact: a card with no `card_states` row cannot be
-- graded either, because submit_scheduled_review raises when the update
-- matches nothing. And the import is idempotent, so a re-import would skip
-- the orphaned card for ever rather than repairing it.
--
-- SECURITY INVOKER, like submit_scheduled_review: RLS authorises both inserts,
-- and `auth.uid()` is the only source of the learner id, so a caller cannot
-- write rows belonging to anyone else.

create function import_cards(p_rows jsonb) returns integer
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  v_count integer;
begin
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
      learner_id, external_id, subject_id, chapter_id, question, answer, import_batch_id
    )
    select auth.uid(), external_id, subject_id, chapter_id, question, answer, import_batch_id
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

revoke execute on function import_cards from public;
grant execute on function import_cards to authenticated;
