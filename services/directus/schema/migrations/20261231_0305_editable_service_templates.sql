-- 0305: editable worship/service planner templates.
--
-- The ten built-in orders of service live in @afc/shared as defaults. This
-- table stores per-template edits (name, description, service type and the
-- ordered item list) so the Service templates page can edit them without a
-- deployment. Applying a template reads the override when present.

CREATE TABLE IF NOT EXISTS service_template_overrides (
  template_key text PRIMARY KEY CHECK (char_length(btrim(template_key)) BETWEEN 1 AND 80),
  name         text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 160),
  description  text NOT NULL DEFAULT '' CHECK (char_length(description) <= 1000),
  service_type text NOT NULL CHECK (service_type IN ('sunday', 'midweek', 'special', 'camp')),
  items        jsonb NOT NULL CHECK (jsonb_typeof(items) = 'array' AND jsonb_array_length(items) >= 1),
  updated_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

COMMENT ON TABLE service_template_overrides IS
  'Editable overrides for built-in worship planner templates (0305); items is an ordered JSON array of {title, durationMin}.';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT ON service_template_overrides TO directus_app;
    GRANT INSERT (template_key, name, description, service_type, items, updated_by, updated_at)
      ON service_template_overrides TO directus_app;
    GRANT UPDATE (name, description, service_type, items, updated_by, updated_at)
      ON service_template_overrides TO directus_app;
    GRANT DELETE ON service_template_overrides TO directus_app;
  END IF;
END $$;

REVOKE ALL ON service_template_overrides FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('service_template_overrides', 'list-checks',
     'Editable overrides for built-in worship planner templates (0305).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'service_template_overrides', v.field
    FROM (VALUES
      ('template_key'), ('name'), ('description'), ('service_type'), ('items'),
      ('updated_by'), ('created_at'), ('updated_at')
    ) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = 'service_template_overrides' AND f.field = v.field
    );
  END IF;
END $$;
