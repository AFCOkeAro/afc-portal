-- 0206: generic photo attachments for reports/events (stored in S3 via
-- Directus files) and Google Photo Album sync state (Dec 2026).

CREATE TABLE IF NOT EXISTS photo_attachments (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type             text NOT NULL
                            CHECK (entity_type IN
                              ('church_quarterly_report', 'youth_monthly_report',
                               'youth_special_program', 'event')),
  entity_id               uuid NOT NULL,
  file_id                 uuid NOT NULL,
  filename                text,
  mime_type               text,
  size_bytes              bigint CHECK (size_bytes IS NULL OR size_bytes >= 0),
  caption                 text,
  sort_order              integer NOT NULL DEFAULT 0,
  uploaded_by             uuid,
  google_photos_media_id  text,
  google_photos_synced_at timestamptz,
  google_photos_error     text,
  created_at              timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS photo_attachments_entity_idx
  ON photo_attachments (entity_type, entity_id, sort_order, created_at);
CREATE UNIQUE INDEX IF NOT EXISTS photo_attachments_file_uidx
  ON photo_attachments (entity_type, entity_id, file_id);

CREATE TABLE IF NOT EXISTS photo_albums (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  entity_type  text NOT NULL,
  entity_id    uuid NOT NULL,
  album_id     text NOT NULL,
  album_title  text,
  product_url  text,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT photo_albums_entity_uidx UNIQUE (entity_type, entity_id)
);

COMMENT ON TABLE photo_attachments IS
  'Report/event photo attachments (0206): Directus file ids stored in S3, with Google Photos sync state.';
COMMENT ON TABLE photo_albums IS
  'Google Photo Album mapping per report/event entity (0206).';

GRANT SELECT, INSERT, UPDATE, DELETE ON photo_attachments, photo_albums TO directus_app;
REVOKE ALL ON photo_attachments, photo_albums FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('photo_attachments', 'images',
     'Photo attachments for reports and events (0206).', false, false, 'all'),
    ('photo_albums', 'photo-album',
     'Google Photo Album mapping (0206).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('photo_attachments','id'), ('photo_attachments','entity_type'),
      ('photo_attachments','entity_id'), ('photo_attachments','file_id'),
      ('photo_attachments','filename'), ('photo_attachments','mime_type'),
      ('photo_attachments','size_bytes'), ('photo_attachments','caption'),
      ('photo_attachments','sort_order'), ('photo_attachments','uploaded_by'),
      ('photo_attachments','google_photos_media_id'),
      ('photo_attachments','google_photos_synced_at'),
      ('photo_attachments','google_photos_error'), ('photo_attachments','created_at'),
      ('photo_albums','id'), ('photo_albums','entity_type'), ('photo_albums','entity_id'),
      ('photo_albums','album_id'), ('photo_albums','album_title'),
      ('photo_albums','product_url'), ('photo_albums','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
