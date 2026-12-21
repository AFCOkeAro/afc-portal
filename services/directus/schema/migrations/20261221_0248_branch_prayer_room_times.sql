-- 0248: branch-specific Prayer Room time slots.
--
-- Prayer Room attendance used to hardcode 7:30 AM / 8:30 AM for every
-- branch. These two columns hold the branch's own display labels while the
-- attendance_counts category keys (prayer_0730 / prayer_0830) stay stable so
-- historical rows and reports keep working.

ALTER TABLE branches
  ADD COLUMN IF NOT EXISTS prayer_room_time_1 text NOT NULL DEFAULT '7:30 AM',
  ADD COLUMN IF NOT EXISTS prayer_room_time_2 text NOT NULL DEFAULT '8:30 AM';

ALTER TABLE branches DROP CONSTRAINT IF EXISTS branches_prayer_room_time_1_check;
ALTER TABLE branches ADD CONSTRAINT branches_prayer_room_time_1_check
  CHECK (char_length(btrim(prayer_room_time_1)) BETWEEN 1 AND 20);

ALTER TABLE branches DROP CONSTRAINT IF EXISTS branches_prayer_room_time_2_check;
ALTER TABLE branches ADD CONSTRAINT branches_prayer_room_time_2_check
  CHECK (char_length(btrim(prayer_room_time_2)) BETWEEN 1 AND 20);

COMMENT ON COLUMN branches.prayer_room_time_1 IS
  'Display label for the first Prayer Room slot (category prayer_0730).';
COMMENT ON COLUMN branches.prayer_room_time_2 IS
  'Display label for the second Prayer Room slot (category prayer_0830).';

GRANT SELECT (prayer_room_time_1), INSERT (prayer_room_time_1), UPDATE (prayer_room_time_1)
  ON branches TO directus_app;
GRANT SELECT (prayer_room_time_2), INSERT (prayer_room_time_2), UPDATE (prayer_room_time_2)
  ON branches TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 20261221_0248 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection = 'branches' AND field = 'prayer_room_time_1') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('branches', 'prayer_room_time_1', 'input', '{}'::jsonb, false, false, 32, 'half', 'Prayer Room first time slot label (e.g. 7:30 AM).');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM directus_fields WHERE collection = 'branches' AND field = 'prayer_room_time_2') THEN
    INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES ('branches', 'prayer_room_time_2', 'input', '{}'::jsonb, false, false, 33, 'half', 'Prayer Room second time slot label (e.g. 8:30 AM).');
  END IF;
END $$;
