\i services/directus/schema/migrations/20261218_0192_teacher_conference_statuses.sql

DO $$
DECLARE
  v_area uuid; v_zone uuid; v_branch uuid; v_person uuid; v_conf uuid; v_mark uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema='public' AND table_name='teacher_conference_attendance'
               AND column_name='status'),
    'teacher_conference', 'status column exists');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','public.teacher_conference_attendance','status','INSERT'),
    'teacher_conference', 'directus_app may insert status');
  INSERT INTO areas (name, code) VALUES ('Test TC Area','TEST-TCA-0192') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area,'Test TC Zone','TEST-TCZ-0192') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone,v_area,'Test TC Branch','TEST-TCB-0192') RETURNING id INTO v_branch;
  INSERT INTO people DEFAULT VALUES RETURNING id INTO v_person;
  INSERT INTO teacher_conferences (branch, zone, conference_date)
    VALUES (v_branch, v_zone, '2026-12-12') RETURNING id INTO v_conf;
  INSERT INTO teacher_conference_attendance (conference, branch, zone, person, present, status)
    VALUES (v_conf, v_branch, v_zone, v_person, false, 'travelled') RETURNING id INTO v_mark;
  PERFORM test_support.assert_true(
    (SELECT status FROM teacher_conference_attendance WHERE id=v_mark)='travelled',
    'teacher_conference', 'absence reason status writes');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO teacher_conference_attendance (conference, person, status) VALUES ('''||v_conf||''', '''||v_person||''', ''present'')',
    '23505', 'teacher_conference', 'one mark per conference and person');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO teacher_conference_attendance (conference, person, status) VALUES ('''||v_conf||''', gen_random_uuid(), ''teleported'')',
    '23514', 'teacher_conference', 'unknown status refused');
  DELETE FROM teacher_conference_attendance WHERE id=v_mark;
  DELETE FROM teacher_conferences WHERE id=v_conf;
  DELETE FROM branches WHERE id=v_branch;
  DELETE FROM zones WHERE id=v_zone;
  DELETE FROM areas WHERE id=v_area;
END $$;
