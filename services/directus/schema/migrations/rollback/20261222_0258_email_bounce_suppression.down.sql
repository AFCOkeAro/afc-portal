-- Rollback 0258: remove email bounce flags and audit table.
DO $$
BEGIN
  IF to_regclass('public.people') IS NOT NULL
     AND EXISTS (SELECT 1 FROM people WHERE email_bounced IS TRUE) THEN
    RAISE EXCEPTION
      'refusing to roll back email bounce suppression while bounced people exist'
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF to_regclass('public.email_bounce_events') IS NOT NULL
     AND EXISTS (SELECT 1 FROM email_bounce_events) THEN
    RAISE EXCEPTION
      'refusing to roll back email bounce suppression while bounce events exist'
      USING ERRCODE = 'restrict_violation';
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    UPDATE directus_permissions
       SET fields = replace(
         replace(
           replace(
             replace(
               replace(
                 replace(fields, ',email_bounced', ''),
                 ',email_bounced_at', ''
               ),
               ',email_bounce_type', ''
             ),
             ',email_bounce_code', ''
           ),
           ',email_bounce_reason', ''
         ),
         ',email_bounce_address', ''
       )
     WHERE collection = 'people'
       AND fields LIKE '%email_bounce%';
  END IF;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
     WHERE collection = 'people'
       AND field IN ('email_bounced', 'email_bounced_at', 'email_bounce_type',
                     'email_bounce_code', 'email_bounce_reason', 'email_bounce_address');
    DELETE FROM directus_fields WHERE collection = 'email_bounce_events';
  END IF;
  IF to_regclass('public.directus_collections') IS NOT NULL THEN
    DELETE FROM directus_collections WHERE collection = 'email_bounce_events';
  END IF;
END $$;

DROP TABLE IF EXISTS email_bounce_events;

ALTER TABLE people DROP CONSTRAINT IF EXISTS people_email_bounce_type_check;
ALTER TABLE people
  DROP COLUMN IF EXISTS email_bounced,
  DROP COLUMN IF EXISTS email_bounced_at,
  DROP COLUMN IF EXISTS email_bounce_type,
  DROP COLUMN IF EXISTS email_bounce_code,
  DROP COLUMN IF EXISTS email_bounce_reason,
  DROP COLUMN IF EXISTS email_bounce_address;
