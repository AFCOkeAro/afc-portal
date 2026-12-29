-- 0160: zone attendance PIN hash (zone codes for weekly sheets).
--
-- Board Dec 2026: a standing zone code lets a zone officer record for
-- their own branch and VIEW (read-only) every branch they coordinate.
-- The hash lives on zones, mirroring branches.attendance_pin_hash
-- (0152). Weekly Bible Study centres ride the existing
-- attendance_sessions.bsc column — no new column needed there.
-- Idempotent.

DO $$
BEGIN
  IF to_regclass('public.zones') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE zones ADD COLUMN IF NOT EXISTS attendance_pin_hash text;
  GRANT SELECT (attendance_pin_hash), INSERT (attendance_pin_hash), UPDATE (attendance_pin_hash)
    ON zones TO directus_app;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    VALUES ('zones', 'attendance_pin_hash')
    ON CONFLICT DO NOTHING;
  END IF;
END $$;
