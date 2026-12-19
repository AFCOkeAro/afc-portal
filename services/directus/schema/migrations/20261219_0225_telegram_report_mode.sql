-- 0225: per-person Telegram report delivery mode (Dec 2026).
--
-- Values:
--   staff       only receive reports when the linked login has a staff role
--               (default; prevents non-staff youth officers receiving reports)
--   full        explicit full branch/zone/area report opt-in
--   youth_only  youth-filtered report for active youth officers
--   none        no Telegram report even if a chat id is set

ALTER TABLE people
  ADD COLUMN IF NOT EXISTS telegram_report_mode text NOT NULL DEFAULT 'staff';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'people_telegram_report_mode_check'
  ) THEN
    ALTER TABLE people
      ADD CONSTRAINT people_telegram_report_mode_check
      CHECK (telegram_report_mode IN ('staff', 'full', 'youth_only', 'none'));
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_users') IS NOT NULL THEN
    ALTER TABLE directus_users
      ADD COLUMN IF NOT EXISTS telegram_report_mode text NOT NULL DEFAULT 'staff';
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
       WHERE conname = 'directus_users_telegram_report_mode_check'
    ) THEN
      ALTER TABLE directus_users
        ADD CONSTRAINT directus_users_telegram_report_mode_check
        CHECK (telegram_report_mode IN ('staff', 'full', 'youth_only', 'none'));
    END IF;
  END IF;
END $$;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'people', 'telegram_report_mode'
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields
       WHERE collection = 'people' AND field = 'telegram_report_mode'
    );
    IF to_regclass('public.directus_users') IS NOT NULL THEN
      INSERT INTO directus_fields (collection, field)
      SELECT 'directus_users', 'telegram_report_mode'
      WHERE NOT EXISTS (
        SELECT 1 FROM directus_fields
         WHERE collection = 'directus_users' AND field = 'telegram_report_mode'
      );
    END IF;
  END IF;
END $$;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    EXECUTE 'GRANT SELECT (telegram_report_mode), INSERT (telegram_report_mode), UPDATE (telegram_report_mode) ON people TO directus_app';
    IF to_regclass('public.directus_users') IS NOT NULL THEN
      EXECUTE 'GRANT SELECT (telegram_report_mode), INSERT (telegram_report_mode), UPDATE (telegram_report_mode) ON directus_users TO directus_app';
    END IF;
  END IF;
END $$;
