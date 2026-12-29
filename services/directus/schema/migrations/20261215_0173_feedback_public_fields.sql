-- 0173: public feedback create policy gains the 0172 columns.
--
-- The portal-public-feed create permission on event_feedback enumerated
-- the original seven submission fields; inserts carrying answers /
-- ticket_code / registration were refused by Directus (500 at the
-- public proxy). Append the three columns to that policy's field list.
-- Idempotent; no-op where the policy shape differs (no such row).

DO $$
DECLARE
  v_fields text;
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  SELECT fields INTO v_fields
    FROM directus_permissions
   WHERE collection = 'event_feedback' AND action = 'create'
     AND fields IS NOT NULL AND fields <> '*'
   ORDER BY id
   LIMIT 1;
  IF v_fields IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
     SET fields = fields
       || CASE WHEN fields LIKE '%answers%' THEN '' ELSE ',answers' END
       || CASE WHEN fields LIKE '%ticket_code%' THEN '' ELSE ',ticket_code' END
       || CASE WHEN fields LIKE '%registration%' THEN '' ELSE ',registration' END
   WHERE collection = 'event_feedback' AND action = 'create'
     AND fields IS NOT NULL AND fields <> '*';
END $$;

-- The public event reads also enumerate fields: feedback_questions must
-- be readable there or the public event/feedback routes 403 on it.
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
     SET fields = fields || ',feedback_questions'
   WHERE collection = 'events' AND action = 'read'
     AND fields IS NOT NULL AND fields <> '*'
     AND fields NOT LIKE '%feedback_questions%';
END $$;
