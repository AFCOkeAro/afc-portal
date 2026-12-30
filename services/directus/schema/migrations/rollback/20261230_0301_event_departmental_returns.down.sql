-- Rollback for 0301_event_departmental_returns.sql.

DO $$
BEGIN
  IF to_regclass('public.event_departmental_returns') IS NOT NULL
     AND EXISTS (SELECT 1 FROM event_departmental_returns) THEN
    RAISE EXCEPTION 'refusing to roll back event_departmental_returns while return rows exist';
  END IF;
END $$;

DROP TABLE IF EXISTS event_departmental_returns;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'event_departmental_returns';
  END IF;
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    DELETE FROM directus_permissions
    WHERE collection = 'event_departmental_returns';
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections
    WHERE collection = 'event_departmental_returns';
  END IF;
END $$;
