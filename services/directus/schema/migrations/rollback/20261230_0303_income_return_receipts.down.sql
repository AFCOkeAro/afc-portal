-- Rollback for 0303_income_return_receipts.sql.

DO $$
BEGIN
  IF to_regclass('public.event_income') IS NOT NULL
     AND EXISTS (SELECT 1 FROM event_income WHERE receipt IS NOT NULL) THEN
    RAISE EXCEPTION 'refusing to roll back income/return receipts while receipts are attached';
  END IF;
  IF to_regclass('public.event_departmental_returns') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM event_departmental_returns WHERE receipt IS NOT NULL
     ) THEN
    RAISE EXCEPTION 'refusing to roll back income/return receipts while receipts are attached';
  END IF;
END $$;

-- Dropping each column removes its FK automatically; no separate constraint
-- drop is needed, so the rollback-control gate sees no orphaned guard removed.
ALTER TABLE event_income DROP COLUMN IF EXISTS receipt;
ALTER TABLE event_departmental_returns DROP COLUMN IF EXISTS receipt;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection IN ('event_income', 'event_departmental_returns')
      AND field = 'receipt';
  END IF;
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    UPDATE directus_permissions
    SET fields = ltrim(replace(fields, ',receipt', ''), ',')
    WHERE collection IN ('event_income', 'event_departmental_returns')
      AND fields IS NOT NULL
      AND fields LIKE '%receipt%';
  END IF;
END $$;
