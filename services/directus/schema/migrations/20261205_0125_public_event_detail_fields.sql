-- 0125: let the public event detail feed read the newer section fields.
--
-- The portal's public event detail route (/api/public/events/:id) requests
-- guidelines_url, guidelines_summary, event_mode and meeting_link, but the
-- two portal-public events-read policies only allowlisted the original
-- columns. Directus refused the whole query with a 403, which the route
-- reports as 503 public_programme_forbidden (cause 0059) — breaking the
-- WordPress programme section, its embedded schedule JSON and the schedule
-- proxy, even for published public events with a public schedule section.
-- Add the four columns the feed actually returns.

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RAISE NOTICE 'Skipping 20261205_0125 public event detail fields: Directus policy tables not present.';
    RETURN;
  END IF;
  UPDATE directus_permissions
     SET fields = fields || ',guidelines_url,guidelines_summary,event_mode,meeting_link'
   WHERE collection = 'events'
     AND action = 'read'
     AND fields <> '*'
     AND fields NOT LIKE '%meeting_link%'
     AND EXISTS (
       SELECT 1 FROM directus_policies
        WHERE directus_policies.id = directus_permissions.policy
          AND directus_policies.name IN ('afc-public-reader', 'portal-public-feed')
     );
END $$;
