-- 0106: age-based Sunday school class and annual academic promotion.
--
-- Sunday school: under 2 nursery, 2–12 elementary, 13–17 junior, 18+ senior.
-- The class is stored on the person so lists/profiles/reporting can use it.
--
-- Academic classes promote on 1 September. The stored level is advanced one
-- step for every September boundary since it was last set:
--   Basic 1..9 -> Upper Basic 1..3 -> Tertiary 100..600
--   ND1 -> ND2 -> HND1 -> HND2
-- A new record is placed in the current academic year without an immediate
-- promotion; missed boundaries are applied by afc_refresh_people_classes().
-- A host timer calls that function daily (see the deployment note).

ALTER TABLE people ADD COLUMN IF NOT EXISTS sunday_school_class text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS sunday_school_class_updated_at date;
ALTER TABLE people ADD COLUMN IF NOT EXISTS post_secondary_level text;
ALTER TABLE people ADD COLUMN IF NOT EXISTS education_class_as_of date;

ALTER TABLE people DROP CONSTRAINT IF EXISTS people_sunday_school_class_check;
ALTER TABLE people ADD CONSTRAINT people_sunday_school_class_check
  CHECK (sunday_school_class IS NULL OR sunday_school_class IN
    ('nursery', 'elementary', 'junior', 'senior'));

ALTER TABLE people DROP CONSTRAINT IF EXISTS people_post_secondary_level_check;
ALTER TABLE people ADD CONSTRAINT people_post_secondary_level_check
  CHECK (post_secondary_level IS NULL OR post_secondary_level IN
    ('nd_1', 'nd_2', 'hnd_1', 'hnd_2'));

-- ---------------------------------------------------------------------------
-- 1. Pure helpers.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION afc_sunday_school_class(dob date, as_of date DEFAULT current_date)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$
  SELECT CASE
    WHEN dob IS NULL THEN NULL
    WHEN date_part('year', age(as_of, dob)) < 2 THEN 'nursery'
    WHEN date_part('year', age(as_of, dob)) < 13 THEN 'elementary'
    WHEN date_part('year', age(as_of, dob)) < 18 THEN 'junior'
    ELSE 'senior'
  END
$$;

CREATE OR REPLACE FUNCTION afc_promote_person_level(
  INOUT p_education_level text,
  INOUT p_primary_level text,
  INOUT p_secondary_level text,
  INOUT p_undergraduate_level text,
  INOUT p_post_secondary_level text
)
RETURNS record
LANGUAGE plpgsql
AS $$
BEGIN
  IF p_primary_level IS NOT NULL THEN
    IF p_primary_level = 'basic_1' THEN p_primary_level := 'basic_2';
    ELSIF p_primary_level = 'basic_2' THEN p_primary_level := 'basic_3';
    ELSIF p_primary_level = 'basic_3' THEN p_primary_level := 'basic_4';
    ELSIF p_primary_level = 'basic_4' THEN p_primary_level := 'basic_5';
    ELSIF p_primary_level = 'basic_5' THEN p_primary_level := 'basic_6';
    ELSIF p_primary_level = 'basic_6' THEN p_primary_level := 'basic_7';
    ELSIF p_primary_level = 'basic_7' THEN p_primary_level := 'basic_8';
    ELSIF p_primary_level = 'basic_8' THEN p_primary_level := 'basic_9';
    ELSIF p_primary_level = 'basic_9' THEN
      p_primary_level := NULL;
      p_secondary_level := 'upper_basic_1';
      p_education_level := 'secondary';
    END IF;
  ELSIF p_secondary_level IS NOT NULL THEN
    IF p_secondary_level = 'upper_basic_1' THEN p_secondary_level := 'upper_basic_2';
    ELSIF p_secondary_level = 'upper_basic_2' THEN p_secondary_level := 'upper_basic_3';
    ELSIF p_secondary_level = 'upper_basic_3' THEN
      p_secondary_level := NULL;
      p_undergraduate_level := '100';
      p_education_level := 'undergraduate';
    END IF;
  ELSIF p_undergraduate_level IS NOT NULL THEN
    p_undergraduate_level := CASE p_undergraduate_level
      WHEN '100' THEN '200'
      WHEN '200' THEN '300'
      WHEN '300' THEN '400'
      WHEN '400' THEN '500'
      WHEN '500' THEN '600'
      ELSE '600'
    END;
  ELSIF p_post_secondary_level IS NOT NULL THEN
    p_post_secondary_level := CASE p_post_secondary_level
      WHEN 'nd_1' THEN 'nd_2'
      WHEN 'nd_2' THEN 'hnd_1'
      WHEN 'hnd_1' THEN 'hnd_2'
      ELSE 'hnd_2'
    END;
  END IF;
END
$$;

