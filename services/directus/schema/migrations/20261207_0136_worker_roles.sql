-- 0136: worker departments + appointment year on people.
--
-- The church register (sheet) records each worker's departments as
-- Pastor / Minister / Teacher / Chorister / Usher / AVS / Altar Worker
-- columns holding the appointment year. Until now the portal imported the
-- person but dropped those columns: claim approval stamped only the
-- hq_worker_id, so no profile anywhere showed role or year.
--
-- worker_roles stores display strings built by the shared formatter
-- ('Teacher (2019)', or bare 'Usher' when the cell holds no 4-digit
-- year), as a Postgres text[] exactly like people.tags (0132): same
-- array-literal writes, same JS-side matching, same tags Studio
-- interface. Structured role/year objects were rejected: JSON needs a
-- guessed Studio interface, while this reuses the proven 0129/0132
-- machinery the bulk-tag fixes already hardened.

ALTER TABLE people ADD COLUMN IF NOT EXISTS worker_roles text[] NOT NULL DEFAULT '{}';

COMMENT ON COLUMN people.worker_roles IS
  'Worker departments with appointment year, e.g. Teacher (2019). Imported from the church register sheet by WID match; stamped on worker-claim approval. Display strings from the shared formatter; bare role when the sheet cell holds no 4-digit year.';

CREATE INDEX IF NOT EXISTS people_worker_roles_idx
  ON people USING gin (worker_roles);

GRANT SELECT (worker_roles), INSERT (worker_roles), UPDATE (worker_roles) ON people TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0136 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'people' AND field = 'worker_roles'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('people', 'worker_roles', 'tags', '{}'::jsonb, false, false, 99, 'half',
       'Worker departments with appointment year, e.g. Teacher (2019).');
  END IF;
END $$;
