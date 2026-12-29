-- 0232: room leader and multiple registration-type allowances (Dec 2026).
ALTER TABLE event_rooms
  ADD COLUMN IF NOT EXISTS leader text,
  ADD COLUMN IF NOT EXISTS participant_categories jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE event_rooms
  DROP CONSTRAINT IF EXISTS event_rooms_leader_length;
ALTER TABLE event_rooms
  ADD CONSTRAINT event_rooms_leader_length
  CHECK (leader IS NULL OR char_length(btrim(leader)) BETWEEN 1 AND 120);

ALTER TABLE event_rooms
  DROP CONSTRAINT IF EXISTS event_rooms_participant_categories_array;
ALTER TABLE event_rooms
  ADD CONSTRAINT event_rooms_participant_categories_array
  CHECK (jsonb_typeof(participant_categories) = 'array');

UPDATE event_rooms
   SET participant_categories = jsonb_build_array(participant_category)
 WHERE participant_category IS NOT NULL
   AND participant_category <> 'any'
   AND jsonb_typeof(participant_categories) = 'array'
   AND jsonb_array_length(participant_categories) = 0;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'event_rooms', field
    FROM (VALUES ('leader'), ('participant_categories')) AS v(field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = 'event_rooms' AND f.field = v.field
    );
  END IF;
END $$;
