-- Suite 207: batch 96 daily cash worksheet other chart inflows (0287).

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'finance_weekly_cash_certificates'
        AND column_name = 'other_inflows'
        AND data_type = 'jsonb'
    ),
    'cash_certificate_inflows',
    '0287 adds other_inflows jsonb to weekly cash certificates');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'finance_weekly_cash_certificates', 'other_inflows', 'INSERT')
    AND has_column_privilege('directus_app', 'finance_weekly_cash_certificates', 'other_inflows', 'UPDATE')
    AND has_column_privilege('directus_app', 'finance_weekly_cash_certificates', 'other_inflows', 'SELECT'),
    'cash_certificate_inflows',
    'directus_app can read and write worksheet other_inflows');
END $$;

-- Round-trip an extra inflow row then clear it before rollback checks.
DO $$
DECLARE
  v_branch uuid;
  v_id uuid;
BEGIN
  SELECT id INTO v_branch FROM branches LIMIT 1;
  IF v_branch IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO finance_weekly_cash_certificates
    (branch, period_month, week_no, denomination_counts, other_contributions,
     other_inflows, cash_before_bank, bank_balance, total_cash)
  VALUES
    (v_branch, '2026-12', 1, '{}'::jsonb, '{}'::jsonb,
     '[{"account":"00000000-0000-0000-0000-000000000000","bank_amount":100,"cash_amount":0,"note":"test"}]'::jsonb,
     0, 0, 0)
  RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT jsonb_array_length(other_inflows) FROM finance_weekly_cash_certificates WHERE id = v_id) = 1,
    'cash_certificate_inflows',
    'worksheet stores other chart-of-account inflow rows');
  DELETE FROM finance_weekly_cash_certificates WHERE id = v_id;
END $$;
