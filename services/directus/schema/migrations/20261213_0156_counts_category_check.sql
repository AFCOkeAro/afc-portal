-- 0156: attendance_counts category check widened for weekly sheets.
--
-- The 0152 weekly-sheet save stores Prayer Room rows (prayer_0730 /
-- prayer_0830), Children Devotional's Adults/Teachers row
-- (adults_teachers), per-class Sunday School rows (class:<id>) and
-- per-centre Bible Study rows (centre:<id>|centre:church) in
-- attendance_counts.category. The AFC-468 check only allows the legacy
-- category list, so those inserts failed with 23514 in smoke tests.
-- Widen the check, keeping every legacy value. Idempotent.

DO $$
BEGIN
  IF to_regclass('public.attendance_counts') IS NULL THEN
    RETURN;
  END IF;
  ALTER TABLE attendance_counts
    DROP CONSTRAINT IF EXISTS attendance_counts_category_check;
  ALTER TABLE attendance_counts
    ADD CONSTRAINT attendance_counts_category_check
    CHECK (
      category = ANY (ARRAY[
        'children', 'teens', 'adults', 'youth', 'teachers', 'avs',
        'secretaries', 'senior_friends', 'spillover', 'visitors',
        'newcomers', 'other',
        'prayer_0730', 'prayer_0830', 'adults_teachers'
      ])
      OR category LIKE 'class:%'
      OR category LIKE 'centre:%'
    );
END $$;
