-- 0199: Youth feedback, purse receipts, special-program blessings and
-- teacher-conference profile status (Dec 2026). Idempotent.

-- 1. Youth officers may be Acting.
ALTER TABLE youth_officers DROP CONSTRAINT IF EXISTS youth_officers_status_check;
ALTER TABLE youth_officers
  ADD CONSTRAINT youth_officers_status_check
  CHECK (status IN ('active', 'acting', 'inactive'));

-- 2. Conference status carried forward and shown on the person profile.
ALTER TABLE people
  ADD COLUMN IF NOT EXISTS conference_status text,
  ADD COLUMN IF NOT EXISTS conference_status_updated_at timestamptz;
ALTER TABLE people DROP CONSTRAINT IF EXISTS people_conference_status_check;
ALTER TABLE people
  ADD CONSTRAINT people_conference_status_check
  CHECK (conference_status IS NULL OR conference_status IN
    ('present', 'absent', 'travelled', 'sick', 'gospel_errand',
     'maternity', 'student', 'other'));
GRANT SELECT (conference_status, conference_status_updated_at),
      INSERT (conference_status, conference_status_updated_at),
      UPDATE (conference_status, conference_status_updated_at)
  ON people TO directus_app;

-- 3. Special program: six blessing numbers + total attendance derived.
ALTER TABLE youth_special_programs
  ADD COLUMN IF NOT EXISTS blessings_salvation integer NOT NULL DEFAULT 0 CHECK (blessings_salvation >= 0),
  ADD COLUMN IF NOT EXISTS blessings_sanctification integer NOT NULL DEFAULT 0 CHECK (blessings_sanctification >= 0),
  ADD COLUMN IF NOT EXISTS blessings_baptism_holy_ghost integer NOT NULL DEFAULT 0 CHECK (blessings_baptism_holy_ghost >= 0),
  ADD COLUMN IF NOT EXISTS blessings_reanointing integer NOT NULL DEFAULT 0 CHECK (blessings_reanointing >= 0),
  ADD COLUMN IF NOT EXISTS blessings_healing integer NOT NULL DEFAULT 0 CHECK (blessings_healing >= 0),
  ADD COLUMN IF NOT EXISTS blessings_other integer NOT NULL DEFAULT 0 CHECK (blessings_other >= 0);
UPDATE youth_special_programs
  SET attendance_count = male_count + female_count
  WHERE male_count + female_count > 0;

-- 4. Purse receipt attachment.
ALTER TABLE youth_purse_transactions
  ADD COLUMN IF NOT EXISTS receipt_file uuid,
  ADD COLUMN IF NOT EXISTS receipt_name text;

-- 5. MINDShift public feedback responses.
CREATE TABLE IF NOT EXISTS youth_mindshift_feedback (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  month           uuid NOT NULL REFERENCES youth_mindshift_months(id) ON DELETE CASCADE,
  respondent_name text,
  rating          integer NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment         text,
  source          text NOT NULL DEFAULT 'public',
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS youth_mindshift_feedback_month_idx
  ON youth_mindshift_feedback (month, created_at);
COMMENT ON TABLE youth_mindshift_feedback IS
  'Public MINDShift feedback responses (0199).';
GRANT SELECT, INSERT, DELETE ON youth_mindshift_feedback TO directus_app;
REVOKE ALL ON youth_mindshift_feedback FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES ('youth_mindshift_feedback', 'message-square-heart',
    'Public MINDShift feedback responses (0199).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('people','conference_status'),('people','conference_status_updated_at'),
      ('youth_special_programs','blessings_salvation'),
      ('youth_special_programs','blessings_sanctification'),
      ('youth_special_programs','blessings_baptism_holy_ghost'),
      ('youth_special_programs','blessings_reanointing'),
      ('youth_special_programs','blessings_healing'),
      ('youth_special_programs','blessings_other'),
      ('youth_purse_transactions','receipt_file'),
      ('youth_purse_transactions','receipt_name'),
      ('youth_mindshift_feedback','id'),('youth_mindshift_feedback','month'),
      ('youth_mindshift_feedback','respondent_name'),
      ('youth_mindshift_feedback','rating'),('youth_mindshift_feedback','comment'),
      ('youth_mindshift_feedback','source'),('youth_mindshift_feedback','created_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
