-- Suite 121: worker claims may match the Google Sheet register (0124).
\i services/directus/schema/migrations/20261205_0124_worker_claim_sheet.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'worker_claims' AND column_name = 'source'
    ),
    'worker-sheet', '121.1: the claim source column exists');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
       WHERE table_name = 'worker_claims' AND column_name = 'sheet_wid'
    ),
    'worker-sheet', '121.2: the sheet row id column exists');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'worker_claims', 'SELECT')
    AND has_table_privilege('directus_app', 'worker_claims', 'INSERT')
    AND has_table_privilege('directus_app', 'worker_claims', 'UPDATE'),
    'worker-sheet', '121.3: the app role keeps full row access');
END
$$;
