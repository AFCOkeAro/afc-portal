-- 0292: special-programme details/person linkage and Retreats/Rally cost taxonomy.
--
-- * attendance_sheets gains topic/person linkage columns for special programmes:
--   primary_person / secondary_person (linked People), primary_name / secondary_name
--   (manual fallback names) and linked_household (household created for weddings).
--   The existing special_note is the topic/theme/names field.
-- * Retreats/Rally cost breakdown keys become feeding, transport, publicity, misc.
--   Existing old keys (accommodation, venue, materials, honorarium, other) are
--   folded into the four new buckets while preserving total_cost.
--
-- Idempotent. Rollback: rollback/20261229_0292_attendance_details_cost.down.sql

ALTER TABLE attendance_sheets
  ADD COLUMN IF NOT EXISTS primary_person uuid REFERENCES people(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS secondary_person uuid REFERENCES people(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS primary_name text,
  ADD COLUMN IF NOT EXISTS secondary_name text,
  ADD COLUMN IF NOT EXISTS linked_household uuid;

COMMENT ON COLUMN attendance_sheets.primary_person IS
  'Special programme linked person (groom / deceased / primary guest) (0292).';
COMMENT ON COLUMN attendance_sheets.secondary_person IS
  'Special programme linked second person (bride / spouse / contact) (0292).';
COMMENT ON COLUMN attendance_sheets.primary_name IS
  'Manual name for the special programme primary person (0292).';
COMMENT ON COLUMN attendance_sheets.secondary_name IS
  'Manual name for the special programme secondary person (0292).';
COMMENT ON COLUMN attendance_sheets.linked_household IS
  'Household created/linked for a wedding special programme (0292).';

GRANT SELECT (primary_person, secondary_person, primary_name, secondary_name, linked_household),
      INSERT (primary_person, secondary_person, primary_name, secondary_name, linked_household),
      UPDATE (primary_person, secondary_person, primary_name, secondary_name, linked_household)
  ON attendance_sheets TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'attendance_sheets', v.field
  FROM (VALUES
    ('primary_person'), ('secondary_person'), ('primary_name'),
    ('secondary_name'), ('linked_household')
  ) AS v(field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields df
    WHERE df.collection = 'attendance_sheets' AND df.field = v.field
  );
END $$;

-- Fold old cost buckets into the four current buckets. Run only while old
-- keys remain (or links to legacy keys are present) so re-running is a no-op.
UPDATE attendance_sheets
SET cost_breakdown = jsonb_build_object(
  'feeding', COALESCE((cost_breakdown->>'feeding')::numeric, 0),
  'transport', COALESCE((cost_breakdown->>'transport')::numeric, 0),
  'publicity', COALESCE((cost_breakdown->>'publicity')::numeric, COALESCE((cost_breakdown->>'materials')::numeric, 0)),
  'misc', COALESCE((cost_breakdown->>'misc')::numeric, 0)
    + COALESCE((cost_breakdown->>'accommodation')::numeric, 0)
    + COALESCE((cost_breakdown->>'venue')::numeric, 0)
    + COALESCE((cost_breakdown->>'honorarium')::numeric, 0)
    + COALESCE((cost_breakdown->>'other')::numeric, 0)
)
WHERE cost_breakdown ?| array['accommodation','venue','materials','honorarium','other'];

UPDATE attendance_sheets
SET total_cost = COALESCE((cost_breakdown->>'feeding')::numeric, 0)
  + COALESCE((cost_breakdown->>'transport')::numeric, 0)
  + COALESCE((cost_breakdown->>'publicity')::numeric, 0)
  + COALESCE((cost_breakdown->>'misc')::numeric, 0)
WHERE kind = 'special' AND cost_breakdown <> '{}'::jsonb;
