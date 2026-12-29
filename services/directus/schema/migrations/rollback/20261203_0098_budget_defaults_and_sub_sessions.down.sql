DELETE FROM event_budgets
 WHERE notes = 'Default budget line' AND amount = 0
   AND category_key IN ('feeding', 'publicity', 'transport');

DELETE FROM service_type_definitions
 WHERE key IN ('article_review', 'interactive', 'prayer_session', 'keynote', 'movie')
   AND (SELECT count(*) FROM attendance_sessions s
         WHERE s.session_type = service_type_definitions.key) = 0;

ALTER TABLE attendance_sessions DROP COLUMN IF EXISTS summary;

ALTER TABLE attendance_sessions
  DROP CONSTRAINT IF EXISTS attendance_sessions_session_type_check;
ALTER TABLE attendance_sessions
  ADD CONSTRAINT attendance_sessions_session_type_check
  CHECK (session_type IN
    ('sunday_school', 'elementary', 'devotional', 'youth_service',
     'revival_service', 'sunday_service', 'midweek', 'event', 'camp',
     'department', 'special',
     'breakout', 'panel', 'talk', 'q_and_a', 'workshop', 'worship', 'other'));

DELETE FROM expense_categories
 WHERE key IN ('resources', 'admin_secretariat')
   AND NOT EXISTS (SELECT 1 FROM event_budgets b WHERE b.category_key = expense_categories.key)
   AND NOT EXISTS (SELECT 1 FROM event_expenses e WHERE e.category = expense_categories.key);

UPDATE expense_categories SET label = 'Transport' WHERE key = 'transport';
UPDATE expense_categories SET label = 'Honorarium' WHERE key = 'honorarium';
