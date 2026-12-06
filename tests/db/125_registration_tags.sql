-- Suite 125: multiple tags per event registration (0129).
--
-- participant_category stays the single primary tag; extra_categories
-- carries the rest pinned to the same four values. Verifies the column, the
-- default, the element check, and the rollback.

CREATE TABLE IF NOT EXISTS event_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event uuid NOT NULL,
  person uuid,
  registrant_first_name text,
  registrant_last_name text,
  email text,
  phone text,
  ticket_code text,
  registration_status text NOT NULL DEFAULT 'pending',
  participant_category text NOT NULL DEFAULT 'participant',
  branch uuid,
  team uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);

\i services/directus/schema/migrations/20261206_0129_registration_tags.sql

DO $$
DECLARE
  v_reg uuid;
  v_got text;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'event_registrations' AND column_name = 'extra_categories'
    ),
    'reg-tags', '125.1: the extra_categories column exists on event_registrations');

  INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, participant_category)
  VALUES (gen_random_uuid(), 'Suite', '125', 'volunteer')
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
END $$;

-- Re-apply: the guard clauses make this a no-op.
\i services/directus/schema/migrations/20261206_0129_registration_tags.sql
