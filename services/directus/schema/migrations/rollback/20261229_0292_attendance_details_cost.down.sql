-- Rollback for 0292 special-programme person linkage and cost taxonomy.
-- Cost keys are mapped back to the previous names (publicity -> materials,
-- misc -> other) preserving totals; person linkage columns are dropped.
UPDATE attendance_sheets
SET cost_breakdown = jsonb_build_object(
  'feeding', COALESCE((cost_breakdown->>'feeding')::numeric, 0),
  'transport', COALESCE((cost_breakdown->>'transport')::numeric, 0),
  'materials', COALESCE((cost_breakdown->>'publicity')::numeric, 0),
  'other', COALESCE((cost_breakdown->>'misc')::numeric, 0)
)
WHERE cost_breakdown ?| array['feeding','transport','publicity','misc'];

ALTER TABLE attendance_sheets
  DROP COLUMN IF EXISTS linked_household,
  DROP COLUMN IF EXISTS secondary_name,
  DROP COLUMN IF EXISTS primary_name,
  DROP COLUMN IF EXISTS secondary_person,
  DROP COLUMN IF EXISTS primary_person;