-- ---------------------------------------------------------------------------
-- 2. Class setter for inserts and profile edits (no promotion).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION afc_set_person_classes()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  academic_start date;
BEGIN
  academic_start := CASE
    WHEN current_date >= make_date(extract(year from current_date)::int, 9, 1)
      THEN make_date(extract(year from current_date)::int, 9, 1)
    ELSE make_date(extract(year from current_date)::int - 1, 9, 1)
  END;
  NEW.sunday_school_class := afc_sunday_school_class(NEW.date_of_birth, current_date);
  NEW.sunday_school_class_updated_at := current_date;
  IF NEW.education_class_as_of IS NULL THEN
    NEW.education_class_as_of := academic_start;
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS people_classes_set ON people;
CREATE TRIGGER people_classes_set
  BEFORE INSERT OR UPDATE OF date_of_birth, primary_level, secondary_level,
    undergraduate_level, post_secondary_level
  ON people
  FOR EACH ROW
  EXECUTE FUNCTION afc_set_person_classes();

-- ---------------------------------------------------------------------------
-- 3. Daily sweep. Applies every missed 1 September promotion and refreshes
--    the Sunday school class (age crossings do not need a write to trigger).
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION afc_refresh_people_classes()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r record;
  v_education text;
  v_primary text;
  v_secondary text;
  v_undergraduate text;
  v_post_secondary text;
  steps integer;
  i integer;
  academic_start date;
  updated integer := 0;
BEGIN
  academic_start := CASE
    WHEN current_date >= make_date(extract(year from current_date)::int, 9, 1)
      THEN make_date(extract(year from current_date)::int, 9, 1)
    ELSE make_date(extract(year from current_date)::int - 1, 9, 1)
  END;

  FOR r IN
    SELECT id, date_of_birth, education_level, primary_level, secondary_level,
           undergraduate_level, post_secondary_level, education_class_as_of
      FROM people
  LOOP
    IF r.education_class_as_of IS NULL THEN
      UPDATE people
         SET sunday_school_class = afc_sunday_school_class(r.date_of_birth, current_date),
             sunday_school_class_updated_at = current_date,
             education_class_as_of = academic_start
       WHERE id = r.id;
      updated := updated + 1;
      CONTINUE;
    END IF;

    steps := (extract(year from current_date)::int
              - extract(year from r.education_class_as_of)::int)
      + CASE WHEN current_date >= make_date(extract(year from current_date)::int, 9, 1)
             THEN 1 ELSE 0 END
      - CASE WHEN r.education_class_as_of >=
                  make_date(extract(year from r.education_class_as_of)::int, 9, 1)
             THEN 1 ELSE 0 END;
    IF steps < 0 THEN steps := 0; END IF;
    IF steps > 20 THEN steps := 20; END IF;

    v_education := r.education_level;
    v_primary := r.primary_level;
    v_secondary := r.secondary_level;
    v_undergraduate := r.undergraduate_level;
    v_post_secondary := r.post_secondary_level;

    FOR i IN 1..steps LOOP
      SELECT * INTO v_education, v_primary, v_secondary, v_undergraduate, v_post_secondary
        FROM afc_promote_person_level(
          v_education, v_primary, v_secondary, v_undergraduate, v_post_secondary
        );
    END LOOP;

    UPDATE people
       SET sunday_school_class = afc_sunday_school_class(r.date_of_birth, current_date),
           sunday_school_class_updated_at = current_date,
           education_class_as_of = academic_start,
           education_level = v_education,
           primary_level = v_primary,
           secondary_level = v_secondary,
           undergraduate_level = v_undergraduate,
           post_secondary_level = v_post_secondary
     WHERE id = r.id;
    updated := updated + 1;
  END LOOP;

  RETURN updated;
END
$$;

-- First run establishes the current academic year for every existing record;
-- it does not promote people whose last boundary is unknown.
SELECT afc_refresh_people_classes();

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'afc_portal') THEN
    GRANT EXECUTE ON FUNCTION afc_refresh_people_classes() TO afc_portal;
  END IF;
END $$;

-- ---------------------------------------------------------------------------
-- 4. App grants and Directus field metadata.
-- ---------------------------------------------------------------------------
GRANT SELECT (sunday_school_class, sunday_school_class_updated_at,
              education_class_as_of, post_secondary_level)
  ON people TO directus_app;
GRANT INSERT (post_secondary_level) ON people TO directus_app;
GRANT UPDATE (post_secondary_level) ON people TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0106 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection='people' AND field='post_secondary_level') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('people','post_secondary_level','select-dropdown',
      '{"choices":[{"text":"ND 1","value":"nd_1"},{"text":"ND 2","value":"nd_2"},{"text":"HND 1","value":"hnd_1"},{"text":"HND 2","value":"hnd_2"}]}'::jsonb,
      false, false, 68, 'half', 'ND/HND class (AFC-1403).');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection='people' AND field='sunday_school_class') THEN
    INSERT INTO directus_fields (collection, field, interface, readonly, hidden, sort, width, note)
    VALUES ('people','sunday_school_class','input', true, false, 69, 'half',
      'Automatic Sunday school class: nursery/elementary/junior/senior.');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection='people' AND field='education_class_as_of') THEN
    INSERT INTO directus_fields (collection, field, interface, readonly, hidden, sort, width, note)
    VALUES ('people','education_class_as_of','datetime', true, true, 70, 'half',
      'Academic-year baseline for the 1 September promotion sweep.');
  END IF;
END $$;
