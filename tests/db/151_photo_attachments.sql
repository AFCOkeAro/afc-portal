\i services/directus/schema/migrations/20261218_0206_photo_attachments.sql

DO $$
DECLARE v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.photo_attachments') IS NOT NULL
    AND to_regclass('public.photo_albums') IS NOT NULL,
    'photo_attachments', 'photo attachment and album tables exist');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.photo_attachments','SELECT')
    AND has_table_privilege('directus_app','public.photo_attachments','INSERT')
    AND has_table_privilege('directus_app','public.photo_attachments','UPDATE')
    AND has_table_privilege('directus_app','public.photo_attachments','DELETE')
    AND has_table_privilege('directus_app','public.photo_albums','SELECT')
    AND has_table_privilege('directus_app','public.photo_albums','INSERT'),
    'photo_attachments', 'directus_app holds grants on photo tables');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema='public' AND grantee='PUBLIC'
        AND table_name IN ('photo_attachments','photo_albums')) = 0,
    'photo_attachments', 'PUBLIC holds nothing on photo tables');
  INSERT INTO photo_attachments (entity_type, entity_id, file_id, filename)
    VALUES ('event', gen_random_uuid(), gen_random_uuid(), 'photo.jpg')
    RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM photo_attachments WHERE id=v_id) = 1,
    'photo_attachments', 'photo attachment writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO photo_attachments (entity_type, entity_id, file_id) VALUES (''teleported'', gen_random_uuid(), gen_random_uuid())',
    '23514', 'photo_attachments', 'unknown photo entity type refused');
  DELETE FROM photo_attachments WHERE id=v_id;
END $$;
