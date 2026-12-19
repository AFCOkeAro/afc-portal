-- 0231: flexible badge designer, room codes and persisted accommodation need (Dec 2026).
--
-- Badge designer additions: custom token lines, visibility toggles and name font
-- style; room codes on accommodation rooms and badge print jobs; check-in stores
-- whether a participant said they needed accommodation so a repeat scan does not
-- ask the same question again.

ALTER TABLE event_rooms
  ADD COLUMN IF NOT EXISTS room_code text;

ALTER TABLE event_rooms
  DROP CONSTRAINT IF EXISTS event_rooms_room_code_length;
ALTER TABLE event_rooms
  ADD CONSTRAINT event_rooms_room_code_length
  CHECK (room_code IS NULL OR char_length(btrim(room_code)) BETWEEN 1 AND 24);

CREATE INDEX IF NOT EXISTS event_rooms_event_room_code_idx
  ON event_rooms (event, lower(room_code))
  WHERE room_code IS NOT NULL;

ALTER TABLE event_print_jobs
  ADD COLUMN IF NOT EXISTS room_code text,
  ADD COLUMN IF NOT EXISTS category_name text;

ALTER TABLE event_print_templates
  ADD COLUMN IF NOT EXISTS name_font_family text NOT NULL DEFAULT 'sans',
  ADD COLUMN IF NOT EXISTS name_bold boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_event boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_name boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_qr boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_code boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS show_category boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS extra_lines jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE event_print_templates
  DROP CONSTRAINT IF EXISTS event_print_templates_name_font_family_check;
ALTER TABLE event_print_templates
  ADD CONSTRAINT event_print_templates_name_font_family_check
  CHECK (name_font_family IN ('sans', 'serif', 'mono'));

ALTER TABLE event_print_templates
  DROP CONSTRAINT IF EXISTS event_print_templates_extra_lines_array;
ALTER TABLE event_print_templates
  ADD CONSTRAINT event_print_templates_extra_lines_array
  CHECK (jsonb_typeof(extra_lines) = 'array');

ALTER TABLE event_registrations
  ADD COLUMN IF NOT EXISTS accommodation_needed boolean;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('event_rooms', 'room_code'),
      ('event_print_jobs', 'room_code'),
      ('event_print_jobs', 'category_name'),
      ('event_print_templates', 'name_font_family'),
      ('event_print_templates', 'name_bold'),
      ('event_print_templates', 'show_event'),
      ('event_print_templates', 'show_name'),
      ('event_print_templates', 'show_qr'),
      ('event_print_templates', 'show_code'),
      ('event_print_templates', 'show_category'),
      ('event_print_templates', 'extra_lines'),
      ('event_registrations', 'accommodation_needed')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    EXECUTE 'GRANT INSERT (room_code, category_name), UPDATE (room_code, category_name) ON event_print_jobs TO directus_app';
    EXECUTE 'GRANT UPDATE (accommodation_needed) ON event_registrations TO directus_app';
  END IF;
END $$;
