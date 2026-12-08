-- Spec 023: the drill is gone, so the only way to record one is withdrawn.
--
-- What is deliberately NOT done here:
--
--   * `reviews.mode` keeps its check constraint, `('scheduled', 'drill')`.
--     The drill rows already in history stay valid, and the derived views keep
--     filtering on the column to hold drills out of coverage and the streak.
--     Narrowing the constraint would mean deleting or rewriting history to
--     satisfy it, and Principle VI reaches the past through migration, never
--     through a reset.
--   * No row is touched. A learner's review history is theirs.
--
-- Dropping the function is what makes the rule structural rather than a
-- convention: with no `submit_drill_review` to call, no future edit to the
-- TypeScript store can file a review that leaves the schedule alone.

drop function if exists submit_drill_review(uuid, uuid, smallint, timestamptz);
