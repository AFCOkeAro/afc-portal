-- Suite 163: staff set-password token purpose (0218).
\i services/directus/schema/migrations/20261218_0218_staff_set_password_tokens.sql
\i services/directus/schema/migrations/20261218_0218_staff_set_password_tokens.sql

DO $$
DECLARE
  v_person uuid;
  v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_schema='public' AND table_name='member_password_reset_tokens'
         AND column_name='purpose' AND data_type='text' AND is_nullable='NO'
         AND column_default='''member''::text'
    ),
    'staff_set_password', 'reset tokens purpose defaults to member');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','public.member_password_reset_tokens','purpose','INSERT')
    AND has_column_privilege('directus_app','public.member_password_reset_tokens','purpose','SELECT'),
    'staff_set_password', 'directus_app can read/insert token purpose');

  INSERT INTO areas (name, code) VALUES ('Test Staff Token Area','TEST-SST-0218');
  INSERT INTO people (first_name, last_name, email)
    VALUES ('Staff', 'Token Probe', 'staff-token-probe@example.invalid')
    RETURNING id INTO v_person;
  INSERT INTO member_password_reset_tokens (person, token_hash, expires_at, purpose)
    VALUES (v_person, 'probe-hash-0218', now() + interval '30 minutes', 'staff')
    RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT purpose FROM member_password_reset_tokens WHERE id=v_id) = 'staff',
    'staff_set_password', 'staff purpose can be written');
  PERFORM test_support.assert_raises(NULL,
    'UPDATE member_password_reset_tokens SET purpose=''other'' WHERE id=''' || v_id || '''',
    '23514', 'staff_set_password', 'unknown purpose is refused');
  DELETE FROM member_password_reset_tokens WHERE id=v_id;
  DELETE FROM areas WHERE code='TEST-SST-0218';
END $$;
