-- 0095: attendance categories for programme-only schedule types (Phase 1).
--
-- The Schedule tab offers breakout/panel/talk/Q&A/workshop/worship/other.
-- Attendance capture looks up service_type_definitions by the session type, so
-- those formats need an active definition or capture answers
-- unknown_service_type. Seed the event category set for each; the rows are
-- idempotent and do not change the church-service keys.

INSERT INTO service_type_definitions
  (key, label, categories, supports_sex_split, requires_bsc, status)
VALUES
  ('breakout', 'Breakout', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active'),
  ('panel', 'Panel', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active'),
  ('talk', 'Talk', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active'),
  ('q_and_a', 'Q&A', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active'),
  ('workshop', 'Workshop', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active'),
  ('worship', 'Worship', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active'),
  ('other', 'Other programme', '["adults","youth","teens","children","visitors","secretaries","senior_friends","spillover","other"]'::jsonb, true, false, 'active')
ON CONFLICT (key) DO NOTHING;
