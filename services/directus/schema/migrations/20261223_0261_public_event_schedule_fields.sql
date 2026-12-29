-- 0261: let the public event detail feed read check-in window fields.
--
-- /api/public/events/:id selects session_checkin_cutoff_minutes_after_start
-- and session_list_hide_minutes_after_end (added by 0247), but the two public
-- events-read policies still carried pre-0247 allowlists. Directus refused the
-- whole event query with 403, so the public route returned 503
-- public_programme_forbidden and the event schedule disappeared from the site.
-- Append the two fields to the public policies only; staff policies and
-- wildcard rows need no change.

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RETURN;
  END IF;

  UPDATE directus_permissions dp
     SET fields = concat_ws(
       ',',
       nullif(btrim(dp.fields, ','), ''),
       CASE
         WHEN dp.fields !~ '(^|,)session_checkin_cutoff_minutes_after_start(,|$)'
         THEN 'session_checkin_cutoff_minutes_after_start'
       END,
       CASE
         WHEN dp.fields !~ '(^|,)session_list_hide_minutes_after_end(,|$)'
         THEN 'session_list_hide_minutes_after_end'
       END
     )
    FROM directus_policies p
   WHERE dp.policy = p.id
     AND dp.collection = 'events'
     AND dp.action = 'read'
     AND dp.fields IS NOT NULL
     AND dp.fields <> '*'
     AND p.name IN ('afc-public-reader', 'portal-public-feed')
     AND (
       dp.fields !~ '(^|,)session_checkin_cutoff_minutes_after_start(,|$)'
       OR dp.fields !~ '(^|,)session_list_hide_minutes_after_end(,|$)'
     );
END $$;
