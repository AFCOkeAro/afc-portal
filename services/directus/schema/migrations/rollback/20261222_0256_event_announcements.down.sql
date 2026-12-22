-- Rollback 0256: remove event announcements and restore the pre-telegram
-- feedback source / collaborator area constraints. Refuse while data would
-- violate the narrower constraints so rollback cannot fail halfway.

DO $$
BEGIN
  IF to_regclass('public.event_announcements') IS NOT NULL
     AND EXISTS (SELECT 1 FROM event_announcements) THEN
    RAISE EXCEPTION
      'refusing to roll back event announcements while announcement rows exist'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM event_feedback WHERE source = 'telegram') THEN
    RAISE EXCEPTION
      'refusing to roll back telegram feedback source while telegram feedback rows exist'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM event_collaborators
     WHERE areas ? 'announcements'
        OR read_only_areas ? 'announcements'
  ) THEN
    RAISE EXCEPTION
      'refusing to roll back announcements collaborator area while rows use it'
      USING ERRCODE = 'restrict_violation';
  END IF;
END $$;

ALTER TABLE event_collaborators
  DROP CONSTRAINT IF EXISTS event_collaborators_areas;
ALTER TABLE event_collaborators
  ADD CONSTRAINT event_collaborators_areas CHECK (
    jsonb_typeof(areas) = 'array'
    AND areas <@ '["details", "schedule", "speakers", "resources", "budget", "registration"]'::jsonb
  );

ALTER TABLE event_feedback
  DROP CONSTRAINT IF EXISTS event_feedback_source_check;
ALTER TABLE event_feedback
  ADD CONSTRAINT event_feedback_source_check
  CHECK (source IN ('form', 'whatsapp'));

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection = 'event_announcements';
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'event_announcements';
  END IF;
END $$;

DROP TABLE IF EXISTS event_announcements;
