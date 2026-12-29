-- Rollback 0257: remove the per-resource speaker name override.
DO $$
BEGIN
  IF to_regclass('public.event_resources') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM event_resources WHERE speaker_name_override IS NOT NULL
     ) THEN
    RAISE EXCEPTION
      'refusing to roll back resource speaker name overrides while override rows exist'
      USING ERRCODE = 'restrict_violation';
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'event_resources' AND field = 'speaker_name_override';
  END IF;
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    UPDATE directus_permissions
       SET fields = replace(fields, ',speaker_name_override', '')
     WHERE collection = 'event_resources'
       AND fields LIKE '%speaker_name_override%';
  END IF;
END $$;

ALTER TABLE event_resources
  DROP CONSTRAINT IF EXISTS event_resources_speaker_name_override_check;
ALTER TABLE event_resources
  DROP COLUMN IF EXISTS speaker_name_override;
