-- 0196: Youth initiative trackers (Dec 2026).
-- MINDShift monthly programme (feedback/report/prep checklist), quarterly
-- youth book club, campus forum sessions/games/speakers, and school-leaver
-- digital skills engagement (enrolment, soft skills, laptop lending).

CREATE TABLE IF NOT EXISTS youth_mindshift_months (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  month            date NOT NULL UNIQUE,
  theme            text,
  attendance_count integer NOT NULL DEFAULT 0 CHECK (attendance_count >= 0),
  feedback_summary text,
  feedback_score   integer CHECK (feedback_score IS NULL OR feedback_score BETWEEN 1 AND 5),
  report           text,
  status           text NOT NULL DEFAULT 'planned'
                     CHECK (status IN ('planned', 'completed', 'cancelled')),
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS youth_mindshift_checklist (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  month      uuid NOT NULL REFERENCES youth_mindshift_months(id) ON DELETE CASCADE,
  item       text NOT NULL,
  done       boolean NOT NULL DEFAULT false,
  position   integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS youth_mindshift_checklist_month_idx
  ON youth_mindshift_checklist (month, position);

CREATE TABLE IF NOT EXISTS youth_book_club_quarters (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quarter          text NOT NULL UNIQUE,
  book_title       text,
  author           text,
  facilitator      text,
  meeting_date     date,
  attendance_count integer NOT NULL DEFAULT 0 CHECK (attendance_count >= 0),
  review_notes     text,
  status           text NOT NULL DEFAULT 'planned'
                     CHECK (status IN ('planned', 'completed', 'cancelled')),
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS youth_campus_sessions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title            text NOT NULL,
  session_type     text NOT NULL DEFAULT 'speaker'
                     CHECK (session_type IN
                       ('games', 'speaker', 'mentorship', 'activity', 'other')),
  category         text CHECK (category IS NULL OR category IN
                     ('career', 'academic', 'scholarship', 'health', 'finances', 'other')),
  session_date     date NOT NULL,
  institution      text,
  speaker_name     text,
  attendance_count integer NOT NULL DEFAULT 0 CHECK (attendance_count >= 0),
  branch           uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone             uuid REFERENCES zones(id) ON DELETE SET NULL,
  notes            text,
  status           text NOT NULL DEFAULT 'planned'
                     CHECK (status IN ('planned', 'completed', 'cancelled')),
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS youth_campus_sessions_date_idx
  ON youth_campus_sessions (session_date);
CREATE INDEX IF NOT EXISTS youth_campus_sessions_branch_idx
  ON youth_campus_sessions (branch);

CREATE TABLE IF NOT EXISTS youth_digital_skills_enrollments (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person           uuid NOT NULL REFERENCES people(id) ON DELETE CASCADE,
  cohort           text NOT NULL DEFAULT 'General',
  status           text NOT NULL DEFAULT 'enrolled'
                     CHECK (status IN ('enrolled', 'active', 'completed', 'dropped')),
  soft_skills      text,
  laptop_lent      boolean NOT NULL DEFAULT false,
  laptop_serial    text,
  attendance_count integer NOT NULL DEFAULT 0 CHECK (attendance_count >= 0),
  notes            text,
  branch           uuid REFERENCES branches(id) ON DELETE SET NULL,
  zone             uuid REFERENCES zones(id) ON DELETE SET NULL,
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT youth_digital_skills_enrollments_person_cohort_uidx
    UNIQUE (person, cohort)
);
CREATE INDEX IF NOT EXISTS youth_digital_skills_enrollments_branch_idx
  ON youth_digital_skills_enrollments (branch);
CREATE INDEX IF NOT EXISTS youth_digital_skills_enrollments_status_idx
  ON youth_digital_skills_enrollments (status);

COMMENT ON TABLE youth_mindshift_months IS
  'Monthly MINDShift programme records (0196): feedback, report and status.';
COMMENT ON TABLE youth_mindshift_checklist IS
  'Per-month MINDShift preparation checklist items (0196).';
COMMENT ON TABLE youth_book_club_quarters IS
  'Quarterly youth book club reviews (0196).';
COMMENT ON TABLE youth_campus_sessions IS
  'Campus forum sessions, inter-campus games and speaker sessions (0196).';
COMMENT ON TABLE youth_digital_skills_enrollments IS
  'School-leaver digital skills programme enrolments and laptop lending (0196).';

GRANT SELECT, INSERT, UPDATE, DELETE ON
  youth_mindshift_months,
  youth_mindshift_checklist,
  youth_book_club_quarters,
  youth_campus_sessions,
  youth_digital_skills_enrollments
  TO directus_app;
REVOKE ALL ON
  youth_mindshift_months,
  youth_mindshift_checklist,
  youth_book_club_quarters,
  youth_campus_sessions,
  youth_digital_skills_enrollments
  FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('youth_mindshift_months', 'calendar-heart',
     'Monthly MINDShift programme records (0196).', false, false, 'all'),
    ('youth_mindshift_checklist', 'list-checks',
     'MINDShift preparation checklist items (0196).', false, false, 'all'),
    ('youth_book_club_quarters', 'book-open',
     'Quarterly youth book club reviews (0196).', false, false, 'all'),
    ('youth_campus_sessions', 'presentation',
     'Campus forum sessions and speaker activities (0196).', false, false, 'all'),
    ('youth_digital_skills_enrollments', 'laptop',
     'School-leaver digital skills enrolments (0196).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('youth_mindshift_months','id'), ('youth_mindshift_months','month'),
      ('youth_mindshift_months','theme'), ('youth_mindshift_months','attendance_count'),
      ('youth_mindshift_months','feedback_summary'), ('youth_mindshift_months','feedback_score'),
      ('youth_mindshift_months','report'), ('youth_mindshift_months','status'),
      ('youth_mindshift_months','created_by'), ('youth_mindshift_months','created_at'),
      ('youth_mindshift_months','updated_at'),
      ('youth_mindshift_checklist','id'), ('youth_mindshift_checklist','month'),
      ('youth_mindshift_checklist','item'), ('youth_mindshift_checklist','done'),
      ('youth_mindshift_checklist','position'), ('youth_mindshift_checklist','created_at'),
      ('youth_book_club_quarters','id'), ('youth_book_club_quarters','quarter'),
      ('youth_book_club_quarters','book_title'), ('youth_book_club_quarters','author'),
      ('youth_book_club_quarters','facilitator'), ('youth_book_club_quarters','meeting_date'),
      ('youth_book_club_quarters','attendance_count'), ('youth_book_club_quarters','review_notes'),
      ('youth_book_club_quarters','status'), ('youth_book_club_quarters','created_by'),
      ('youth_book_club_quarters','created_at'), ('youth_book_club_quarters','updated_at'),
      ('youth_campus_sessions','id'), ('youth_campus_sessions','title'),
      ('youth_campus_sessions','session_type'), ('youth_campus_sessions','category'),
      ('youth_campus_sessions','session_date'), ('youth_campus_sessions','institution'),
      ('youth_campus_sessions','speaker_name'), ('youth_campus_sessions','attendance_count'),
      ('youth_campus_sessions','branch'), ('youth_campus_sessions','zone'),
      ('youth_campus_sessions','notes'), ('youth_campus_sessions','status'),
      ('youth_campus_sessions','created_by'), ('youth_campus_sessions','created_at'),
      ('youth_campus_sessions','updated_at'),
      ('youth_digital_skills_enrollments','id'), ('youth_digital_skills_enrollments','person'),
      ('youth_digital_skills_enrollments','cohort'), ('youth_digital_skills_enrollments','status'),
      ('youth_digital_skills_enrollments','soft_skills'), ('youth_digital_skills_enrollments','laptop_lent'),
      ('youth_digital_skills_enrollments','laptop_serial'), ('youth_digital_skills_enrollments','attendance_count'),
      ('youth_digital_skills_enrollments','notes'), ('youth_digital_skills_enrollments','branch'),
      ('youth_digital_skills_enrollments','zone'), ('youth_digital_skills_enrollments','created_by'),
      ('youth_digital_skills_enrollments','created_at'), ('youth_digital_skills_enrollments','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
