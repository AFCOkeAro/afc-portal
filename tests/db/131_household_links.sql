-- tests/db/131_household_links.sql
--
-- Migration 0181: additional household links + marriage case household.
-- Verifies shape, role/status checks, unique pair and app grants.
-- Does not test HTTP rules (those live in the route contract tests).

\i services/directus/schema/migrations/20261216_0181_household_links_marriage_household.sql
\i services/directus/schema/migrations/20261216_0184_youth_tracker_enhancements.sql
\i services/directus/schema/migrations/20261216_0186_auto_leave_settings.sql
\i services/directus/schema/migrations/20261216_0185_sunday_school_teachers_conference.sql
\i services/directus/schema/migrations/20261216_0183_event_invite_toggle_private.sql
\i services/directus/schema/migrations/20261216_0182_household_single_parent.sql

DO $$
DECLARE
  v_person uuid;
  v_house uuid;
  v_id uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.household_links') IS NOT NULL, 'households',
    'household_links table exists');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'household_links'
               AND column_name = 'role')
    AND EXISTS (SELECT 1 FROM information_schema.columns
                 WHERE table_schema = 'public' AND table_name = 'household_links'
                   AND column_name = 'status'), 'households',
    'household_links carries role and status');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'marriage_cases'
               AND column_name = 'household'), 'households',
    'marriage_cases.household exists (0181)');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'events'
               AND column_name = 'is_private')
    AND EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'events'
               AND column_name = 'private_roles')
    AND has_column_privilege('directus_app', 'public.events', 'is_private', 'UPDATE'),
    'households', 'events.is_private/private_roles exist and are updatable by directus_app (0183)');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'youth_profiles'
               AND column_name = 'candidate_status')
    AND EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'exam_results'
               AND column_name = 'exam_body')
    AND to_regclass('public.undergraduate_contact_logs') IS NOT NULL
    AND has_column_privilege('directus_app', 'public.undergraduate_contact_logs', 'campus_student', 'INSERT'),
    'households', 'youth candidate_status, exam_body/candidate_number and undergraduate_contact_logs exist (0184)');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'sunday_school_registers'
               AND column_name = 'teacher_assistant_person')
    AND to_regclass('public.teacher_conferences') IS NOT NULL
    AND to_regclass('public.teacher_conference_attendance') IS NOT NULL
    AND has_column_privilege('directus_app', 'public.sunday_school_registers', 'teacher_assistant_person', 'UPDATE'),
    'households', 'teacher assistant + teacher conference tables exist (0185)');
  PERFORM test_support.assert_true(
    to_regclass('public.leave_settings') IS NOT NULL
    AND to_regclass('public.leave_group_rules') IS NOT NULL
    AND has_column_privilege('directus_app', 'public.leave_settings', 'default_days', 'UPDATE')
    AND has_column_privilege('directus_app', 'public.leave_group_rules', 'allowance_days', 'INSERT'),
    'households', 'leave settings + group rule tables exist (0186)');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'households'
               AND column_name = 'single_parent')
    AND has_column_privilege('directus_app', 'public.households', 'single_parent', 'UPDATE'),
    'households', 'households.single_parent exists and is updatable by directus_app (0182)');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.household_links', 'SELECT'),
    'households', 'directus_app reads household_links');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.household_links', 'person', 'INSERT')
    AND has_column_privilege('directus_app', 'public.household_links', 'household', 'INSERT'),
    'households', 'directus_app inserts household_links');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.household_links', 'status', 'UPDATE'),
    'households', 'directus_app updates household_links');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.marriage_cases', 'household', 'UPDATE'),
    'households', 'directus_app updates marriage_cases.household');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name = 'household_links'
        AND grantee = 'PUBLIC') = 0, 'households',
    'PUBLIC holds nothing on household_links');

  INSERT INTO households DEFAULT VALUES RETURNING id INTO v_house;
  INSERT INTO people DEFAULT VALUES RETURNING id INTO v_person;

  INSERT INTO household_links (person, household, role)
    VALUES (v_person, v_house, 'child') RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT role FROM household_links WHERE id = v_id) = 'child', 'households',
    'a child link writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO household_links (person, household, role) VALUES (''' ||
      v_person || ''', ''' || v_house || ''', ''spouse'')',
    '23514', 'households', 'additional links are limited to child/relative');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO household_links (person, household, role) VALUES (''' ||
      v_person || ''', ''' || v_house || ''', ''child'')',
    '23505', 'households', 'one link row per (person, household) pair');
  UPDATE household_links SET status = 'inactive' WHERE id = v_id;
  PERFORM test_support.assert_true(
    (SELECT status FROM household_links WHERE id = v_id) = 'inactive', 'households',
    'unlink deactivates the link');
  DELETE FROM household_links WHERE id = v_id;
  DELETE FROM households WHERE id = v_house;
END $$;
