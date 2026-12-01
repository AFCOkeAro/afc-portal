-- Suite 107: member password reset tokens (AFC-1314, migration 0077).
--
--   107.1  table       -- shape, unique hash, 60-minute bound.
--   107.2  grants      -- directus_app can insert/select/update/delete;
--                         PUBLIC has nothing.
--   107.3  rollback    -- the shipped down script drops table + metadata.
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/20261130_0077_member_password_reset_tokens.sql

DO $$
DECLARE
  v_person uuid := '99333333-3333-4333-8333-333333333333';
  v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.member_password_reset_tokens') IS NOT NULL,
    'member-reset', '107.1: table exists');

  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_indexes
             WHERE schemaname = 'public'
               AND tablename = 'member_password_reset_tokens'
               AND indexname = 'member_password_reset_tokens_hash_uniq'),
    'member-reset', '107.1: token_hash has a unique index');

  INSERT INTO people (id, first_name, last_name)
    VALUES (v_person, 'Reset', 'Probe');

  INSERT INTO member_password_reset_tokens (person, token_hash, expires_at)
    VALUES (v_person, 'probe-hash-107', now() + interval '30 minutes')
    RETURNING id INTO v_id;

  PERFORM test_support.assert_true(v_id IS NOT NULL,
    'member-reset', '107.1: a 30-minute token row inserts');

  PERFORM test_support.assert_raises('directus_app',
    format($q$INSERT INTO member_password_reset_tokens (person, token_hash, expires_at)
              VALUES (%L, 'probe-too-long', now() + interval '61 minutes')$q$, v_person),
    '23514', 'member-reset', '107.1: a 61-minute token is refused');

  PERFORM test_support.assert_raises('directus_app',
    format($q$INSERT INTO member_password_reset_tokens (person, token_hash, expires_at)
              VALUES (%L, 'probe-hash-107', now() + interval '10 minutes')$q$, v_person),
    '23505', 'member-reset', '107.1: duplicate token_hash is refused');

  -- directus_app uses the table (server token path).
  PERFORM test_support.assert_not_raises('directus_app',
    format($q$SELECT count(*) FROM member_password_reset_tokens WHERE person = %L$q$, v_person),
    'member-reset', '107.2: directus_app can select tokens');
  PERFORM test_support.assert_not_raises('directus_app',
    format($q$UPDATE member_password_reset_tokens SET used_at = now() WHERE person = %L$q$, v_person),
    'member-reset', '107.2: directus_app can consume a token');
  PERFORM test_support.assert_not_raises('directus_app',
    format($q$DELETE FROM member_password_reset_tokens WHERE person = %L$q$, v_person),
    'member-reset', '107.2: directus_app can prune tokens');

  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.table_privileges
      WHERE table_schema = 'public'
        AND table_name = 'member_password_reset_tokens'
        AND grantee = 'PUBLIC') = 0,
    'member-reset', '107.2: PUBLIC holds no privilege');

  PERFORM test_support.as_role('directus_migrator',
    format('DELETE FROM people WHERE id = %L', v_person));
  PERFORM test_support.as_role(NULL, 'SELECT 1');
END $$;

-- 107.3  ROLLBACK. The down script drops metadata then the table.
\i services/directus/schema/migrations/rollback/20261130_0077_member_password_reset_tokens.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.member_password_reset_tokens') IS NULL,
    'member-reset', '107.3: after down the table is gone');
END $$;

\i services/directus/schema/migrations/20261130_0077_member_password_reset_tokens.sql
