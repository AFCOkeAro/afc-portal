-- 0208: audience-based RBAC for Google Drive document library links (Dec 2026).
-- Empty/all_staff means every staff member can see the folder. Otherwise the
-- link is visible only to users matching one of the configured audiences
-- (pastors, youth officers, youth leaders, zonal officers, staff roles...).

ALTER TABLE drive_library_links
  ADD COLUMN IF NOT EXISTS allowed_audiences text[] NOT NULL
    DEFAULT ARRAY['all_staff']::text[];

COMMENT ON COLUMN drive_library_links.allowed_audiences IS
  'Audience keys allowed to view/download this Drive link (all_staff = everyone).';

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'drive_library_links', 'allowed_audiences'
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields
    WHERE collection = 'drive_library_links' AND field = 'allowed_audiences'
  );
END $$;
