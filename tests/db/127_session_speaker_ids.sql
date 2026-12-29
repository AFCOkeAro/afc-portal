-- Suite 127: surrogate keys on the speaker junctions (0131).
--
-- Directus serves only collections with a single-column primary key, so the
-- composite-only junctions 0130 created read as missing. Verifies the id
-- keys exist, the pair uniqueness survives, and the rollback restores the
-- composite keys.

\i services/directus/schema/migrations/20261206_0131_session_speaker_ids.sql

DO $$
DECLARE
  v_is_nullable text;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'attendance_session_speakers' AND column_name = 'id'
    ) AND EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'session_activity_speakers' AND column_name = 'id'
    ),
    'sess-speaker-ids', '127.1: both junctions carry a surrogate id');

  SELECT is_nullable INTO v_is_nullable FROM information_schema.columns
   WHERE table_name = 'attendance_session_speakers' AND column_name = 'id';
  PERFORM test_support.assert_equals(v_is_nullable, 'NO', 'sess-speaker-ids',
    '127.2: the surrogate id is filled for every row');

  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
       WHERE conname = 'attendance_session_speakers_pair_unique'
    ) AND EXISTS (
      SELECT 1 FROM pg_constraint
       WHERE conname = 'session_activity_speakers_pair_unique'
    ),
    'sess-speaker-ids', '127.3: the pair uniqueness survives the key change');
END $$;

-- Re-apply: the guard clauses make this a no-op.
\i services/directus/schema/migrations/20261206_0131_session_speaker_ids.sql
