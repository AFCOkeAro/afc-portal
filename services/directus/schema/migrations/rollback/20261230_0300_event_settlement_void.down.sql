-- Rollback for 0300_event_settlement_void.sql.

DO $$
BEGIN
  IF to_regclass('public.event_settlements') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM event_settlements WHERE voided_at IS NOT NULL
     ) THEN
    RAISE EXCEPTION 'refusing to roll back event_settlements void columns while voided retirement rows exist';
  END IF;
END $$;

ALTER TABLE event_settlements DROP COLUMN IF EXISTS void_reason;
ALTER TABLE event_settlements DROP COLUMN IF EXISTS voided_by;
ALTER TABLE event_settlements DROP COLUMN IF EXISTS voided_at;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    DELETE FROM directus_fields
    WHERE collection = 'event_settlements'
      AND field IN ('voided_at', 'voided_by', 'void_reason');
  END IF;
  IF to_regclass('public.directus_permissions') IS NOT NULL THEN
    UPDATE directus_permissions
    SET fields = ltrim(
      replace(
        replace(
          replace(fields, ',voided_at', ''),
          ',voided_by', ''
        ),
        ',void_reason', ''
      ),
      ','
    )
    WHERE collection = 'event_settlements'
      AND fields IS NOT NULL
      AND fields LIKE '%voided_%';
  END IF;
END $$;
