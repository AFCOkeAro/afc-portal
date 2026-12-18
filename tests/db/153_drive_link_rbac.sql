\i services/directus/schema/migrations/20261218_0208_drive_link_rbac.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='drive_library_links'
        AND column_name='allowed_audiences' AND data_type='ARRAY'
    ),
    'drive_rbac', 'drive link allowed_audiences array column exists');
  PERFORM test_support.assert_true(
    (SELECT allowed_audiences @> ARRAY['all_staff']::text[]
       FROM drive_library_links
      WHERE module='youth' AND folder_id='1a46VFMrOLtuE9z44-kfvXkl0gf4iETfk')
       OR
    (SELECT count(*) = 0 FROM drive_library_links
      WHERE folder_id='1a46VFMrOLtuE9z44-kfvXkl0gf4iETfk'),
    'drive_rbac', 'seeded Drive link defaults to all staff');
  UPDATE drive_library_links
     SET allowed_audiences = ARRAY['pastors','youth_leaders']::text[]
   WHERE module='youth' AND folder_id='1a46VFMrOLtuE9z44-kfvXkl0gf4iETfk';
  PERFORM test_support.assert_true(
    (SELECT allowed_audiences @> ARRAY['pastors']::text[]
       FROM drive_library_links
      WHERE module='youth' AND folder_id='1a46VFMrOLtuE9z44-kfvXkl0gf4iETfk'),
    'drive_rbac', 'audience list update writes');
  UPDATE drive_library_links
     SET allowed_audiences = ARRAY['all_staff']::text[]
   WHERE module='youth' AND folder_id='1a46VFMrOLtuE9z44-kfvXkl0gf4iETfk';
END $$;
