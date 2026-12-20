-- Suite 177: room leader and multiple registration types (0232).
\i services/directus/schema/migrations/20261220_0232_room_leader_multi_types.sql
\i services/directus/schema/migrations/20261220_0232_room_leader_multi_types.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_rooms'
        AND column_name = 'leader'),
    'room_leader_multi_types', 'event_rooms.leader exists');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_rooms'
        AND column_name = 'participant_categories' AND is_nullable = 'NO'),
    'room_leader_multi_types', 'event_rooms.participant_categories exists and is required');
  PERFORM test_support.assert_true(
    (SELECT column_default LIKE '%[]%' FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_rooms'
        AND column_name = 'participant_categories') IS TRUE,
    'room_leader_multi_types', 'participant_categories defaults to an empty json array');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.event_rooms'::regclass
        AND conname = 'event_rooms_leader_length')
    AND EXISTS (SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.event_rooms'::regclass
        AND conname = 'event_rooms_participant_categories_array'),
    'room_leader_multi_types', 'leader length and categories array constraints exist');
END $$;
