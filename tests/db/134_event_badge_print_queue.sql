-- tests/db/134_event_badge_print_queue.sql
--
-- Migration 0189: event badge print queue + print agents. Verifies shape,
-- grants, status/attempt checks and active-job uniqueness.

DO $$
DECLARE
  v_event uuid;
  v_agent uuid;
  v_job uuid;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.event_print_agents') IS NOT NULL
    AND to_regclass('public.event_print_jobs') IS NOT NULL,
    'print_queue', 'event_print_agents and event_print_jobs tables exist');
  PERFORM test_support.assert_true(
    has_table_privilege('directus_app', 'public.event_print_agents', 'SELECT')
    AND has_column_privilege('directus_app', 'public.event_print_agents', 'token_hash', 'INSERT')
    AND has_column_privilege('directus_app', 'public.event_print_agents', 'last_seen_at', 'UPDATE')
    AND has_table_privilege('directus_app', 'public.event_print_jobs', 'SELECT')
    AND has_column_privilege('directus_app', 'public.event_print_jobs', 'participant_name', 'INSERT')
    AND has_column_privilege('directus_app', 'public.event_print_jobs', 'printed_at', 'UPDATE'),
    'print_queue', 'directus_app has the print queue grants');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.role_table_grants
      WHERE table_schema = 'public' AND table_name IN ('event_print_agents', 'event_print_jobs')
        AND grantee = 'PUBLIC') = 0,
    'print_queue', 'PUBLIC holds nothing on print queue tables');

  INSERT INTO events (title, start_at, end_at) VALUES ('Print Queue Test Event', now(), now()+interval '1 day')
    RETURNING id INTO v_event;
  INSERT INTO event_print_agents (event, label, token_hash)
    VALUES (v_event, 'Desk printer', 'test-print-agent-hash-0189')
    RETURNING id INTO v_agent;
  INSERT INTO event_print_jobs (event, ticket_code, participant_name, source)
    VALUES (v_event, 'TEST-0189-1', 'Test Participant', 'staff')
    RETURNING id INTO v_job;
  PERFORM test_support.assert_true(
    (SELECT status FROM event_print_jobs WHERE id = v_job) = 'queued',
    'print_queue', 'a queued job defaults to queued');

  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO event_print_jobs (event, ticket_code, participant_name) VALUES (''' ||
      v_event || ''', ''TEST-0189-1'', ''Duplicate Active'')',
    '23505', 'print_queue', 'one active job per event ticket');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO event_print_jobs (event, ticket_code, participant_name, status) VALUES (''' ||
      v_event || ''', ''TEST-0189-2'', ''Bad Status'', ''teleported'')',
    '23514', 'print_queue', 'unknown job status is refused');

  DELETE FROM event_print_jobs WHERE id = v_job;
  DELETE FROM event_print_agents WHERE id = v_agent;
  DELETE FROM events WHERE id = v_event;
END $$;
