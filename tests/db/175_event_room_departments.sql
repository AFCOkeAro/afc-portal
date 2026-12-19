-- Suite 175: event rooms can list several sharing departments (0230).
\i services/directus/schema/migrations/20261219_0230_event_room_departments.sql
\i services/directus/schema/migrations/20261219_0230_event_room_departments.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_rooms'
        AND column_name = 'department_ids' AND is_nullable = 'NO'),
    'event_room_departments', 'event_rooms.department_ids exists and is required');
  PERFORM test_support.assert_true(
    (SELECT column_default LIKE '%[]%' FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_rooms'
        AND column_name = 'department_ids') IS TRUE,
    'event_room_departments', 'department_ids defaults to an empty json array');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.event_rooms'::regclass
        AND conname = 'event_rooms_department_ids_array'),
    'event_room_departments', 'department_ids array check constraint exists');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'event_rooms', 'department_ids', 'INSERT')
    AND has_column_privilege('directus_app', 'event_rooms', 'department_ids', 'UPDATE'),
    'event_room_departments', 'directus_app can insert and update department_ids');
END $$;
