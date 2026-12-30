-- 0300: audited soft-delete for retired excess rows (Dec 2026).
--
-- Removing a retirement (for example one reclassified as a departmental
-- return income) hides it from balances, lists and reports while preserving
-- who removed it, when and why. Idempotent. Rollback:
-- rollback/20261230_0300_event_settlement_void.down.sql

ALTER TABLE event_settlements
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid,
  ADD COLUMN IF NOT EXISTS void_reason text;

COMMENT ON COLUMN event_settlements.voided_at IS
  'When this excess-retirement row was deleted/voided (0300); active ledgers read voided_at IS NULL.';
COMMENT ON COLUMN event_settlements.voided_by IS
  'Signed-in user who deleted/voided this retirement row (0300).';
COMMENT ON COLUMN event_settlements.void_reason IS
  'Audited reason the retirement row was deleted/voided (0300).';

GRANT SELECT (voided_at, voided_by, void_reason),
      UPDATE (voided_at, voided_by, void_reason)
  ON event_settlements TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'event_settlements', v.field
  FROM (VALUES ('voided_at'), ('voided_by'), ('void_reason')) AS v(field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields df
    WHERE df.collection = 'event_settlements' AND df.field = v.field
  );
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
  SET fields = concat_ws(',', NULLIF(fields, ''), 'voided_at,voided_by,void_reason')
  WHERE collection = 'event_settlements'
    AND fields IS NOT NULL
    AND fields <> ''
    AND fields <> '*'
    AND fields NOT LIKE '%voided_at%';
END $$;
