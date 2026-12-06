-- Suite 122: HQ worker id on people (0127).
\i services/directus/schema/migrations/20261206_0127_worker_hq_id.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'people' AND column_name = 'hq_worker_id'
    ),
    'worker-hq-id', '122.1: the HQ worker id column exists');
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'people', 'hq_worker_id', 'SELECT')
    AND has_column_privilege('directus_app', 'people', 'hq_worker_id', 'INSERT')
    AND has_column_privilege('directus_app', 'people', 'hq_worker_id', 'UPDATE'),
    'worker-hq-id', '122.2: the app role may read, insert and update it');
END
$$;
