-- Rollback for 0138: expense funding source.
--
-- Drops the scope column and its check; the Directus field row goes with
-- it. No data migration stood behind this column (default-only), so
-- nothing is stranded by the drop. The 0044 base column grants are
-- untouched: this file only removes what 0138 added.

DELETE FROM directus_fields WHERE collection = 'event_expenses' AND field = 'funding_source';

ALTER TABLE event_expenses DROP CONSTRAINT IF EXISTS event_expenses_funding_source_check;
ALTER TABLE event_expenses DROP COLUMN IF EXISTS funding_source;
