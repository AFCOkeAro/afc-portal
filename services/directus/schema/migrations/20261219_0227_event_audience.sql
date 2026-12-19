-- 0227: explicit youth-only event audience flag (Dec 2026).
ALTER TABLE events
  ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'all';
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'events_audience_check'
  ) THEN
    ALTER TABLE events
      ADD CONSTRAINT events_audience_check CHECK (audience IN ('all', 'youth'));
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'events', 'audience'
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields WHERE collection = 'events' AND field = 'audience'
    );
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    EXECUTE 'GRANT SELECT (audience), INSERT (audience), UPDATE (audience) ON events TO directus_app';
  END IF;
END $$;
