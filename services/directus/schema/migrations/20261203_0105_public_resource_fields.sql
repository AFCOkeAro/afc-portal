-- 0105: let the public resource feed read the access fields.
--
-- The public resources query filters visibility and returns session_id, but
-- the portal-public-feed policy only allowlisted the original 0054 columns.
-- Directus refused the whole query with a 503. Add the columns the feed
-- actually filters/returns.

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RAISE NOTICE 'Skipping 0105 public resource fields: Directus policy tables not present.';
    RETURN;
  END IF;
  UPDATE directus_permissions
     SET fields = fields || ',visibility,allowed_roles,session_id,created_at'
   WHERE collection = 'event_resources'
     AND action = 'read'
     AND fields <> '*'
     AND fields NOT LIKE '%visibility%';
END $$;
