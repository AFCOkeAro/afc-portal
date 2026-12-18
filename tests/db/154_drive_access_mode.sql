\i services/directus/schema/migrations/20261218_0209_drive_access_mode.sql

DO $$
DECLARE v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='drive_library_links'
        AND column_name='access_mode' AND is_nullable='NO'
    ),
    'drive_access_mode', 'drive link access_mode column exists');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM drive_library_links
      WHERE module='youth' AND folder_id='1a46VFMrOLtuE9z44-kfvXkl0gf4iETfk'
        AND access_mode='role_based') = 1
      OR (SELECT count(*) FROM drive_library_links
           WHERE module='youth' AND folder_id='1a46VFMrOLtuE9z44-kfvXkl0gf4iETfk') = 0,
    'drive_access_mode', 'existing Drive link defaults to role based');
  INSERT INTO drive_library_links (label, module, folder_id, access_mode)
    VALUES ('Test Private 0209', 'church_office', 'folder0209private', 'private')
    RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT access_mode FROM drive_library_links WHERE id=v_id) = 'private',
    'drive_access_mode', 'private access mode writes');
  PERFORM test_support.assert_raises(NULL,
    'UPDATE drive_library_links SET access_mode=''teleported'' WHERE id='''||v_id||'''',
    '23514', 'drive_access_mode', 'unknown access mode refused');
  DELETE FROM drive_library_links WHERE id=v_id;
END $$;
