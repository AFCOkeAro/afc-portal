-- Rollback 0259: restore attendance_sheets source values to staff/pin.
DO $$
BEGIN
  IF to_regclass('public.attendance_sheets') IS NOT NULL
     AND EXISTS (SELECT 1 FROM attendance_sheets WHERE source = 'telegram') THEN
    RAISE EXCEPTION
      'refusing to roll back Telegram attendance source while telegram attendance sheets exist'
      USING ERRCODE = 'restrict_violation';
  END IF;
END $$;

ALTER TABLE attendance_sheets DROP CONSTRAINT IF EXISTS attendance_sheets_source_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_source_check
  CHECK (source IN ('staff', 'pin'));
