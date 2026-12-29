-- Suite 208: batch 97 requisition partial payments (0288).

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'finance_requisitions'
        AND column_name = 'paid_amount'
        AND numeric_precision = 14
    )
    AND EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'finance_requisitions'
        AND column_name = 'payment_history'
        AND data_type = 'jsonb'
    ),
    'requisition_payments',
    '0288 adds paid_amount and payment_history to requisitions');

  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'finance_requisitions', 'paid_amount', 'UPDATE')
    AND has_column_privilege('directus_app', 'finance_requisitions', 'payment_history', 'UPDATE'),
    'requisition_payments',
    'directus_app can record requisition payments');

  PERFORM test_support.assert_true(
    pg_get_constraintdef(
      (SELECT oid FROM pg_constraint WHERE conname = 'finance_requisitions_status_check')
    ) LIKE '%part_paid%',
    'requisition_payments',
    'requisition status check accepts part_paid');
END $$;

DO $$
DECLARE
  v_branch uuid;
  v_id uuid;
BEGIN
  SELECT id INTO v_branch FROM branches LIMIT 1;
  IF v_branch IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO finance_requisitions
    (branch, requester_name, account_name, account_number, bank_name,
     total_amount, paid_amount, status, payment_history)
  VALUES
    (v_branch, 'Test Requester', 'Test Account', '0123456789', 'Test Bank',
     100000, 40000, 'part_paid',
     '[{"amount":40000,"note":"part payment"}]'::jsonb)
  RETURNING id INTO v_id;
  PERFORM test_support.assert_true(
    (SELECT paid_amount FROM finance_requisitions WHERE id = v_id) = 40000
    AND (SELECT jsonb_array_length(payment_history) FROM finance_requisitions WHERE id = v_id) = 1,
    'requisition_payments',
    'requisition stores part payment and balance history');
  DELETE FROM finance_requisitions WHERE id = v_id;
END $$;
