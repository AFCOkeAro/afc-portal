-- Rollback 0241: drop calendar reminders, exceptions and their Directus metadata.
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NOT NULL
     AND to_regclass('public.directus_policies') IS NOT NULL THEN
    DELETE FROM directus_permissions pe
     USING directus_policies pol
     WHERE pe.policy = pol.id
       AND pe.collection = 'calendar_reminders';
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection IN ('calendar_reminders', 'calendar_reminder_exceptions');
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections
     WHERE collection IN ('calendar_reminders', 'calendar_reminder_exceptions');
  END IF;
END $$;

DROP TABLE IF EXISTS calendar_reminder_exceptions;
DROP TABLE IF EXISTS calendar_reminders;
