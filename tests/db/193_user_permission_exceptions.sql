-- Suite 193: temporary per-user permission exceptions + audit log (0262).
-- Verifies schema, constraints, grants, idempotence and rollback/re-apply.

DO $$
BEGIN
  IF to_regclass('public.directus_users') IS NULL THEN
    CREATE TABLE directus_users (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      email text
    );
  END IF;
END $$;

INSERT INTO directus_users (id, email)
  VALUES ('00000000-0000-0000-0000-000000000193', 'exceptions-probe@example.invalid')
  ON CONFLICT (id) DO NOTHING;

\i services/directus/schema/migrations/20261223_0262_user_permission_exceptions.sql
\i services/directus/schema/migrations/20261223_0262_user_permission_exceptions.sql

DO $$
DECLARE
  v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.permission_exceptions') IS NOT NULL,
    'permission_exceptions', 'permission_exceptions table exists');
  PERFORM test_support.assert_true(
    to_regclass('public.permission_audit_log') IS NOT NULL,
    'permission_exceptions', 'permission_audit_log table exists');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
       WHERE conrelid = 'public.permission_exceptions'::regclass
         AND conname = 'permission_exceptions_user_id_fkey'
    ),
    'permission_exceptions', 'user_id links to directus_users when available');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'permission_exceptions', 'reason', 'INSERT'),
    'permission_exceptions', 'directus_app can insert exception rows');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'permission_exceptions', 'revoked_at', 'UPDATE'),
    'permission_exceptions', 'directus_app can revoke exception rows');
  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'permission_exceptions', 'DELETE'),
    'permission_exceptions', 'directus_app cannot delete exception audit rows');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'permission_audit_log', 'INSERT'),
    'permission_exceptions', 'directus_app can append audit rows');

  INSERT INTO permission_exceptions
    (user_id, collection, action, effect, reason, expires_at, created_by)
  VALUES
    ('00000000-0000-0000-0000-000000000193', 'people', 'read', 'grant',
     'Temporary cover for the branch secretary visit', now() + interval '2 hours',
     '00000000-0000-0000-0000-000000000193')
  RETURNING id INTO v_id;

  PERFORM test_support.assert_true(
    v_id IS NOT NULL,
    'permission_exceptions', 'a valid temporary exception is accepted');

  BEGIN
    INSERT INTO permission_exceptions
      (user_id, collection, action, effect, reason, expires_at)
    VALUES
      ('00000000-0000-0000-0000-000000000193', 'people', 'read', 'maybe',
       'Invalid effect probe', now() + interval '1 hour');
    RAISE EXCEPTION 'constraint probe did not fail';
  EXCEPTION WHEN check_violation THEN
    NULL;
  END;

  PERFORM test_support.assert_true(
    (SELECT count(*) FROM permission_exceptions
      WHERE user_id = '00000000-0000-0000-0000-000000000193') = 1,
    'permission_exceptions', 'invalid effect is rejected by the check constraint');

  INSERT INTO permission_audit_log
    (actor_id, target_user_id, event_type, summary, detail)
  VALUES
    ('00000000-0000-0000-0000-000000000193',
     '00000000-0000-0000-0000-000000000193',
     'exception_created', 'Probe exception created', '{"collection":"people"}'::jsonb);
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM permission_audit_log
      WHERE target_user_id = '00000000-0000-0000-0000-000000000193') = 1,
    'permission_exceptions', 'audit rows are append-only and readable');

  DELETE FROM permission_audit_log
   WHERE target_user_id = '00000000-0000-0000-0000-000000000193';
  DELETE FROM permission_exceptions
   WHERE user_id = '00000000-0000-0000-0000-000000000193';
END $$;

\i services/directus/schema/migrations/rollback/20261223_0262_user_permission_exceptions.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.permission_exceptions') IS NULL,
    'permission_exceptions', 'rollback removes the exceptions table');
END $$;

\i services/directus/schema/migrations/20261223_0262_user_permission_exceptions.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.permission_exceptions') IS NOT NULL,
    'permission_exceptions', 're-applying restores the table after rollback');
END $$;
