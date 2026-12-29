-- Suite 120: worker profile claims (0123).
\i services/directus/schema/migrations/20261205_0123_worker_claims.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM worker_claims) >= 0,
    'worker-claims', '120.1: the worker_claims register exists and reads');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'worker_claims' AND column_name = 'idempotency_key'
    ),
    'worker-claims', '120.2: idempotency key column present');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'worker_claims', 'SELECT')
    AND has_table_privilege('directus_app', 'worker_claims', 'INSERT')
    AND has_table_privilege('directus_app', 'worker_claims', 'UPDATE'),
    'worker-claims', '120.3: the app role may read, insert and update claims');
  PERFORM test_support.assert_true(
    NOT has_table_privilege('directus_app', 'worker_claims', 'DELETE'),
    'worker-claims', '120.4: no delete grant — corrections are new states');
END
$$;
