-- tests/db/105_ticket_email_marker_grant.sql
--
-- AFC-1312 contract: the one-send marker column grant.
--
-- 0074 added event_registrations.ticket_email_sent_at (column + the
-- directus_fields metadata row) but no Postgres column grant, so the
-- flow-send marker PATCH (directusFetch PATCH
-- /items/event_registrations/{id} with {ticket_email_sent_at}) failed
-- at the PG layer as directus_app: the email sent, the route answered
-- 502 ticket_email_mark_failed, already_sent never armed, and a Flow
-- retry re-sent the ticket email (live duplicate confirmed on CT105
-- staging 2026-11-30; the same chain is live on CT106). 0075 grants
-- exactly UPDATE on that column to directus_app. This suite pins the
-- layer.
--
--   105.1 guarded skip   -- 0075 on a database that has the collection
--                          but not the column: NOTICE skip, nothing
--                          granted, boot never breaks (0073/0074
--                          pattern).
--   105.2 the defect     -- 0074 re-applied: the column exists and
--                          directus_app still cannot UPDATE it, because
--                          0074 grants nothing.
--   105.3 the fix        -- 0075 re-applied: the marker joins the
--                          UPDATE set and nothing else moves. Exact
--                          UPDATE/INSERT column sets pinned (no
--                          widening, no marker INSERT), no DELETE, no
--                          table-level UPDATE, and the marker write the
--                          route makes succeeds as directus_app.
--   105.4 the reversal   -- the down file revokes exactly this grant:
--                          the marker write is refused again, while
--                          the column, its comment, the stamped value
--                          and every other grant survive. Forward
--                          re-applied afterwards so the layer survives
--                          this suite; rerun pinned as a no-op.
--   105.5 allowlists     -- the 0074 comment contract as migration
--                          behaviour, not fixture prose: doubles where
--                          the marker has contaminated the public
--                          create row and the registration_writer
--                          create row; 0072 re-applied converges the
--                          writer row to the 18-field allowlist and
--                          deletes the public row, so no
--                          event_registrations create allowlist
--                          anywhere carries the marker.
--
-- What this suite does NOT assert (stated, not missing): the HTTP
-- half -- flow-send {status:'sent'} then {status:'already_sent'} with
-- the marker stamped -- runs against staging with the real Directus
-- policy and SMTP (the issue's operator step), not here. The
-- directus_fields metadata row: this harness never boots Directus, so
-- 0074's metadata block takes its guarded NOTICE skip here; the row is
-- pinned by 0074's own pattern and by the staging deploy.
--
-- Gate layer reinstall (the 104 precedent): suite 86 exercises the
-- 0021 down/up cycle and rebuilds the bare 0021 registers, which drops
-- the 0070/0071 trigger layer, the idempotency column, and the 0074
-- marker column (a deploy always runs the full chain in order). Suite
-- 104 reinstalls 0070/0071/0072; this suite reinstalls the
-- 0074/0075 layer by applying the files themselves. Both are
-- rerunnable.
--
-- Probe hygiene: every row this suite writes is deleted before it ends
-- (the 86 precedent -- later rollback probes assume empty registers).
-- The doubles are dropped at the end so they never leak into another
-- suite.

-- ---------------------------------------------------------------------------
-- 105.1 GUARDED SKIP. The collection is present (86's re-applied 0021
--      registers), the column is not: 0075 must NOTICE-skip, not fail,
--      and grant nothing.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM test_support.assert_equals(
    test_support.column_exists('event_registrations', 'ticket_email_sent_at')::text,
    'false', 'ticket-email-marker',
    'precondition: the bare 0021 registers carry no marker column (86 rebuilt them; 104 reinstalled only 0070/0071/0072)');
END $$;

\i services/directus/schema/migrations/20261130_0075_ticket_email_sent_at_grant.sql

DO $$
BEGIN
  PERFORM test_support.assert_equals(
    test_support.column_exists('event_registrations', 'ticket_email_sent_at')::text,
    'false', 'ticket-email-marker',
    'guarded skip: the column-absent path NOTICE-skips without creating anything (boot never breaks on a partial database)');
END $$;

-- ---------------------------------------------------------------------------
-- 105.2 THE DEFECT. 0074 re-applied: the column exists, the grant does
--      not. This is the state production has run in since PR #163.
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/20261127_0074_ticket_email_sent_at.sql

DO $$
BEGIN
  PERFORM test_support.assert_equals(
    test_support.column_exists('event_registrations', 'ticket_email_sent_at')::text,
    'true', 'ticket-email-marker',
    '0074 re-applied: the marker column exists (its directus_fields block takes the guarded NOTICE skip here: Directus never booted in this harness)');
  PERFORM test_support.assert_true(
    NOT has_column_privilege('directus_app', 'public.event_registrations',
      'ticket_email_sent_at', 'UPDATE'),
    'ticket-email-marker',
    '0074 grants nothing: directus_app cannot UPDATE the marker column (the defect, restated as a pin)');
END $$;

-- ---------------------------------------------------------------------------
-- 105.3 THE FIX. 0075 applied: exactly one column joins the UPDATE set.
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/20261130_0075_ticket_email_sent_at_grant.sql

DO $$
DECLARE
  -- The complete UPDATE ceiling for directus_app on
  -- event_registrations after 0075: 0021's 25 named columns +
  -- 0070's idempotency_key + the marker + 0096's three check-in
  -- attribution columns (30). Alphabetical, pinned exactly, so a widening
  -- fails here and a lost grant fails here.
  v_upd text := 'age_group,allergies,amount_expected,amount_paid,branch,check_in_device,check_in_method,checked_in_at,checked_in_by,consent_signed_at,date_of_birth,email,emergency_contact_name,emergency_contact_phone,group_code,guardian_consent,guardian_email,guardian_name,guardian_phone,idempotency_key,medical_notes,payment_reference,payment_status,person,phone,registrant_first_name,registrant_last_name,registration_status,source,ticket_code,ticket_email_sent_at';
  -- The INSERT ceiling: 0021's 26 named columns + idempotency_key.
  -- No marker: the column is server-stamped through the PATCH after a
  -- successful send, never an insert field.
  v_ins text := 'age_group,allergies,amount_expected,amount_paid,branch,consent_signed_at,date_of_birth,email,emergency_contact_name,emergency_contact_phone,event,group_code,guardian_consent,guardian_email,guardian_name,guardian_phone,idempotency_key,medical_notes,payment_reference,payment_status,person,phone,registrant_first_name,registrant_last_name,registration_status,source,ticket_code';
BEGIN
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.event_registrations',
      'ticket_email_sent_at', 'UPDATE'),
    'ticket-email-marker',
    '0075 applied: directus_app may UPDATE the marker column (the fix)');
  PERFORM test_support.assert_true(
    NOT has_column_privilege('directus_app', 'public.event_registrations',
      'ticket_email_sent_at', 'INSERT'),
    'ticket-email-marker',
    'no INSERT on the marker column (server-stamped via the PATCH, never an insert field)');

  -- Exact UPDATE column set over every column of the table: the
  -- marker is in, and nothing else moved in with it.
  PERFORM test_support.assert_equals(
    (SELECT string_agg(c.column_name, ',' ORDER BY c.column_name)
       FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND c.table_name = 'event_registrations'
        AND has_column_privilege('directus_app', 'public.event_registrations',
          c.column_name, 'UPDATE')),
    v_upd, 'ticket-email-marker',
    'the UPDATE set is exactly 0021 (25) + idempotency_key (0070) + ticket_email_sent_at (0075) + check-in attribution (0096)');

  -- Exact INSERT column set: no marker, no widening.
  PERFORM test_support.assert_equals(
    (SELECT string_agg(c.column_name, ',' ORDER BY c.column_name)
       FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND c.table_name = 'event_registrations'
        AND has_column_privilege('directus_app', 'public.event_registrations',
          c.column_name, 'INSERT')),
    v_ins, 'ticket-email-marker',
    'the INSERT set is exactly 0021 (26) + idempotency_key (0070); the marker stays out');
