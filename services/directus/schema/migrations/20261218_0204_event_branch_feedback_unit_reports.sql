-- 0204: branch-aware event feedback and department/unit report template (Dec 2026).
-- 1. The seeded Retreat feedback template gains a branch selector so area-wide
--    events held in each branch can attribute responses to branch/zone.
-- 2. event_unit_reports accepts level='department' so area-based events held at
--    one location can collect reports from departments/units instead of branches.
-- 3. Existing events with no report questions get the default unit report
--    template (what we did, worked, improve, future suggestions, collections).

UPDATE feedback_templates
SET questions = jsonb_build_array(
      jsonb_build_object(
        'key', 'branch',
        'label', 'Your branch',
        'type', 'branch',
        'required', true
      )
    ) || COALESCE(
      (SELECT jsonb_agg(q)
         FROM jsonb_array_elements(questions) AS q
        WHERE q->>'type' <> 'branch'),
      '[]'::jsonb
    ),
    updated_at = now()
WHERE name = 'Retreat feedback';

ALTER TABLE event_unit_reports DROP CONSTRAINT IF EXISTS event_unit_reports_level_check;
ALTER TABLE event_unit_reports
  ADD CONSTRAINT event_unit_reports_level_check
  CHECK (level IN ('area', 'zone', 'branch', 'department'));

COMMENT ON TABLE event_unit_reports IS
  'Per-day unit reports for area-wide events (0174/0204): one row per event/day/level/unit with attendance, blessings, newcomers and custom answers. level includes department for area events held at one location.';

ALTER TABLE events ADD COLUMN IF NOT EXISTS report_fields jsonb NOT NULL DEFAULT '[]'::jsonb;

UPDATE events
SET report_fields = $json$[
  {"key":"what_we_did","label":"What we did","type":"textarea","required":false},
  {"key":"what_worked","label":"What worked well","type":"textarea","required":false},
  {"key":"what_to_improve","label":"What should be improved","type":"textarea","required":false},
  {"key":"future_suggestions","label":"Future suggestions","type":"textarea","required":false},
  {"key":"collections","label":"Collections (amount and details)","type":"textarea","required":false}
]$json$::jsonb
WHERE report_fields IS NULL OR report_fields = '[]'::jsonb;
