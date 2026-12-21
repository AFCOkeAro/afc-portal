-- 0250: room name and room toggle on event badges (Dec 2026).
--
-- Badge print jobs snapshot the allocated room name alongside room_code so
-- room tokens and the built-in room line work in the print agent and browser
-- badge page. The template gains a show_room toggle (default true) so room
-- details appear only for registrations with an allocated room.

ALTER TABLE event_print_jobs
  ADD COLUMN IF NOT EXISTS room_name text;

ALTER TABLE event_print_templates
  ADD COLUMN IF NOT EXISTS show_room boolean NOT NULL DEFAULT true;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('event_print_jobs', 'room_name'),
      ('event_print_templates', 'show_room')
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
    EXECUTE 'GRANT INSERT (room_name), UPDATE (room_name) ON event_print_jobs TO directus_app';
  END IF;
END $$;
