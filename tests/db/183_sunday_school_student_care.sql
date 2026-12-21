-- Suite 183: Sunday School student care columns (0242).
\i services/directus/schema/migrations/20261221_0242_sunday_school_student_care.sql
\i services/directus/schema/migrations/20261221_0242_sunday_school_student_care.sql
DO $$
DECLARE
  v_area uuid;
  v_zone uuid;
  v_branch uuid;
  v_person uuid;
  v_class uuid;
  v_enrol uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'sunday_school_enrolments'
        AND column_name = 'notes')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'sunday_school_enrolments'
        AND column_name = 'away_status')
    AND EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'sunday_school_enrolments'
        AND column_name = 'away_note'),
    'sunday_school_student_care', '0242 adds notes, away_status and away_note');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'sunday_school_enrolments', 'notes', 'UPDATE')
    AND has_column_privilege('directus_app', 'sunday_school_enrolments', 'away_status', 'UPDATE')
    AND has_column_privilege('directus_app', 'sunday_school_enrolments', 'away_note', 'UPDATE'),
    'sunday_school_student_care', 'directus_app can update student-care columns');

  INSERT INTO areas (name, code) VALUES ('Test SS Care Area', 'TEST-SSC-0242')
    RETURNING id INTO v_area;
  INSERT INTO zones (name, code, area)
    VALUES ('Test SS Care Zone', 'TEST-SSC-Z-0242', v_area)
    RETURNING id INTO v_zone;
  INSERT INTO branches (name, code, zone, area)
    VALUES ('Test SS Care Branch', 'TEST-SSC-B-0242', v_zone, v_area)
    RETURNING id INTO v_branch;
  INSERT INTO people (id, status)
    VALUES ('11111111-1111-4111-8111-111111118242'::uuid, 'active')
    RETURNING id INTO v_person;
  INSERT INTO sunday_school_classes (class_name, branch, zone, area, status)
    VALUES ('Test SS Care Class', v_branch, v_zone, v_area, 'active')
    RETURNING id INTO v_class;
  INSERT INTO sunday_school_enrolments (person, class, branch)
    VALUES (v_person, v_class, v_branch)
    RETURNING id INTO v_enrol;
  UPDATE sunday_school_enrolments
     SET notes = 'Loves memory verses', away_status = 'in_school', away_note = 'Boarding school'
   WHERE id = v_enrol;
  PERFORM test_support.assert_true(
    (SELECT notes = 'Loves memory verses' AND away_status = 'in_school' FROM sunday_school_enrolments WHERE id = v_enrol),
    'sunday_school_student_care', 'notes and away status persist');
  PERFORM test_support.assert_raises(NULL,
    format($q$UPDATE sunday_school_enrolments SET away_status = 'holiday' WHERE id = %L$q$, v_enrol),
    '23514', 'sunday_school_student_care', 'unknown away status is rejected');

  DELETE FROM sunday_school_enrolments WHERE id = v_enrol;
  DELETE FROM sunday_school_classes WHERE id = v_class;
  DELETE FROM branches WHERE id = v_branch;
  DELETE FROM zones WHERE id = v_zone;
  DELETE FROM areas WHERE id = v_area;
END $$;