END $$;

-- ---------------------------------------------------------------------------
-- 105.3b BEHAVIOUR. The marker write the route makes, at the layer that
--       refused it, as the identity the route runs under.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_event uuid;
  v_row uuid;
BEGIN
  INSERT INTO events (title, start_at, end_at, capacity, waitlist_enabled)
    VALUES ('Marker Grant Probe', now(), now(), NULL, false) RETURNING id INTO v_event;
  INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, ticket_code)
    VALUES (v_event, 'Marker', 'Probe', 'tix-105-probe') RETURNING id INTO v_row;

  -- as_role persists the write (probe() would discard it), so the
  -- stamped marker can be read back below. 21 precedent for the
  -- restore: SET LOCAL ROLE leaks to the end of the transaction.
  PERFORM test_support.as_role('directus_app',
    'UPDATE event_registrations SET ticket_email_sent_at = now() WHERE id = '''
    || v_row::text || '''');
  PERFORM test_support.as_role(NULL, $q$SELECT 1$q$);   -- restore the session role

  PERFORM test_support.assert_true(
    (SELECT ticket_email_sent_at IS NOT NULL FROM event_registrations WHERE id = v_row),
    'ticket-email-marker',
    'directus_app stamps the marker (the one-send guard arms)');

  PERFORM test_support.assert_raises('directus_app',
    'INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, ticket_email_sent_at) VALUES ('''
      || v_event::text || ''', ''No'', ''Marker'', now())',
    '42501', 'ticket-email-marker',
    'a marker INSERT is refused at the grant layer (the column is never an insert field)');
  PERFORM test_support.assert_raises('directus_app',
    $q$UPDATE event_registrations SET id = id WHERE false$q$,
    '42501', 'ticket-email-marker',
    'the grant ceiling stays column-level: the ungranted id column refuses, so 0075 added no table-level UPDATE');
  PERFORM test_support.assert_raises('directus_app',
    $q$DELETE FROM event_registrations WHERE false$q$,
    '42501', 'ticket-email-marker',
    'directus_app still holds no DELETE (retention guard untouched by 0075)');
END $$;

-- ---------------------------------------------------------------------------
-- 105.4 THE REVERSAL. The down file revokes exactly this grant; the
--      column, its comment, the stamped value and every other grant
--      survive. Forward re-applied afterwards, rerun pinned as a no-op.
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/rollback/20261130_0075_ticket_email_sent_at_grant.down.sql

DO $$
DECLARE
  v_upd text := 'age_group,allergies,amount_expected,amount_paid,branch,check_in_device,check_in_method,checked_in_at,checked_in_by,consent_signed_at,date_of_birth,email,emergency_contact_name,emergency_contact_phone,group_code,guardian_consent,guardian_email,guardian_name,guardian_phone,idempotency_key,medical_notes,payment_reference,payment_status,person,phone,registrant_first_name,registrant_last_name,registration_status,source,ticket_code,ticket_email_sent_at';
BEGIN
  PERFORM test_support.assert_true(
    NOT has_column_privilege('directus_app', 'public.event_registrations',
      'ticket_email_sent_at', 'UPDATE'),
    'ticket-email-marker',
    'rollback: the marker grant is revoked (the defect state returns by choice)');
  PERFORM test_support.assert_equals(
    test_support.column_exists('event_registrations', 'ticket_email_sent_at')::text,
    'true', 'ticket-email-marker',
    'rollback: the column survives (0074 owns it; this reversal is grant-only)');
  PERFORM test_support.assert_true(
    (SELECT ticket_email_sent_at IS NOT NULL FROM event_registrations
       WHERE ticket_code = 'tix-105-probe'),
    'ticket-email-marker',
    'rollback: an already-stamped marker survives (the reversal revokes nothing stored)');
  PERFORM test_support.assert_equals(
    (SELECT string_agg(c.column_name, ',' ORDER BY c.column_name)
       FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND c.table_name = 'event_registrations'
        AND has_column_privilege('directus_app', 'public.event_registrations',
          c.column_name, 'UPDATE')),
    (SELECT string_agg(f, ',' ORDER BY f)
       FROM unnest(string_to_array(v_upd, ',')) AS f
      WHERE f <> 'ticket_email_sent_at'),
    'ticket-email-marker',
    'rollback: the UPDATE set returns to exactly 0021 (25) + idempotency_key -- nothing else moved');
  PERFORM test_support.assert_raises('directus_app',
    $q$UPDATE event_registrations SET ticket_email_sent_at = now() WHERE ticket_code = 'tix-105-probe'$q$,
    '42501', 'ticket-email-marker',
    'rollback behaviour: the marker write is refused again (the restated defect)');
END $$;

\i services/directus/schema/migrations/20261130_0075_ticket_email_sent_at_grant.sql

-- Rerun: the re-grant is a no-op, the set is unchanged.
\i services/directus/schema/migrations/20261130_0075_ticket_email_sent_at_grant.sql

DO $$
DECLARE
  v_upd text := 'age_group,allergies,amount_expected,amount_paid,branch,check_in_device,check_in_method,checked_in_at,checked_in_by,consent_signed_at,date_of_birth,email,emergency_contact_name,emergency_contact_phone,group_code,guardian_consent,guardian_email,guardian_name,guardian_phone,idempotency_key,medical_notes,payment_reference,payment_status,person,phone,registrant_first_name,registrant_last_name,registration_status,source,ticket_code,ticket_email_sent_at';
BEGIN
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app', 'public.event_registrations',
      'ticket_email_sent_at', 'UPDATE'),
    'ticket-email-marker',
    'forward re-applied after the reversal: the layer survives this suite');
  PERFORM test_support.assert_equals(
    (SELECT string_agg(c.column_name, ',' ORDER BY c.column_name)
       FROM information_schema.columns c
      WHERE c.table_schema = 'public'
        AND c.table_name = 'event_registrations'
        AND has_column_privilege('directus_app', 'public.event_registrations',
          c.column_name, 'UPDATE')),
    v_upd, 'ticket-email-marker',
    'rerun: the re-grant is a no-op (the UPDATE set is unchanged by a second 0075)');
END $$;

-- Probe hygiene before the allowlist section: no suite row survives.
DO $$
DECLARE
  v_event uuid;
BEGIN
  DELETE FROM event_registrations WHERE ticket_code = 'tix-105-probe';
  DELETE FROM events WHERE title = 'Marker Grant Probe' RETURNING id INTO v_event;
  PERFORM test_support.assert_true(v_event IS NOT NULL
    AND (SELECT count(*) FROM event_registrations) = 0, 'ticket-email-marker',
    'probe rows cleaned (empty registers for later rollback probes)');
END $$;

-- ---------------------------------------------------------------------------
-- 105.5 ALLOWLISTS. The 0074 comment contract, as migration behaviour:
--      doubles where the marker has contaminated both the public create
--      row and the registration_writer create row. 0072 re-applied
--      converges the writer row to the 18-field allowlist and deletes
--      the public row -- so no event_registrations create allowlist
--      anywhere carries the marker. directus_permissions /
--      directus_policies / directus_access are test doubles (the 104
--      precedent); 0072 reads policy / collection / action / fields,
--      the policy name, and the anonymous access linkage.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS directus_policies (
  id   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL
);

CREATE TABLE IF NOT EXISTS directus_access (
  id     uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  role   uuid,
  "user" uuid,
  policy uuid
);

CREATE TABLE IF NOT EXISTS directus_permissions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy      uuid,
  collection  text NOT NULL,
  action      text NOT NULL,
  fields      text NOT NULL DEFAULT '',
  permissions jsonb
);

DO $$
DECLARE
  v_public uuid;
  v_writer uuid;
  v_staff uuid;
BEGIN
  INSERT INTO directus_policies (name) VALUES ('afc-public-reader') RETURNING id INTO v_public;
  INSERT INTO directus_policies (name) VALUES ('registration_writer') RETURNING id INTO v_writer;
  INSERT INTO directus_policies (name) VALUES ('staff-policy') RETURNING id INTO v_staff;
  INSERT INTO directus_access (role, "user", policy) VALUES (NULL, NULL, v_public);

  -- The contamination this section pins against: the marker column
  -- smuggled into a public create row and into the writer allowlist.
  INSERT INTO directus_permissions (policy, collection, action, fields)
    VALUES (v_public, 'event_registrations', 'create',
      'event,registrant_first_name,registrant_last_name,ticket_email_sent_at');
  INSERT INTO directus_permissions (policy, collection, action, fields)
    VALUES (v_writer, 'event_registrations', 'create',
      'age_group,allergies,branch,date_of_birth,email,emergency_contact_name,emergency_contact_phone,event,guardian_consent,guardian_email,guardian_name,guardian_phone,idempotency_key,medical_notes,phone,registrant_first_name,registrant_last_name,registration_status,ticket_email_sent_at');
  -- A legitimate staff walk-in create row (source=staff): clean, and it
  -- must survive the convergence untouched.
  INSERT INTO directus_permissions (policy, collection, action, fields)
    VALUES (v_staff, 'event_registrations', 'create',
      'event,registrant_first_name,registrant_last_name,email,source');
END $$;

\i services/directus/schema/migrations/20261127_0072_revoke_public_create_writer_role.sql

DO $$
DECLARE
  v_writer uuid;
  v_staff uuid;
  v_allow text := 'age_group,allergies,branch,date_of_birth,email,emergency_contact_name,emergency_contact_phone,event,guardian_consent,guardian_email,guardian_name,guardian_phone,idempotency_key,medical_notes,phone,registrant_first_name,registrant_last_name,registration_status';
BEGIN
  SELECT id INTO v_writer FROM directus_policies WHERE name = 'registration_writer';
  SELECT id INTO v_staff FROM directus_policies WHERE name = 'staff-policy';

  PERFORM test_support.assert_equals(
    (SELECT p.fields FROM directus_permissions p
      WHERE p.policy = v_writer AND p.collection = 'event_registrations'
        AND p.action = 'create'),
    v_allow, 'ticket-email-marker',
    'the writer allowlist converges to exactly the 18 fields: 0072 strips the marker, not the fixture');

  PERFORM test_support.assert_equals(
    (SELECT count(*)::text FROM directus_permissions p
       JOIN directus_access a ON a.policy = p.policy
      WHERE p.collection = 'event_registrations'
        AND a.role IS NULL AND a."user" IS NULL),
    '0', 'ticket-email-marker',
    'the marker-contaminated public create row is deleted: no public allowlist exists to carry the marker');

  PERFORM test_support.assert_equals(
    (SELECT count(*)::text FROM directus_permissions p
      WHERE p.collection = 'event_registrations'
        AND string_to_array(p.fields, ',') @> ARRAY['ticket_email_sent_at']),
    '0', 'ticket-email-marker',
    'no event_registrations create allowlist anywhere carries ticket_email_sent_at (the 0074 comment contract, enforced by the 0072 convergence)');

  PERFORM test_support.assert_equals(
    (SELECT p.fields FROM directus_permissions p
      WHERE p.policy = v_staff AND p.collection = 'event_registrations'
        AND p.action = 'create'),
    'event,registrant_first_name,registrant_last_name,email,source', 'ticket-email-marker',
    'the staff walk-in create row survives untouched (and carries no marker)');
END $$;

-- Probe hygiene (86 precedent): the doubles never leak into another suite.
DROP TABLE IF EXISTS directus_permissions;
DROP TABLE IF EXISTS directus_access;
DROP TABLE IF EXISTS directus_policies;
