-- Suite 170: per-person Telegram report delivery mode (0225).
CREATE TABLE IF NOT EXISTS directus_users (
  id uuid PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS directus_fields (
  collection text NOT NULL,
  field text NOT NULL
);
\i services/directus/schema/migrations/20261219_0225_telegram_report_mode.sql
\i services/directus/schema/migrations/20261219_0225_telegram_report_mode.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='people'
        AND column_name='telegram_report_mode' AND is_nullable='NO'),
    'telegram_report_mode', 'people.telegram_report_mode exists and is required');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='directus_users'
        AND column_name='telegram_report_mode' AND is_nullable='NO'),
    'telegram_report_mode', 'directus_users.telegram_report_mode exists');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','people','telegram_report_mode','UPDATE'),
    'telegram_report_mode', 'directus_app can update people report mode');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM directus_fields WHERE collection='people' AND field='telegram_report_mode') = 1,
    'telegram_report_mode', 'directus_fields entry is idempotent');
END $$;
DROP TABLE IF EXISTS directus_fields;
DROP TABLE IF EXISTS directus_users;
