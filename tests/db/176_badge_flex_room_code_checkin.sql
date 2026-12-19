-- Suite 176: flexible badge layout, room codes and persisted accommodation need (0231).
\i services/directus/schema/migrations/20261219_0231_badge_flex_room_code_checkin.sql
\i services/directus/schema/migrations/20261219_0231_badge_flex_room_code_checkin.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_rooms'
        AND column_name = 'room_code'),
    'badge_flex_room_code_checkin', 'event_rooms.room_code exists');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_jobs'
        AND column_name = 'room_code')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_jobs'
        AND column_name = 'category_name'),
    'badge_flex_room_code_checkin', 'print jobs carry room_code and category_name');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_print_jobs', 'room_code', 'INSERT')
    AND has_column_privilege('directus_app', 'event_print_jobs', 'category_name', 'INSERT')
    AND has_column_privilege('directus_app', 'event_print_jobs', 'room_code', 'UPDATE')
    AND has_column_privilege('directus_app', 'event_print_jobs', 'category_name', 'UPDATE'),
    'badge_flex_room_code_checkin', 'directus_app can insert/update job room_code and category_name');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_templates'
        AND column_name = 'name_font_family' AND is_nullable = 'NO')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_templates'
        AND column_name = 'name_bold' AND is_nullable = 'NO')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_templates'
        AND column_name = 'show_event' AND is_nullable = 'NO')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_templates'
        AND column_name = 'show_name' AND is_nullable = 'NO')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_templates'
        AND column_name = 'show_qr' AND is_nullable = 'NO')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_templates'
        AND column_name = 'show_code' AND is_nullable = 'NO')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_templates'
        AND column_name = 'show_category' AND is_nullable = 'NO')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_print_templates'
        AND column_name = 'extra_lines' AND is_nullable = 'NO'),
    'badge_flex_room_code_checkin', 'event_print_templates has flexible layout columns');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.event_print_templates'::regclass
        AND conname = 'event_print_templates_name_font_family_check')
    AND EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.event_print_templates'::regclass
        AND conname = 'event_print_templates_extra_lines_array'),
    'badge_flex_room_code_checkin', 'template font-family and extra_lines constraints exist');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_registrations'
        AND column_name = 'accommodation_needed')
    AND has_column_privilege('directus_app', 'event_registrations', 'accommodation_needed', 'UPDATE'),
    'badge_flex_room_code_checkin', 'event_registrations.accommodation_needed exists with update grant');
END $$;
