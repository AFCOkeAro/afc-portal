-- 0098: budget defaults/taxonomy, programme sub-sessions, session summaries.
--
-- 1. The board's default budget lines are Feeding, Publicity and
--    Transportation. Existing events that have no line for one of them get a
--    zero-amount default row so the plan can be filled in without inventing a
--    category. Transport keeps its key (existing expenses reference it) and
--    changes its label.
-- 2. Resources and Admin and Secretariat are added to the spend taxonomy;
--    Honorarium becomes Honorarium and Gift.
-- 3. The Schedule tab's sub-session list gains Article Review, Interactive
--    session, Prayer session, Keynote and Movie.
-- 4. A session can carry a short summary for the event report.

-- ---------------------------------------------------------------------------
-- 1. Spend taxonomy labels + new categories.
-- ---------------------------------------------------------------------------
UPDATE expense_categories SET label = 'Transportation' WHERE key = 'transport';
UPDATE expense_categories SET label = 'Honorarium and Gift' WHERE key = 'honorarium';

INSERT INTO expense_categories (key, label, sort) VALUES
  ('resources',         'Resources',             55),
  ('admin_secretariat', 'Admin and Secretariat', 56)
ON CONFLICT (key) DO UPDATE
  SET label = EXCLUDED.label, sort = EXCLUDED.sort;

-- ---------------------------------------------------------------------------
-- 2. Default budget lines for existing events. Append-only table: this is a
--    new zero row, never an edit; the latest row per category still wins.
-- ---------------------------------------------------------------------------
INSERT INTO event_budgets (event, category_key, amount, notes, recorded_by)
SELECT e.id, d.key, 0, 'Default budget line', NULL
  FROM events e
 CROSS JOIN (VALUES ('feeding'), ('publicity'), ('transport')) AS d(key)
 WHERE NOT EXISTS (
   SELECT 1 FROM event_budgets b
    WHERE b.event = e.id AND b.category_key = d.key
 );

-- ---------------------------------------------------------------------------
-- 3. Programme sub-session types. The CHECK is widened, never narrowed, so
--    existing rows and the 0088 programme formats stay valid.
-- ---------------------------------------------------------------------------
ALTER TABLE attendance_sessions
  DROP CONSTRAINT IF EXISTS attendance_sessions_session_type_check;
ALTER TABLE attendance_sessions
  ADD CONSTRAINT attendance_sessions_session_type_check
  CHECK (session_type IN
    ('sunday_school', 'elementary', 'devotional', 'youth_service',
     'revival_service', 'sunday_service', 'midweek', 'event', 'camp',
     'department', 'special',
     'breakout', 'panel', 'talk', 'q_and_a', 'workshop', 'worship', 'other',
     'article_review', 'interactive', 'prayer_session', 'keynote', 'movie'));

INSERT INTO service_type_definitions
  (key, label, categories, supports_sex_split, requires_bsc, status)
VALUES
  ('article_review', 'Article Review', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active'),
  ('interactive', 'Interactive session', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active'),
  ('prayer_session', 'Prayer session', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active'),
  ('keynote', 'Keynote', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active'),
  ('movie', 'Movie', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active')
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 4. Session summary for the report. Nullable; no backfill.
-- ---------------------------------------------------------------------------
ALTER TABLE attendance_sessions ADD COLUMN IF NOT EXISTS summary text;

GRANT SELECT (summary) ON attendance_sessions TO directus_app;
GRANT INSERT (summary) ON attendance_sessions TO directus_app;
GRANT UPDATE (summary) ON attendance_sessions TO directus_app;
