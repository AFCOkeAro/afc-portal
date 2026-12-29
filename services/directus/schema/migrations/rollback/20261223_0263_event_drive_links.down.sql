-- rollback/20261223_0263_event_drive_links.down.sql
-- Reversal for 20261223_0263_event_drive_links.sql (batch 61).

DO $$
BEGIN
  IF to_regclass('public.event_collaborators') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM event_collaborators
        WHERE areas @> '["drive"]'::jsonb
     ) THEN
    RAISE EXCEPTION
      'refusing to roll back event_drive_links: collaborator rows still carry the drive area. Remove drive access first.';
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'event_drive_links';
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields WHERE collection = 'event_drive_links';
  END IF;
END $$;

DROP TABLE IF EXISTS event_drive_links;

DO $$
BEGIN
  IF to_regclass('public.event_collaborators') IS NOT NULL THEN
    ALTER TABLE event_collaborators
      DROP CONSTRAINT IF EXISTS event_collaborators_areas;
    ALTER TABLE event_collaborators
      ADD CONSTRAINT event_collaborators_areas CHECK (
        jsonb_typeof(areas) = 'array'
        AND areas <@ '["details", "schedule", "speakers", "resources", "budget", "registration", "announcements"]'::jsonb
      );
  END IF;
END $$;
