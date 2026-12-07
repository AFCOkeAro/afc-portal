-- 0137: before/after snapshot on verification tasks.
--
-- A completed membership form overwrites the stored row, and the review
-- task so far named only the changed fields. A reviewer comparing records
-- needs the old values too — but the overwrite already destroyed them.
-- `review_snapshot` carries `{ field: { from, to } }` for exactly the
-- fields that changed, captured before the write, so the task detail page
-- can render was-vs-now and decline can restore the `from` side.
-- Snapshots are small (changed fields only) and office-visible only.
-- Decline restores values; it never deletes history.

ALTER TABLE tasks ADD COLUMN IF NOT EXISTS review_snapshot jsonb NULL;

COMMENT ON COLUMN tasks.review_snapshot IS
  'Before/after values for member-supplied overwrites: { field: { from, to } } for changed fields only, captured before the write. Rendered on the task detail compare view; decline restores the from side.';

GRANT SELECT (review_snapshot), INSERT (review_snapshot), UPDATE (review_snapshot) ON tasks TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0137 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'tasks' AND field = 'review_snapshot'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('tasks', 'review_snapshot', 'input-code', '{"language":"json"}'::jsonb, true, false, 50, 'full',
       'Before/after values for member-supplied overwrites.');
  END IF;
END $$;
