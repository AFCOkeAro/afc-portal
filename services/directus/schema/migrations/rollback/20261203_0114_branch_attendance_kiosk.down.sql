-- Reversing 0114 removes the kiosk code table and the newcomers category.
-- The category can only be removed when no newcomer rows exist; deleting
-- attendance rows to force a rollback is exactly the kind of silent data loss
-- this schema refuses.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM attendance_counts WHERE category = 'newcomers') THEN
    RAISE EXCEPTION 'refusing to roll back 0114: attendance_counts holds newcomer rows; take a verified copy first';
  END IF;
  ALTER TABLE attendance_counts DROP CONSTRAINT IF EXISTS attendance_counts_category_check;
  ALTER TABLE attendance_counts
    ADD CONSTRAINT attendance_counts_category_check
    CHECK (category = ANY (ARRAY[
      'children', 'teens', 'adults', 'youth', 'teachers', 'avs', 'secretaries',
      'senior_friends', 'spillover', 'visitors', 'other'
    ]::text[]));
END $$;

DROP TABLE IF EXISTS branch_attendance_codes;
