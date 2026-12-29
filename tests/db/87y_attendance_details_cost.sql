-- Suite: attendance special details and cost taxonomy (migration 0292).
DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'attendance_sheets'
        AND column_name IN ('primary_person','secondary_person','primary_name','secondary_name','linked_household')) = 5,
    'batch121', '0292 adds special programme person-link columns');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.attendance_sheets', 'primary_person', 'UPDATE')
    AND has_column_privilege('directus_app', 'public.attendance_sheets', 'linked_household', 'INSERT'),
    'batch121', 'directus_app has grants for special programme person-link columns');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM directus_fields
      WHERE collection = 'attendance_sheets' AND field = 'primary_person'
    ),
    'batch121', 'directus_fields carries primary_person metadata');
  PERFORM test_support.assert_true(
    NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'attendance_sheets'::regclass
        AND pg_get_constraintdef(oid) ILIKE '%honorarium%'
    ),
    'batch121', 'no honorarium-only cost constraint remains');
END $$;
