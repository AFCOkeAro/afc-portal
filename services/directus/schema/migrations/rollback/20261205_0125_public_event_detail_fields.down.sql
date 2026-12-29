-- Rollback for 0125: remove the four section fields from the portal-public
-- events-read policies.

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
     SET fields = replace(
       replace(
         replace(
           replace(fields,
             ',guidelines_url', ''),
           ',guidelines_summary', ''),
         ',event_mode', ''),
       ',meeting_link', '')
   WHERE collection = 'events'
     AND action = 'read'
     AND fields <> '*'
     AND EXISTS (
       SELECT 1 FROM directus_policies
        WHERE directus_policies.id = directus_permissions.policy
          AND directus_policies.name IN ('afc-public-reader', 'portal-public-feed')
     );
END $$;
