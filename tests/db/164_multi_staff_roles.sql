-- Suite 164: multiple staff roles column + backfill (0219).
DO $$
BEGIN
  IF to_regclass('public.directus_users') IS NULL THEN
    CREATE TABLE directus_users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text,
      staff_role text,
      staff_roles jsonb NOT NULL DEFAULT '[]'::jsonb
    );
  END IF;
END $$;
INSERT INTO directus_users (id, email, staff_role)
  VALUES ('00000000-0000-0000-0000-000000000164', 'multi-role-probe@example.invalid', 'volunteer')
  ON CONFLICT (id) DO UPDATE SET staff_role = 'volunteer';
\i services/directus/schema/migrations/20261218_0219_multi_staff_roles.sql
\i services/directus/schema/migrations/20261218_0219_multi_staff_roles.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema='public' AND table_name='directus_users'
         AND column_name='staff_roles' AND data_type='jsonb'
    ),
    'multi_staff_roles', 'directus_users.staff_roles is a jsonb array');
  PERFORM test_support.assert_true(
    (SELECT staff_roles FROM directus_users WHERE id='00000000-0000-0000-0000-000000000164') = '["volunteer"]'::jsonb,
    'multi_staff_roles', 'existing staff_role backfills into staff_roles');
END $$;
DELETE FROM directus_users WHERE id='00000000-0000-0000-0000-000000000164';
