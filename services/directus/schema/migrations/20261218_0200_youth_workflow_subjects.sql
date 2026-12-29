-- 0200: Youth purse approvals, yearly candidate checklist templates/reset,
-- coaching multi-subject facilitators/student subjects, programme exam both,
-- and automatic POCs from branch/zone youth officers (Dec 2026). Idempotent.

-- 1. Youth Purse approval workflow.
ALTER TABLE youth_purse_transactions
  ADD COLUMN IF NOT EXISTS approval_status text NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'disbursed', 'rejected')),
  ADD COLUMN IF NOT EXISTS approved_by uuid REFERENCES people(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_by_name text,
  ADD COLUMN IF NOT EXISTS approved_at timestamptz,
  ADD COLUMN IF NOT EXISTS disbursed_by uuid REFERENCES people(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS disbursed_by_name text,
  ADD COLUMN IF NOT EXISTS disbursed_at timestamptz;
UPDATE youth_purse_transactions
SET approval_status = CASE WHEN entry_type = 'outflow' THEN 'disbursed' ELSE 'approved' END,
    approved_by_name = COALESCE(approved_by_name, 'Benjamin Ahmed'),
    approved_at = COALESCE(approved_at, created_at),
    disbursed_by_name = CASE WHEN entry_type = 'outflow'
      THEN COALESCE(disbursed_by_name, 'Hannah Akoki') ELSE disbursed_by_name END,
    disbursed_at = CASE WHEN entry_type = 'outflow'
      THEN COALESCE(disbursed_at, entry_date::timestamptz) ELSE disbursed_at END
WHERE approval_status = 'pending';

-- 2. Yearly checklist templates, per-profile year and reset archive.
ALTER TABLE youth_profiles
  ADD COLUMN IF NOT EXISTS checklist_year integer NOT NULL DEFAULT 2026
    CHECK (checklist_year BETWEEN 2000 AND 2100);
GRANT SELECT (checklist_year), INSERT (checklist_year), UPDATE (checklist_year)
  ON youth_profiles TO directus_app;

CREATE TABLE IF NOT EXISTS youth_checklist_templates (
  year       integer PRIMARY KEY CHECK (year BETWEEN 2000 AND 2100),
  groups     jsonb NOT NULL DEFAULT '[]'::jsonb,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS youth_checklist_history (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  profile     uuid NOT NULL REFERENCES youth_profiles(id) ON DELETE CASCADE,
  year        integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  checklist   jsonb NOT NULL DEFAULT '{}'::jsonb,
  archived_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT youth_checklist_history_profile_year_uidx UNIQUE (profile, year)
);
CREATE INDEX IF NOT EXISTS youth_checklist_history_profile_idx
  ON youth_checklist_history (profile);
COMMENT ON TABLE youth_checklist_templates IS
  'Yearly candidate checklist templates (0200), editable by year.';
COMMENT ON TABLE youth_checklist_history IS
  'Archived candidate checklists when reset for a new admission year (0200).';
GRANT SELECT, INSERT, UPDATE, DELETE ON youth_checklist_templates, youth_checklist_history TO directus_app;
REVOKE ALL ON youth_checklist_templates, youth_checklist_history FROM PUBLIC;

-- Directus sends JS arrays for jsonb fields (a text[] column expects a
-- Postgres array literal). Convert any earlier text[] draft columns first.
DO $$
DECLARE col record;
BEGIN
  FOR col IN
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND data_type = 'ARRAY'
      AND ((table_name = 'people' AND column_name IN ('waec_subjects', 'utme_subjects'))
        OR (table_name = 'coaching_facilitators' AND column_name = 'subjects')
        OR (table_name = 'coaching_students' AND column_name = 'subjects'))
  LOOP
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I DROP DEFAULT', col.table_name, col.column_name);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I TYPE jsonb USING to_jsonb(%I)', col.table_name, col.column_name, col.column_name);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN %I SET DEFAULT ''[]''::jsonb', col.table_name, col.column_name);
  END LOOP;
END $$;

-- 3. School-leaver WAEC/UTME subject choices on people.
ALTER TABLE people
  ADD COLUMN IF NOT EXISTS waec_subjects jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS utme_subjects jsonb NOT NULL DEFAULT '[]'::jsonb;
GRANT SELECT (waec_subjects, utme_subjects),
      INSERT (waec_subjects, utme_subjects),
      UPDATE (waec_subjects, utme_subjects)
  ON people TO directus_app;

-- 4. Coaching programmes: allow both WAEC and UTME; facilitator/student subjects.
ALTER TABLE coaching_programmes DROP CONSTRAINT IF EXISTS coaching_programmes_exam_check;
ALTER TABLE coaching_programmes
  ADD CONSTRAINT coaching_programmes_exam_check
  CHECK (exam IN ('waec', 'utme', 'both', 'other'));
UPDATE coaching_programmes
SET exam = 'both'
WHERE exam = 'waec' AND name ILIKE '%UTME%';

ALTER TABLE coaching_facilitators
  ADD COLUMN IF NOT EXISTS subjects jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS all_subjects boolean NOT NULL DEFAULT false;
UPDATE coaching_facilitators
SET subjects = jsonb_build_array(subject)
WHERE subject IS NOT NULL AND btrim(subject) <> '' AND subjects = '[]'::jsonb;
GRANT SELECT (subjects, all_subjects), INSERT (subjects, all_subjects), UPDATE (subjects, all_subjects)
  ON coaching_facilitators TO directus_app;

ALTER TABLE coaching_students
  ADD COLUMN IF NOT EXISTS subjects jsonb NOT NULL DEFAULT '[]'::jsonb;
GRANT SELECT (subjects), INSERT (subjects), UPDATE (subjects)
  ON coaching_students TO directus_app;

-- 5. POCs automatically synced from branch and zone youth officers.
ALTER TABLE youth_pocs
  ADD COLUMN IF NOT EXISTS youth_officer uuid REFERENCES youth_officers(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'youth_officer'));
CREATE UNIQUE INDEX IF NOT EXISTS youth_pocs_youth_officer_uidx
  ON youth_pocs (youth_officer) WHERE youth_officer IS NOT NULL;
CREATE INDEX IF NOT EXISTS youth_pocs_source_idx ON youth_pocs (source);
GRANT SELECT (youth_officer, source), INSERT (youth_officer, source), UPDATE (youth_officer, source)
  ON youth_pocs TO directus_app;

INSERT INTO youth_pocs (name, role, person, email, phone, branch, zone, status, notes,
                        source, youth_officer, created_at, updated_at)
SELECT
  COALESCE(NULLIF(btrim(to_jsonb(p)->>'preferred_name'), ''),
           NULLIF(btrim(concat_ws(' ', p.last_name, p.first_name)), ''),
           'Unnamed'),
  CASE WHEN o.scope_level = 'zone' OR o.is_zone_officer
       THEN 'zonal_rep' ELSE 'branch_youth_leader' END,
  o.person, to_jsonb(p)->>'email', to_jsonb(p)->>'phone',
  CASE WHEN o.scope_level = 'branch' THEN o.branch ELSE NULL END,
  o.zone,
  'active',
  'Auto-added from youth officer: ' || replace(o.role, '_', ' ') || ' (' || o.scope_level || ')',
  'youth_officer',
  o.id,
  now(), now()
FROM youth_officers o
JOIN people p ON p.id = o.person
WHERE o.status <> 'inactive'
  AND o.person IS NOT NULL
  AND (o.scope_level IN ('branch', 'zone')
       OR (o.scope_level = 'branch' AND o.is_zone_officer))
  AND NOT EXISTS (
    SELECT 1 FROM youth_pocs yp WHERE yp.youth_officer = o.id
  )
  AND NOT EXISTS (
    SELECT 1 FROM youth_pocs yp
    WHERE yp.person = o.person
      AND yp.role = CASE WHEN o.scope_level = 'zone' OR o.is_zone_officer
                         THEN 'zonal_rep' ELSE 'branch_youth_leader' END
      AND COALESCE(yp.branch::text, '') = COALESCE(
            CASE WHEN o.scope_level = 'branch' THEN o.branch ELSE NULL END::text, '')
      AND COALESCE(yp.zone::text, '') = COALESCE(o.zone::text, '')
  );

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('youth_checklist_templates', 'list-checks',
     'Yearly candidate checklist templates (0200).', false, false, 'all'),
    ('youth_checklist_history', 'archive',
     'Archived candidate checklists when reset for a new year (0200).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('youth_purse_transactions','approval_status'),
      ('youth_purse_transactions','approved_by'),
      ('youth_purse_transactions','approved_by_name'),
      ('youth_purse_transactions','approved_at'),
      ('youth_purse_transactions','disbursed_by'),
      ('youth_purse_transactions','disbursed_by_name'),
      ('youth_purse_transactions','disbursed_at'),
      ('youth_profiles','checklist_year'),
      ('people','waec_subjects'),('people','utme_subjects'),
      ('coaching_facilitators','subjects'),('coaching_facilitators','all_subjects'),
      ('coaching_students','subjects'),
      ('youth_pocs','youth_officer'),('youth_pocs','source'),
      ('youth_checklist_templates','year'),('youth_checklist_templates','groups'),
      ('youth_checklist_templates','updated_by'),('youth_checklist_templates','updated_at'),
      ('youth_checklist_history','id'),('youth_checklist_history','profile'),
      ('youth_checklist_history','year'),('youth_checklist_history','checklist'),
      ('youth_checklist_history','archived_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
