\i services/directus/schema/migrations/20261218_0210_youth_purse_approver.sql

DO $$
DECLARE
  v_area uuid; v_zone uuid; v_branch uuid; v_person uuid; v_acc uuid; v_tx uuid;
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='youth_purse_transactions'
        AND column_name='approver_person' AND data_type='uuid'
    ),
    'youth_purse_approver', 'purse transaction approver_person column exists');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_indexes
      WHERE schemaname='public' AND indexname='youth_purse_transactions_approver_idx'
    ),
    'youth_purse_approver', 'approver person index exists');
  INSERT INTO areas (name, code) VALUES ('Test Approver Area','TEST-YPA-0210') RETURNING id INTO v_area;
  INSERT INTO zones (area, name, code) VALUES (v_area,'Test Approver Zone','TEST-YPAZ-0210') RETURNING id INTO v_zone;
  INSERT INTO branches (zone, area, name, code) VALUES (v_zone,v_area,'Test Approver Branch','TEST-YPAB-0210') RETURNING id INTO v_branch;
  INSERT INTO people (first_name, last_name) VALUES ('Test','Approver') RETURNING id INTO v_person;
  INSERT INTO youth_officers (person, role, scope_level, area, zone, branch)
    VALUES (v_person, 'youth_leader', 'branch', v_area, v_zone, v_branch);
  INSERT INTO youth_purse_accounts (scope_level, branch, name, opening_balance)
    VALUES ('branch', v_branch, 'Approver Purse', 1000) RETURNING id INTO v_acc;
  INSERT INTO youth_purse_transactions (account, entry_date, entry_type, amount, approver_person)
    VALUES (v_acc, '2026-12-18', 'outflow', 250, v_person) RETURNING id INTO v_tx;
  PERFORM test_support.assert_true(
    (SELECT approver_person FROM youth_purse_transactions WHERE id=v_tx) = v_person,
    'youth_purse_approver', 'transaction stores linked approver person');
  DELETE FROM youth_purse_transactions WHERE id=v_tx;
  DELETE FROM youth_purse_accounts WHERE id=v_acc;
  DELETE FROM youth_officers WHERE person=v_person;
  DELETE FROM branches WHERE id=v_branch;
  DELETE FROM zones WHERE id=v_zone;
  DELETE FROM areas WHERE id=v_area;
END $$;
