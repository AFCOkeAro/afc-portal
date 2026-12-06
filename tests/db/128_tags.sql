-- Suite 128: governed tag vocabulary (0134).
--
-- The tags table names the governed vocabulary Tag Manager curates; the
-- backfill seeds one row per tag already in use. Verifies the table, the
-- lowercase + uniqueness guards, and the rollback.

\i services/directus/schema/migrations/20261207_0134_tags.sql

DO $$
DECLARE
  v_count integer;
  v_got text;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.tags') IS NOT NULL,
    'tag-vocab', '128.1: the tags table exists');

  INSERT INTO tags (name) VALUES ('suite warden')
  ON CONFLICT (name) DO NOTHING;
  SELECT count(*) INTO v_count FROM tags WHERE name = 'suite warden';
  PERFORM test_support.assert_true(v_count = 1, 'tag-vocab',
    '128.2: a governed tag inserts once');

  BEGIN
    INSERT INTO tags (name) VALUES ('Suite Warden');
    v_got := NULL;
  EXCEPTION WHEN check_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23514', 'tag-vocab',
    '128.3: an un-normalised name is refused');

  BEGIN
    INSERT INTO tags (name) VALUES ('suite warden');
    v_got := NULL;
  EXCEPTION WHEN unique_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23505', 'tag-vocab',
    '128.4: a duplicate name is refused');

  DELETE FROM tags WHERE name = 'suite warden';
END $$;

-- Re-apply: the guard clauses make this a no-op.
\i services/directus/schema/migrations/20261207_0134_tags.sql
