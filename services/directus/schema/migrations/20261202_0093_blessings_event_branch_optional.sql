-- 0093: event blessings may be branchless (board direction 2026-12-02).
--
-- An event-wide blessing belongs to the programme, not to a branch. The
-- public/event form should not force staff to pick a branch for an event
-- blessing. branch stays populated when the event has a branch or when the
-- caller supplies one; it is nullable only for rows linked to an event, so a
-- blessing can never be completely scopeless.

ALTER TABLE blessings ALTER COLUMN branch DROP NOT NULL;

ALTER TABLE blessings
  DROP CONSTRAINT IF EXISTS blessings_branch_or_event_check;
ALTER TABLE blessings
  ADD CONSTRAINT blessings_branch_or_event_check
  CHECK (branch IS NOT NULL OR event IS NOT NULL);

COMMENT ON COLUMN blessings.branch IS
  'Branch scope for branch/service blessings. NULL is allowed only for an event-linked blessing (event IS NOT NULL); the event page query is scoped by the event.';
