-- 0257: override the speaker display name on event resources (Dec 2026).
--
-- Event staff/organisers can correct how a speaker's name is shown on a
-- resource (for example adding a title or fixing a directory name) without
-- changing the global person/speaker record. Null keeps the linked speaker's
-- resolved name.

ALTER TABLE event_resources
  ADD COLUMN IF NOT EXISTS speaker_name_override text;

ALTER TABLE event_resources
  DROP CONSTRAINT IF EXISTS event_resources_speaker_name_override_check;
ALTER TABLE event_resources
  ADD CONSTRAINT event_resources_speaker_name_override_check
  CHECK (
    speaker_name_override IS NULL
    OR char_length(btrim(speaker_name_override)) BETWEEN 1 AND 200
  );

GRANT SELECT (speaker_name_override),
      INSERT (speaker_name_override),
      UPDATE (speaker_name_override)
  ON event_resources TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    UPDATE directus_permissions
       SET fields = fields || ',speaker_name_override'
     WHERE collection = 'event_resources'
       AND fields IS NOT NULL
       AND fields <> '*'
       AND NOT ('speaker_name_override' = ANY(string_to_array(fields, ',')));
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'event_resources', 'speaker_name_override'
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields
       WHERE collection = 'event_resources' AND field = 'speaker_name_override'
    );
  END IF;
END $$;
