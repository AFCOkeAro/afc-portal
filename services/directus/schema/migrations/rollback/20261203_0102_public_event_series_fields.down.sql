DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
     SET fields = replace(replace(replace(replace(replace(fields,
       ',registration_mode', ''),
       ',feedback_enabled', ''),
       ',recurrence', ''),
       ',series_id', ''),
       ',is_series', '')
   WHERE collection = 'events' AND action = 'read'
     AND fields <> '*';
END $$;
