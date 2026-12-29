-- 0102: let the public event feed read the recurring/series flags.
--
-- The public detail and calendar now filter `is_series` and the recurring
-- event page needs registration_mode/feedback_enabled. The two public read
-- policies use explicit field allowlists, so a new field must be added there
-- or Directus refuses the whole public query.

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RAISE NOTICE 'Skipping 0102 public event field grants: Directus policy tables not present.';
    RETURN;
  END IF;

  UPDATE directus_permissions dp
     SET fields = CASE
       WHEN dp.fields = '*' THEN '*'
       WHEN dp.fields ~ '(^|,)registration_mode(,|$)' THEN dp.fields
       ELSE dp.fields || ',registration_mode,feedback_enabled,recurrence,series_id,is_series'
     END
    FROM directus_policies p
   WHERE dp.policy = p.id
     AND dp.collection = 'events'
     AND dp.action = 'read'
     AND p.name IN ('afc-public-reader', 'portal-public-feed');
END $$;
