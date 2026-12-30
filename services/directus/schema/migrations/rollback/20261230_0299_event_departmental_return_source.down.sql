-- Rollback for 0299_event_departmental_return_source.sql.

DO $$
BEGIN
  IF to_regclass('public.event_income') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM event_income WHERE source = 'departmental_return'
     ) THEN
    RAISE EXCEPTION 'refusing to roll back departmental_return while income rows use it';
  END IF;
  IF to_regclass('public.event_expenses') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM event_expenses WHERE funding_source = 'departmental_return'
     ) THEN
    RAISE EXCEPTION 'refusing to roll back departmental_return while expense rows use it';
  END IF;
END $$;

ALTER TABLE event_expenses DROP CONSTRAINT IF EXISTS event_expenses_funding_source_check;
ALTER TABLE event_expenses ADD CONSTRAINT event_expenses_funding_source_check
  CHECK (funding_source IN (
    'parent_church', 'youth_group', 'individual', 'offering',
    'registration_fees', 'other'
  ));

ALTER TABLE event_income DROP CONSTRAINT IF EXISTS event_income_source_check;
ALTER TABLE event_income ADD CONSTRAINT event_income_source_check
  CHECK (source IN (
    'parent_church', 'youth_group', 'individual', 'offering',
    'registration_fees', 'other'
  ));
