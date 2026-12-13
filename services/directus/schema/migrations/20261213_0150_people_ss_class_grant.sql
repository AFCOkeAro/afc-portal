-- 0150: enrolment write grant for people.sunday_school_class.
--
-- Sunday School enrolment (0149 routes) writes people.sunday_school_class
-- through the portal; the directus_app column UPDATE grant on people
-- predates that column (0013-era posture) and Postgres answered
-- "permission denied for table people" on enrol. Grant the column (and
-- its audit sibling when present). Idempotent: DO blocks skip missing
-- columns on scratch DBs.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'people' AND column_name = 'sunday_school_class'
  ) THEN
    GRANT UPDATE (sunday_school_class) ON people TO directus_app;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_name = 'people' AND column_name = 'sunday_school_class_updated_at'
  ) THEN
    GRANT UPDATE (sunday_school_class_updated_at) ON people TO directus_app;
  END IF;
END $$;
