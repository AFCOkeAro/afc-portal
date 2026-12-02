DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
     SET fields = replace(replace(replace(fields,
       ',visibility', ''), ',allowed_roles', ''), ',session_id', '')
   WHERE collection = 'event_resources' AND action = 'read' AND fields <> '*';
END $$;
