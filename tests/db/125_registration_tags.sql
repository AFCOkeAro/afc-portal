-- Suite 125: multiple tags per event registration (0129).
--
-- participant_category stays the single primary tag; extra_categories
-- carries the rest pinned to the same four values. Verifies the column, the
-- default, the element check, and the rollback.

-- The harness database accumulates minimal table shapes across suites
-- (122 leaves event_registrations without a category), so add what the
-- suite reads instead of assuming a fresh CREATE.
ALTER TABLE event_registrations ADD COLUMN IF NOT EXISTS participant_category text NOT NULL DEFAULT 'participant';
ALTER TABLE event_registrations ADD COLUMN IF NOT EXISTS registrant_first_name text;
ALTER TABLE event_registrations ADD COLUMN IF NOT EXISTS registrant_last_name text;

\i services/directus/schema/migrations/20261206_0129_registration_tags.sql

DO $$
DECLARE
  v_event uuid;
  v_reg uuid;
  v_got text;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'event_registrations' AND column_name = 'extra_categories'
    ),
    'reg-tags', '125.1: the extra_categories column exists on event_registrations');

  INSERT INTO events (title, start_at, end_at)
  VALUES ('Suite 125 tag probe', TIMESTAMPTZ '2026-12-06 09:00:00+00',
          TIMESTAMPTZ '2026-12-06 12:00:00+00')
  RETURNING id INTO v_event;

  INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, participant_category)
  VALUES (v_event, 'Suite', '125', 'volunteer')
  RETURNING id INTO v_reg;

  PERFORM test_support.assert_true(
    (SELECT extra_categories FROM event_registrations WHERE id = v_reg) = '{}',
    'reg-tags-default', '125.2: extra_categories defaults to the empty set');

  UPDATE event_registrations
     SET extra_categories = '{speaker,senior_friend}'
   WHERE id = v_reg;
  PERFORM test_support.assert_true(
    (SELECT extra_categories FROM event_registrations WHERE id = v_reg)
      = '{speaker,senior_friend}',
    'reg-tags-write', '125.3: secondary tags stick');

  BEGIN
    UPDATE event_registrations SET extra_categories = '{usher}' WHERE id = v_reg;
    v_got := NULL;
  EXCEPTION WHEN check_violation THEN
    v_got := SQLSTATE;
  END;
  PERFORM test_support.assert_equals(v_got, '23514', 'reg-tags',
    '125.4: a tag outside the four categories is refused');

  DELETE FROM event_registrations WHERE id = v_reg;
  DELETE FROM events WHERE id = v_event;
END $$;

-- Re-apply: the guard clauses make this a no-op.
\i services/directus/schema/migrations/20261206_0129_registration_tags.sql
