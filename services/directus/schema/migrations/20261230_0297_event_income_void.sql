-- 0297: soft-void event income rows (Dec 2026).
--
-- Deleting income from the event finance ledger needs to remove it from
-- balances, lists and reports without erasing the audit trail. Keep the row
-- and record who voided it, when and why; reads and settlement checks exclude
-- voided rows. Idempotent. Rollback:
-- rollback/20261230_0297_event_income_void.down.sql

ALTER TABLE event_income
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS voided_by uuid,
  ADD COLUMN IF NOT EXISTS void_reason text;

COMMENT ON COLUMN event_income.voided_at IS
  'When this income row was voided (0297); active ledgers read voided_at IS NULL.';
COMMENT ON COLUMN event_income.voided_by IS
  'Signed-in user who voided this income row (0297).';
COMMENT ON COLUMN event_income.void_reason IS
  'Audited reason the income row was voided (0297).';

GRANT SELECT (voided_at, voided_by, void_reason),
      UPDATE (voided_at, voided_by, void_reason)
  ON event_income TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT 'event_income', v.field
  FROM (VALUES ('voided_at'), ('voided_by'), ('void_reason')) AS v(field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields df
    WHERE df.collection = 'event_income' AND df.field = v.field
  );
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_permissions') IS NULL THEN
    RETURN;
  END IF;
  UPDATE directus_permissions
  SET fields = concat_ws(',', NULLIF(fields, ''), 'voided_at,voided_by,void_reason')
  WHERE collection = 'event_income'
    AND fields IS NOT NULL
    AND fields <> ''
    AND fields <> '*'
    AND fields NOT LIKE '%voided_at%';
END $$;
