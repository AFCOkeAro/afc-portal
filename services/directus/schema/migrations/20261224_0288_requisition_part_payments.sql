-- 0288: Branch requisitions — track partial payments / balance covered later.
ALTER TABLE finance_requisitions
  ADD COLUMN IF NOT EXISTS paid_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0);
ALTER TABLE finance_requisitions
  ADD COLUMN IF NOT EXISTS payment_history jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE finance_requisitions DROP CONSTRAINT IF EXISTS finance_requisitions_status_check;
ALTER TABLE finance_requisitions
  ADD CONSTRAINT finance_requisitions_status_check
  CHECK (status IN ('pending_pastor','approved','included_in_budget','part_paid','paid','rejected','archived'));

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field FROM (VALUES
      ('finance_requisitions', 'paid_amount'),
      ('finance_requisitions', 'payment_history')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
