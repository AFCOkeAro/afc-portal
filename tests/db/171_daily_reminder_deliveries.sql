-- Suite 171: daily reminder delivery idempotency table (0226).
\i services/directus/schema/migrations/20261219_0226_daily_reminder_deliveries.sql
\i services/directus/schema/migrations/20261219_0226_daily_reminder_deliveries.sql
DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.daily_reminder_deliveries') IS NOT NULL,
    'daily_reminder_deliveries', 'table exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app','public.daily_reminder_deliveries','INSERT'),
    'daily_reminder_deliveries', 'directus_app can insert deliveries');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
       WHERE conrelid = 'public.daily_reminder_deliveries'::regclass
         AND contype = 'u'
    ),
    'daily_reminder_deliveries', 'unique delivery constraint exists');
END $$;
