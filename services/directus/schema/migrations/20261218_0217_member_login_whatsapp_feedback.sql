-- 0217: member login policy field + WhatsApp event feedback collection (Dec 2026).
--
-- 1. No Access accounts are member logins (`person` link). The Directus No
--    Access Policy enumerated directus_users fields without `member_person`,
--    so /users/me with the portal login field list returned only `id` and
--    every member signed in without their person link. Add the field.
-- 2. Events get a per-event WhatsApp reply collection switch; the public form
--    stays available for email/SMS/other channels.
-- 3. event_feedback records the source channel (`form` default, `whatsapp`
--    for replies captured by the webhook).

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL
     OR to_regclass('public.directus_access') IS NULL
     OR to_regclass('public.directus_roles') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
     SET fields = fields || ',member_person'
   WHERE collection = 'directus_users'
     AND action = 'read'
     AND fields IS NOT NULL
     AND fields <> '*'
     AND NOT ('member_person' = ANY(string_to_array(fields, ',')))
     AND policy IN (
       SELECT p.id
         FROM directus_policies p
         JOIN directus_access a ON a.policy = p.id
         JOIN directus_roles r ON r.id = a.role
        WHERE r.name = 'No Access'
     );
END $$;

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS feedback_whatsapp_mode boolean NOT NULL DEFAULT false;

GRANT SELECT (feedback_whatsapp_mode),
      INSERT (feedback_whatsapp_mode),
      UPDATE (feedback_whatsapp_mode)
  ON events TO directus_app;

ALTER TABLE event_feedback
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'form';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.event_feedback'::regclass
       AND conname = 'event_feedback_source_check'
  ) THEN
    ALTER TABLE event_feedback
      ADD CONSTRAINT event_feedback_source_check
      CHECK (source IN ('form', 'whatsapp'));
  END IF;
END $$;

-- event_feedback INSERT/UPDATE are column-level grants (0056/0172).
GRANT INSERT (source), UPDATE (source) ON event_feedback TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  VALUES
    ('events', 'feedback_whatsapp_mode'),
    ('event_feedback', 'source')
  ON CONFLICT DO NOTHING;
END $$;

-- Directus policies that enumerate event / feedback fields need the new
-- columns appended or Directus hides the whole row when they are requested.
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
     SET fields = fields || ',feedback_whatsapp_mode'
   WHERE collection = 'events'
     AND action IN ('read', 'create', 'update')
     AND fields IS NOT NULL
     AND fields <> '*'
     AND NOT ('feedback_whatsapp_mode' = ANY(string_to_array(fields, ',')));
  UPDATE directus_permissions
     SET fields = fields || ',source'
   WHERE collection = 'event_feedback'
     AND action IN ('read', 'create', 'update')
     AND fields IS NOT NULL
     AND fields <> '*'
     AND NOT ('source' = ANY(string_to_array(fields, ',')));
END $$;
