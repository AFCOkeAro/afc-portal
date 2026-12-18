\i services/directus/schema/migrations/20261218_0207_drive_library.sql

DO $$
DECLARE v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.drive_library_links') IS NOT NULL,
    'drive_library', 'drive_library_links table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.drive_library_links','SELECT')
    AND has_table_privilege('directus_app','public.drive_library_links','INSERT')
    AND has_table_privilege('directus_app','public.drive_library_links','UPDATE')
    AND has_table_privilege('directus_app','public.drive_library_links','DELETE'),
    'drive_library', 'directus_app holds CRUD on drive_library_links');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='PUBLIC'
        AND table_name='drive_library_links') = 0,
    'drive_library', 'PUBLIC holds nothing on drive_library_links');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM drive_library_links WHERE module='youth' AND folder_id='1a46VFMrOLtuE9z44-kfvXkl0gf4iETfk') = 1,
    'drive_library', 'youth Drive folder seeded');
  INSERT INTO drive_library_links (label, module, folder_id)
    VALUES ('Test Drive 152', 'church_office', 'testFolder152') RETURNING id INTO v_id;
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO drive_library_links (label, module, folder_id) VALUES (''Dup'', ''church_office'', ''testFolder152'')',
    '23505', 'drive_library', 'duplicate module/folder refused');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO drive_library_links (label, module, folder_id) VALUES (''Bad'', ''teleported'', ''folderX'')',
    '23514', 'drive_library', 'unknown module refused');
  DELETE FROM drive_library_links WHERE id=v_id;
END $$;
