-- Rollback for 0231: remove badge flexibility, room codes and persisted accommodation need.
DROP INDEX IF EXISTS event_rooms_event_room_code_idx;
ALTER TABLE IF EXISTS event_rooms DROP CONSTRAINT IF EXISTS event_rooms_room_code_length;
ALTER TABLE IF EXISTS event_rooms DROP COLUMN IF EXISTS room_code;
ALTER TABLE IF EXISTS event_print_jobs
  DROP COLUMN IF EXISTS room_code,
  DROP COLUMN IF EXISTS category_name;
ALTER TABLE IF EXISTS event_print_templates DROP CONSTRAINT IF EXISTS event_print_templates_extra_lines_array;
ALTER TABLE IF EXISTS event_print_templates DROP CONSTRAINT IF EXISTS event_print_templates_name_font_family_check;
ALTER TABLE IF EXISTS event_print_templates
  DROP COLUMN IF EXISTS name_font_family,
  DROP COLUMN IF EXISTS name_bold,
  DROP COLUMN IF EXISTS show_event,
  DROP COLUMN IF EXISTS show_name,
  DROP COLUMN IF EXISTS show_qr,
  DROP COLUMN IF EXISTS show_code,
  DROP COLUMN IF EXISTS show_category,
  DROP COLUMN IF EXISTS extra_lines;
ALTER TABLE IF EXISTS event_registrations DROP COLUMN IF EXISTS accommodation_needed;
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE (collection = 'event_rooms' AND field = 'room_code')
        OR (collection = 'event_print_jobs' AND field = 'room_code')
        OR (collection = 'event_print_templates' AND field IN
            ('name_font_family','name_bold','show_event','show_name','show_qr',
             'show_code','show_category','extra_lines'))
        OR (collection = 'event_registrations' AND field = 'accommodation_needed');
  END IF;
END $$;
