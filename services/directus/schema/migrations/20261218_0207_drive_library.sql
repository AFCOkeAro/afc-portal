-- 0207: configurable Google Drive document library links per portal module.
-- Documents remain in Google Drive; the portal lists folders/files and
-- proxies view/download. Public link-shared folders work with no server
-- credentials; private folders use Google service-account/OAuth env.

CREATE TABLE IF NOT EXISTS drive_library_links (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label       text NOT NULL CHECK (btrim(label) <> ''),
  module      text NOT NULL DEFAULT 'general'
                CHECK (module IN ('youth', 'church_office', 'worship', 'events',
                                  'welfare', 'finance', 'outreach', 'admin', 'general')),
  folder_id   text NOT NULL CHECK (folder_id ~ '^[A-Za-z0-9_-]+$'),
  description text,
  sort_order  integer NOT NULL DEFAULT 0,
  active      boolean NOT NULL DEFAULT true,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT drive_library_links_module_folder_uidx UNIQUE (module, folder_id)
);
CREATE INDEX IF NOT EXISTS drive_library_links_module_idx
  ON drive_library_links (module, sort_order, label);

COMMENT ON TABLE drive_library_links IS
  'Configured Google Drive folders shown in the portal document library (0207), grouped by module.';

GRANT SELECT, INSERT, UPDATE, DELETE ON drive_library_links TO directus_app;
REVOKE ALL ON drive_library_links FROM PUBLIC;

INSERT INTO drive_library_links (label, module, folder_id, description, sort_order, active)
VALUES
  ('WAEC/UTME checklist, guides & reports', 'youth',
   '1a46VFMrOLtuE9z44-kfvXkl0gf4iETfk',
   'Youth academic tracker guides, checklists and reports from Google Drive.',
   0, true)
ON CONFLICT (module, folder_id) DO NOTHING;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES ('drive_library_links', 'folder-open',
          'Google Drive folders linked into the portal document library (0207).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('drive_library_links','id'), ('drive_library_links','label'),
      ('drive_library_links','module'), ('drive_library_links','folder_id'),
      ('drive_library_links','description'), ('drive_library_links','sort_order'),
      ('drive_library_links','active'), ('drive_library_links','created_by'),
      ('drive_library_links','created_at'), ('drive_library_links','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
