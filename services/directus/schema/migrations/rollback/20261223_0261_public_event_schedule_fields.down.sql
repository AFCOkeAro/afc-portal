-- Rollback 0261: drop the two check-in-window fields from public event reads.
DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL
     OR to_regclass('public.directus_policies') IS NULL THEN
    RETURN;
  END IF;

  UPDATE directus_permissions dp
     SET fields = btrim(
       replace(
         replace(
           replace(dp.fields, ',session_checkin_cutoff_minutes_after_start', ''),
           ',session_list_hide_minutes_after_end',
           ''
         ),
         'session_checkin_cutoff_minutes_after_start,',
         ''
       ),
       ','
     )
    FROM directus_policies p
   WHERE dp.policy = p.id
     AND dp.collection = 'events'
     AND dp.action = 'read'
     AND p.name IN ('afc-public-reader', 'portal-public-feed')
     AND dp.fields LIKE '%session_checkin_cutoff_minutes_after_start%'
        OR dp.policy = p.id
           AND dp.collection = 'events'
           AND dp.action = 'read'
           AND p.name IN ('afc-public-reader', 'portal-public-feed')
           AND dp.fields LIKE '%session_list_hide_minutes_after_end%';
END $$;
