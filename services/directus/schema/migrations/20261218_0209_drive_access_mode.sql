-- 0209: Drive library link access mode — private or role based (Dec 2026).
-- Private links are visible only to area administrators who manage Documents;
-- role based links are visible to the configured allowed_audiences. Existing
-- links keep their previous audience semantics as role_based.

ALTER TABLE drive_library_links
  ADD COLUMN IF NOT EXISTS access_mode text NOT NULL DEFAULT 'role_based'
    CHECK (access_mode IN ('private', 'role_based'));

COMMENT ON COLUMN drive_library_links.access_mode IS
  'private = area administrators only; role_based = allowed_audiences apply (0209).';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'drive_library_links', 'access_mode'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'drive_library_links' AND field = 'access_mode'
  );
END $$;
