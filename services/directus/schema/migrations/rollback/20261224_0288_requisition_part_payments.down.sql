-- Guarded rollback for 0288: refuse while partial payment records exist.
DO $$
BEGIN
  IF to_regclass('public.finance_requisitions') IS NOT NULL THEN
    IF EXISTS (
      SELECT 1 FROM finance_requisitions
      WHERE paid_amount <> 0
        OR (payment_history IS NOT NULL AND payment_history <> '[]'::jsonb)
        OR status = 'part_paid'
    ) THEN
      RAISE EXCEPTION 'refusing to roll back 0288: requisition payment records exist';
    END IF;
  END IF;
END $$;
DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'finance_requisitions'
      AND field IN ('paid_amount', 'payment_history');
  END IF;
END $$;
ALTER TABLE finance_requisitions DROP CONSTRAINT IF EXISTS finance_requisitions_status_check;
ALTER TABLE finance_requisitions
  ADD CONSTRAINT finance_requisitions_status_check
  CHECK (status IN ('pending_pastor','approved','rejected','included_in_budget','paid','archived'));
ALTER TABLE finance_requisitions DROP COLUMN IF EXISTS payment_history;
ALTER TABLE finance_requisitions DROP COLUMN IF EXISTS paid_amount;
