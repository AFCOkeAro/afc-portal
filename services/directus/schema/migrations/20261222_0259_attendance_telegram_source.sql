-- 0259: allow Telegram as an attendance_sheets source (Dec 2026).
--
-- The Telegram mini app submits weekly attendance with source = 'telegram',
-- but 0152's source check only allowed 'staff' and 'pin', so every Telegram
-- attendance submission failed on insert. Widen the check; existing rows are
-- untouched. Idempotent.

ALTER TABLE attendance_sheets DROP CONSTRAINT IF EXISTS attendance_sheets_source_check;
ALTER TABLE attendance_sheets
  ADD CONSTRAINT attendance_sheets_source_check
  CHECK (source IN ('staff', 'pin', 'telegram'));
