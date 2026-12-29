-- 0193: Badge print template settings + branch/team on badge jobs (Dec 2026).
ALTER TABLE event_print_jobs
  ADD COLUMN IF NOT EXISTS branch_name text,
  ADD COLUMN IF NOT EXISTS team_name text;

CREATE TABLE IF NOT EXISTS event_print_templates (
  event            uuid PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
  label_width_mm   integer NOT NULL DEFAULT 60 CHECK (label_width_mm BETWEEN 20 AND 150),
  label_height_mm  integer NOT NULL DEFAULT 40 CHECK (label_height_mm BETWEEN 15 AND 150),
  qr_x_mm          integer NOT NULL DEFAULT 3 CHECK (qr_x_mm >= 0),
  qr_y_mm          integer NOT NULL DEFAULT 9 CHECK (qr_y_mm >= 0),
  qr_cell          integer NOT NULL DEFAULT 6 CHECK (qr_cell BETWEEN 2 AND 12),
  name_x_mm        integer NOT NULL DEFAULT 27 CHECK (name_x_mm >= 0),
  name_y_mm        integer NOT NULL DEFAULT 18 CHECK (name_y_mm >= 0),
  name_font        text NOT NULL DEFAULT '3' CHECK (name_font IN ('1','2','3','4','5')),
  show_branch      boolean NOT NULL DEFAULT true,
  show_team        boolean NOT NULL DEFAULT true,
  updated_by       uuid,
  updated_at       timestamptz NOT NULL DEFAULT now()
);
COMMENT ON TABLE event_print_templates IS
  'Per-event badge label template layout (0193): paper size, QR/name positions, font and branch/team visibility.';
GRANT SELECT, INSERT, UPDATE, DELETE ON event_print_templates TO directus_app;
REVOKE ALL ON event_print_templates FROM PUBLIC;
DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN RETURN; END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES ('event_print_templates', 'layout-template', 'Badge print template settings (0193).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field FROM (VALUES
      ('event_print_jobs','branch_name'),('event_print_jobs','team_name'),
      ('event_print_templates','event'),('event_print_templates','label_width_mm'),
      ('event_print_templates','label_height_mm'),('event_print_templates','qr_x_mm'),
      ('event_print_templates','qr_y_mm'),('event_print_templates','qr_cell'),
      ('event_print_templates','name_x_mm'),('event_print_templates','name_y_mm'),
      ('event_print_templates','name_font'),('event_print_templates','show_branch'),
      ('event_print_templates','show_team'),('event_print_templates','updated_by'),
      ('event_print_templates','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (SELECT 1 FROM directus_fields f WHERE f.collection=v.collection AND f.field=v.field);
  END IF;
END $$;
