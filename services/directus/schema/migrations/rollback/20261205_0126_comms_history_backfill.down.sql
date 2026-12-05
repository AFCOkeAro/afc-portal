-- Rollback for 0126: the comms backfill is append-only and has no safe
-- inverse. Live-logged rows share the same shape (same message refs, null
-- provider ids on email), so a DELETE cannot tell backfilled rows apart
-- from real history without risking genuine delivery records. This file
-- intentionally removes nothing; it exists so the migration/rollback gate
-- finds the pair, and it announces why there is nothing to undo.

DO $$
BEGIN
  RAISE NOTICE 'Rollback for 20261205_0126 is a no-op by design: backfilled delivery rows are indistinguishable from live-logged rows, and deleting by shape would risk genuine history. To undo, delete the specific communication headers created for the backfill window manually.';
END $$;
