-- tests/db/86_events_registrations.sql
--
-- AFC-566 (parent AFC-460). THE EVENTS + REGISTRATIONS REGISTER CONTRACT.
--
-- Staging 500s on /api/events/* traced to the same class as AFC-550 and
-- 0020: the routes read events + event_registrations, but no versioned
-- migration created them (0005 adds invite columns only conditionally;
-- 0017 adds group_code only conditionally). 0021 closes the gap. This suite
-- pins what the portal routes need from those tables.
--
--   86.1  shape         -- both tables exist with the columns the routes
--                           select (EVENT_FIELDS / REGISTRATION_FIELDS),
--                           the documented types, nullability and defaults.
--   86.2  enums         -- event_type/visibility/status/registration_status/
--                           payment_status/source/age_group outside the
--                           documented sets are rejected (23514); slug and
--                           ticket_code unique; group_code length gate.
--   86.3  links         -- registration to a missing event fails (23503);
--                           event on a missing branch fails; registration
--                           person SET NULLs (pinned via confdeltype, never
--                           by deleting a retention-managed person);
--                           deleting an event CASCADES its registrations;
--                           the 0005 merge stays open (no
--                           event_invites_event_fkey -- choice 6).
--   86.4  overlap       -- re-applying 0005 + 0017 changes nothing: the
--                           invite deltas and group_code are IF NOT EXISTS
--                           no-ops over 0021's tables.
--   86.5  guards        -- the app identity reads/inserts/updates
--                           operational columns and deletes nothing (42501
--                           on DELETE); validation rejects bad rows for the
--                           app too.
--   86.6  rerun         -- re-applying 20261020_0021 changes nothing.
--   86.7  empty rollback -- with no rows the down script drops both
--                           registers; the forward file is re-applied after.
--   86.8  acceptance    -- zero orphan registrations, zero duplicate
--                           tickets.
--
-- What this suite does NOT assert (stated, not missing): the HTTP half --
-- branch scoping, capability gates, check-in idempotency, group
-- idempotency keys -- lives in the route layer and is covered by
-- tests/web/event-registration-completion.contract.mjs. No retention probe:
-- these registers carry no retention clock; erasure runs as
-- retention_worker.

-- ---------------------------------------------------------------------------
-- 86.1  SHAPE. Tables, columns, types, nullability, defaults.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_nullable text;
  v_default text;
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.events') IS NOT NULL
    AND to_regclass('public.event_registrations') IS NOT NULL, 'events',
    'events and event_registrations both exist');

  -- Route-selected event columns (EVENT_FIELDS in index.get + [id].get).
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'events'
        AND column_name IN ('id', 'title', 'slug', 'summary', 'event_type',
          'branch', 'start_at', 'end_at', 'location', 'address', 'capacity',
          'waitlist_enabled', 'registration_open', 'registration_opens_at',
          'registration_closes_at', 'fee_amount', 'currency',
          'requires_guardian_consent', 'collect_medical', 'age_min',
          'age_max', 'visibility', 'status')) = 23, 'events',
    'events carries every column the routes select (23 incl. slug, visibility)');

  -- 0005 invite deltas ride the same table (no fork, no second ALTER).
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'events'
        AND column_name IN ('invite_eligible', 'invite_requires_approval',
          'live_join_url', 'reminders_enabled', 'reminder_offsets')) = 5, 'events',
    'events carries the five 0005 invite-delta columns');

  -- Route-selected registration columns (REGISTRATION_FIELDS, 27 incl.
  -- group_code + created_at which the S4 page and CSV need).
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'event_registrations'
        AND column_name IN ('id', 'event', 'person', 'registrant_first_name',
          'registrant_last_name', 'email', 'phone', 'date_of_birth',
          'age_group', 'branch', 'guardian_name', 'guardian_phone',
          'guardian_email', 'guardian_consent', 'consent_signed_at',
          'medical_notes', 'allergies', 'emergency_contact_name',
          'emergency_contact_phone', 'amount_expected', 'amount_paid',
          'payment_status', 'payment_reference', 'ticket_code',
          'group_code', 'registration_status', 'source', 'created_at')) = 28, 'events',
    'event_registrations carries every column the routes select (28 incl. group_code, ticket_code)');

  -- Slug/ticket are nullable UNIQUE (Flow-assigned, never client-sent).
  SELECT is_nullable INTO v_nullable FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'events'
     AND column_name = 'slug';
  PERFORM test_support.assert_equals(v_nullable, 'YES', 'events',
    'events.slug is nullable (Flow assigns it after create)');
  SELECT is_nullable INTO v_nullable FROM information_schema.columns
   WHERE table_schema = 'public' AND table_name = 'event_registrations'
     AND column_name = 'ticket_code';
  PERFORM test_support.assert_equals(v_nullable, 'YES', 'events',
    'ticket_code is nullable (Flow assigns it; staff path forbids it)');

  -- Defaults: draft/pending/not_required/public_form + invite flags.
  FOR v_default IN
    SELECT column_default FROM information_schema.columns
     WHERE table_schema = 'public'
       AND ((table_name = 'events' AND column_name IN ('status', 'invite_eligible', 'reminders_enabled'))
         OR (table_name = 'event_registrations' AND column_name IN ('registration_status', 'payment_status', 'source')))
  LOOP
    PERFORM test_support.assert_true(v_default IS NOT NULL, 'events',
      'reviewed default present (' || v_default || ')');
  END LOOP;
END $$;

-- ---------------------------------------------------------------------------
-- 86.2  ENUMS. Documented sets enforced at write; uniques enforced.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  PERFORM test_support.assert_raises(NULL,
    $q$INSERT INTO events (title, event_type, start_at, end_at) VALUES ('Rogue', 'rave', now(), now())$q$,
    '23514', 'events', 'an undocumented event_type is rejected at creation');
  PERFORM test_support.assert_raises(NULL,
    $q$INSERT INTO events (title, status, start_at, end_at) VALUES ('Rogue', 'teleported', now(), now())$q$,
    '23514', 'events', 'a non draft/published/closed/cancelled status is rejected');
  PERFORM test_support.assert_raises(NULL,
    $q$INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, registration_status) VALUES (gen_random_uuid(), 'A', 'B', 'teleported')$q$,
    '23514', 'events', 'an undocumented registration_status is rejected');
  PERFORM test_support.assert_raises(NULL,
    $q$INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, payment_status) VALUES (gen_random_uuid(), 'A', 'B', 'bartered')$q$,
    '23514', 'events', 'an undocumented payment_status is rejected');
  PERFORM test_support.assert_raises(NULL,
    $q$INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, source) VALUES (gen_random_uuid(), 'A', 'B', 'carrier_pigeon')$q$,
    '23514', 'events', 'an undocumented source is rejected');
  PERFORM test_support.assert_raises(NULL,
    $q$INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, group_code) VALUES (gen_random_uuid(), 'A', 'B', 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')$q$,
    '23514', 'events', 'a 65-char group_code is rejected (0017 length gate)');
END $$;

DO $$
DECLARE
  v_event uuid;
  v_event2 uuid;
BEGIN
  INSERT INTO events (title, slug, start_at, end_at)
    VALUES ('Slug Probe', 'slug-86-probe', now(), now()) RETURNING id INTO v_event;
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO events (title, slug, start_at, end_at) VALUES (''Slug Probe 2'', ''slug-86-probe'', now(), now())',
    '23505', 'events', 'events.slug unique is enforced (no forked event URLs)');

  INSERT INTO events (title, start_at, end_at)
    VALUES ('Ticket Probe', now(), now()) RETURNING id INTO v_event2;
  INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, ticket_code)
    VALUES (v_event2, 'Ticket', 'Holder', 'tix-86-probe');
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, ticket_code) VALUES (''' || v_event2::text || ''', ''Double'', ''Holder'', ''tix-86-probe'')',
    '23505', 'events', 'ticket_code unique is enforced (no double ticket)');

  DELETE FROM event_registrations WHERE ticket_code = 'tix-86-probe';
  DELETE FROM events WHERE id IN (v_event, v_event2);
END $$;

-- ---------------------------------------------------------------------------
-- 86.3  LINKS. FKs fail closed; delete semantics per §7 + choice 2.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_branch uuid;
  v_event uuid;
  v_orphan uuid := gen_random_uuid();
BEGIN
  SELECT id INTO v_branch FROM branches LIMIT 1;

  -- Registration to a missing event fails (23503), never silently.
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name) VALUES (''' || v_orphan::text || ''', ''No'', ''Event'')',
    '23503', 'events', 'a registration on a missing event is rejected');

  -- Event on a missing branch fails (stated choice 1: RESTRICT parent).
  PERFORM test_support.assert_raises(NULL,
    'INSERT INTO events (title, branch, start_at, end_at) VALUES (''Nowhere'', ''' || v_orphan::text || ''', now(), now())',
    '23503', 'events', 'an event on a missing branch is rejected');

  INSERT INTO events (title, branch, start_at, end_at)
    VALUES ('Link Event', v_branch, now(), now()) RETURNING id INTO v_event;
  INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name)
    VALUES (v_event, 'Link', 'Member');

  -- Event delete CASCADES its registrations (§7: meaningless without the event).
  DELETE FROM events WHERE id = v_event;
  PERFORM test_support.assert_true(
    NOT EXISTS (SELECT 1 FROM event_registrations WHERE event = v_event), 'events',
    'deleting an event cascades its registrations');

  -- Person link is SET NULL (pinned via the constraint definition -- people
  -- rows are retention-managed and cannot be deleted even by the migrator,
  -- so no live-fire delete here).
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
             WHERE conname = 'event_registrations_person_fkey'
               AND confdeltype = 'n'), 'events',
    'registration person FK is SET NULL (person leaving never deletes the row)');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint
             WHERE conname = 'event_registrations_event_fkey'
               AND confdeltype = 'c'), 'events',
    'registration event FK is CASCADE (row meaningless without its event)');

  -- The 0005 merge stays OPEN (choice 6): no FK on event_invites.event,
  -- because suite 73 pins bare-uuid inserts as fixtures.
  PERFORM test_support.assert_true(
    NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_invites_event_fkey'), 'events',
    'no event_invites_event_fkey: the 0005 merge stays visibly open, never silently assumed');

  -- The 0013 + 0011 merges are CLOSED from the events side (§3): the FKs
  -- this migration added under the owning migrations' fixed names.
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_referrals_event_fkey'), 'events',
    'event_referrals_event_fkey present: 0021 closed the 0013 merge');
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'blessings_event_fkey'), 'events',
    'blessings_event_fkey present: 0021 closed the 0011 merge (fact survives its event, SET NULL)');
END $$;

-- ---------------------------------------------------------------------------
-- 86.4  OVERLAP. Re-applying 0005 + 0017 + 0013 changes nothing over 0021:
--        the invite deltas, group_code and §9.6 columns are IF NOT EXISTS
--        no-ops, and the merge FKs are already present under their fixed
--        names (0010 §3 precedent: the parent-landing slice closes them).
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/20261020_0005_event_invites.sql

\i services/directus/schema/migrations/20261020_0017_event_group_code.sql

\i services/directus/schema/migrations/20261020_0013_office.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'events'
               AND column_name = 'invite_eligible')
    AND EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'events'
               AND column_name = 'overview')
    AND EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'events'
               AND column_name = 'invite_a_friend_enabled')
    AND EXISTS (SELECT 1 FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'event_registrations'
               AND column_name = 'group_code')
    AND EXISTS (SELECT 1 FROM pg_constraint
             WHERE conname = 'event_registrations_group_code_len')
    AND EXISTS (SELECT 1 FROM pg_constraint
             WHERE conname = 'event_referrals_event_fkey')
    AND EXISTS (SELECT 1 FROM pg_constraint
             WHERE conname = 'blessings_event_fkey'), 'events',
    'overlap: invite deltas, §9.6 columns, group_code + CHECK and both merge FKs survive the 0005/0017/0013 re-apply');
  PERFORM test_support.assert_true(
    to_regclass('public.events') IS NOT NULL
    AND to_regclass('public.event_registrations') IS NOT NULL, 'events',
    'overlap: both 0021 tables survive the re-apply');
END $$;

-- ---------------------------------------------------------------------------
-- 86.5  GUARDS. The app reads/inserts/updates operational columns and
--        deletes nothing; validation rejects bad rows for the app too.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_event uuid;
BEGIN
  INSERT INTO events (title, start_at, end_at)
    VALUES ('Guard Event', now(), now()) RETURNING id INTO v_event;

  PERFORM test_support.assert_not_raises('directus_app',
    $q$SELECT count(*) FROM events$q$,
    'events', 'app reads events');
  PERFORM test_support.assert_not_raises('directus_app',
    $q$SELECT count(*) FROM event_registrations$q$,
    'events', 'app reads registrations (medical fields ride the grant; the route layer hides them per role)');

  PERFORM test_support.assert_not_raises('directus_app',
    $q$INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name) VALUES ($q$ ||
      '''' || v_event::text || ''', ''Guard'', ''Walk-in'')',
    'events', 'app creates the staff walk-in row (probe cleaned below)');
  PERFORM test_support.assert_not_raises('directus_app',
    $q$UPDATE event_registrations SET registration_status = 'confirmed' WHERE event IS NULL$q$,
    'events', 'app advances registration status (check-in path)');
  PERFORM test_support.assert_not_raises('directus_app',
    $q$UPDATE events SET status = status WHERE id IS NULL$q$,
    'events', 'app flips event status');

  PERFORM test_support.assert_not_raises('directus_app',
    $q$DELETE FROM events WHERE false$q$,
    'events', 'app may DELETE events (0112 guarded cleanup)');
  PERFORM test_support.assert_raises('directus_app',
    $q$DELETE FROM event_registrations WHERE false$q$,
    '42501', 'events', 'app cannot DELETE registrations (terminal states, never deleted)');
  PERFORM test_support.assert_raises('directus_app',
    $q$INSERT INTO event_registrations (event, registrant_first_name, registrant_last_name, registration_status) VALUES (gen_random_uuid(), 'Bad', 'Row', 'teleported')$q$,
    '23514', 'events', 'a bad status is rejected for the app too');

  DELETE FROM event_registrations WHERE event = v_event;
  DELETE FROM events WHERE id = v_event;
END $$;

-- ---------------------------------------------------------------------------
-- 86.6  RERUN. Re-applying 20261020_0021 changes nothing.
-- ---------------------------------------------------------------------------
\i services/directus/schema/migrations/20261020_0021_events_registrations.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.events') IS NOT NULL
    AND to_regclass('public.event_registrations') IS NOT NULL, 'events',
    'rerun: both tables present (IF NOT EXISTS, grants intact, seeds absent by design)');
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM events WHERE slug = 'slug-86-probe') = 0, 'events',
    'rerun: probe rows stayed cleaned (no invented catalogue data)');
END $$;

-- ---------------------------------------------------------------------------
-- 86.7  EMPTY ROLLBACK, DOCUMENTED ORDER. Down-order is load-bearing (0021
--        down header): 0023's events_attendance_session_fkey lives ON the
--        events table 0021's down drops, so 0023 reverses FIRST -- reversing
--        0021 alone would strand that FK. This section proves the
--        documented order end to end.
-- ---------------------------------------------------------------------------
-- Suite 79's office fixtures occupy events (one fixture event + its
-- referral, seeded there under the 0013 merge). The down scripts refuse
-- while rows exist, so this section parks those two known fixture rows,
-- runs the ordered empty rollback, re-applies forward in apply order, and
-- restores them byte for byte -- the 84.5 "restore the tree" posture.
-- 79's assertions already ran.
DO $$
BEGIN
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM event_registrations) = 0
    AND (SELECT count(*) FROM event_expenses) = 0
    AND (SELECT count(*) FROM attendance_sessions) = 0
    AND (SELECT count(*) FROM attendance_records) = 0, 'events',
    'pre-rollback: empty registers (probes above cleaned up; 88 has not run yet)');
  PERFORM test_support.assert_true(
    to_regclass('public.event_budgets') IS NULL
    OR (SELECT count(*) FROM event_budgets) = 0, 'events',
    'pre-rollback: budgets register empty (AFC-825: 0045 down refuses with rows)');

  DELETE FROM events WHERE id = '00000000-0000-4000-8000-0000000000e1';
  PERFORM test_support.assert_true(
    (SELECT count(*) FROM events) = 0
    AND NOT EXISTS (SELECT 1 FROM event_referrals
                     WHERE id = '61111111-1111-4111-8111-111111111111'), 'events',
    'pre-rollback: 79 fixture event parked (its referral cascaded with it)');
END $$;

-- 0034 links blessing_recipients to attendance_sessions/events; those FKs
-- would block the register drops below, so they are parked and re-added after.
-- AFC-826: 0050 links session_activities the same way; park its named FK too.
ALTER TABLE blessing_recipients DROP CONSTRAINT IF EXISTS blessing_recipients_session_fkey;
ALTER TABLE blessing_recipients DROP CONSTRAINT IF EXISTS blessing_recipients_event_fkey;
ALTER TABLE session_activities DROP CONSTRAINT IF EXISTS session_activities_session_fkey;
-- AFC-843: 0053 links event_speakers the same way; park its event FK too.
ALTER TABLE event_speakers DROP CONSTRAINT IF EXISTS event_speakers_event_fkey;
-- AFC-844: 0054 links event_resources the same way; park its event FK too.
ALTER TABLE event_resources DROP CONSTRAINT IF EXISTS event_resources_event_fkey;
-- AFC-828 phase 2: 0056 links event_feedback the same way; park its FK too.
ALTER TABLE event_feedback DROP CONSTRAINT IF EXISTS event_feedback_event_fkey;
-- AFC-828 phase 4: 0057 links event_testimonies the same way; park its FK too.
ALTER TABLE event_testimonies DROP CONSTRAINT IF EXISTS event_testimonies_event_fkey;
-- AFC-880: 0060 links event_collaborators the same way; park its FK too.
ALTER TABLE event_collaborators DROP CONSTRAINT IF EXISTS event_collaborators_event_fkey;
-- Batch 61: 0263 links event_drive_links to events; park its FK too.
ALTER TABLE event_drive_links DROP CONSTRAINT IF EXISTS event_drive_links_event_fkey;
-- AFC-883: 0061 links event_resources to sessions the same way; park its FK too.
ALTER TABLE event_resources DROP CONSTRAINT IF EXISTS event_resources_session_fkey;
-- AFC-1400: 0085 links flyer generations to events; park its FK too.
ALTER TABLE event_flyer_generations DROP CONSTRAINT IF EXISTS event_flyer_generations_event_fkey;
-- AFC-985 phase 2: 0096 links the device registry to events; park its FK too.
ALTER TABLE event_devices DROP CONSTRAINT IF EXISTS event_devices_event_fkey;
-- AFC-1400: 0084 links a speaker booking to its roster registration; park that FK too.
ALTER TABLE event_speakers DROP CONSTRAINT IF EXISTS event_speakers_registration_fkey;
-- AFC-1369: accommodation rooms/allocations link events and registrations;
-- park those FKs so the 0021 down/up cycle can rebuild the bare registers.
ALTER TABLE event_rooms DROP CONSTRAINT IF EXISTS event_rooms_event_fkey;
ALTER TABLE event_room_allocations DROP CONSTRAINT IF EXISTS event_room_allocations_event_fkey;
ALTER TABLE event_room_allocations DROP CONSTRAINT IF EXISTS event_room_allocations_registration_fkey;
-- AFC sessions epic: 0130 hangs speaker junctions off sessions and
-- activities; park them so the 0023 down below can drop its referents.
DROP TABLE IF EXISTS session_activity_speakers;
DROP TABLE IF EXISTS attendance_session_speakers;
\i services/directus/schema/migrations/rollback/20261020_0023_attendance_sessions.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.attendance_sessions') IS NULL
    AND to_regclass('public.attendance_records') IS NULL, 'events',
    'reverse order: sessions registers go first (0023 down)');
END $$;

\i services/directus/schema/migrations/rollback/20261025_0044_event_expenses.down.sql

-- AFC-825: event_budgets.event is RESTRICT on events, so the 0045 register
-- reverses here -- after the expenses drop, before the events drop. 0098
-- adds two non-seed spend categories; 0045's down refuses to shrink under a
-- live key, so park them (nothing references them here) and restore 0098
-- after the register is back.
DELETE FROM event_budgets WHERE category_key IN ('resources', 'admin_secretariat');
DELETE FROM expense_categories WHERE key IN ('resources', 'admin_secretariat');
\i services/directus/schema/migrations/rollback/20261028_0045_event_budgets.down.sql

-- 0115 teams reference events; remove the team register before rebuilding the
-- bare 0021 events table. Suite 114 re-applies 0115 later.
DROP TABLE IF EXISTS event_teams CASCADE;
DROP TABLE IF EXISTS event_minutes CASCADE;
-- 0169: event_income/event_settlements link events (RESTRICT); park
-- those FKs so the 0021 down/up cycle can rebuild the bare register.
-- Restored below after the 0096 re-apply.
ALTER TABLE event_income DROP CONSTRAINT IF EXISTS event_income_event_fkey;
ALTER TABLE event_settlements DROP CONSTRAINT IF EXISTS event_settlements_event_fkey;
-- 0170: fund allocations also link events (RESTRICT); park that FK too.
-- event_expenses.allocation_id drops with the 0044 register above.
ALTER TABLE event_fund_allocations DROP CONSTRAINT IF EXISTS event_fund_allocations_event_fkey;
-- 0172: feedback registration link references event_registrations;
-- park it so the 0021 down can drop that register.
ALTER TABLE event_feedback DROP CONSTRAINT IF EXISTS event_feedback_registration_fkey;
-- 0174: unit reports link events too; park that FK for the rebuild.
ALTER TABLE event_unit_reports DROP CONSTRAINT IF EXISTS event_unit_reports_event_fkey;
-- 0189: badge print queue/agents reference events and registrations; drop
-- them before the rebuild and restore the migration after the registers are back.
DROP TABLE IF EXISTS event_print_jobs CASCADE;
DROP TABLE IF EXISTS event_print_agents CASCADE;
DROP TABLE IF EXISTS event_print_templates CASCADE;
-- 0256: announcements link events; drop the register before rebuilding the
-- bare 0021 events table. Suite 187 re-applies 0256 later.
DROP TABLE IF EXISTS event_announcements CASCADE;
-- 0301: departmental returns link events; drop before rebuilding 0021 and
-- re-apply below with the other event registers.
DROP TABLE IF EXISTS event_departmental_returns CASCADE;

\i services/directus/schema/migrations/rollback/20261020_0021_events_registrations.down.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.events') IS NULL
    AND to_regclass('public.event_registrations') IS NULL, 'events',
    'empty-table rollback: both tables are gone (0021 down second)');
  PERFORM test_support.assert_true(
    NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname IN
      ('event_referrals_event_fkey', 'blessings_event_fkey',
       'attendance_counts_session_fkey', 'blessings_session_fkey',
       'events_attendance_session_fkey', 'event_budgets_event_fkey',
       'event_expenses_category_fkey')), 'events',
    'empty-table rollback: all seven FKs are gone with their referents (AFC-825: budgets + category link)');
END $$;

-- Leave the registers present, as the forward migrations leave them --
-- apply order, mirroring the operator checklist. Re-applied as
-- directus_migrator (the 21_register_seal_after_rollback.sql precedent):
-- 0044 §1 refuses unless events/branches/zones are migrator-owned, and the
-- 0021 re-apply just above would otherwise leave events owned by the harness
-- session role. Production runs every forward as the migrator, so this is the
-- faithful identity, not a widened one.
SET ROLE directus_migrator;
\i services/directus/schema/migrations/20261020_0021_events_registrations.sql

\i services/directus/schema/migrations/20261025_0044_event_expenses.sql

\i services/directus/schema/migrations/20261028_0045_event_budgets.sql
\i services/directus/schema/migrations/20261230_0301_event_departmental_returns.sql

RESET ROLE;

-- AFC-985 phase 2: restore the device registry's event link (and the
-- check-in attribution columns on the fresh 0021 register).
\i services/directus/schema/migrations/20261202_0096_event_devices.sql

-- 0189: restore the badge print queue/agents after the 0021 rebuild.
\i services/directus/schema/migrations/20261218_0189_event_badge_print_queue.sql
-- 0193: restore the badge template table after the 0021 rebuild.
\i services/directus/schema/migrations/20261218_0193_badge_template_fields.sql

-- 0169: restore the income/settlement event FKs now events is back.
ALTER TABLE event_income ADD CONSTRAINT event_income_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE RESTRICT;
ALTER TABLE event_settlements ADD CONSTRAINT event_settlements_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE RESTRICT;
-- 0170: restore the allocation event FK now events is back.
ALTER TABLE event_fund_allocations ADD CONSTRAINT event_fund_allocations_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE RESTRICT;
-- 0172: restore the feedback registration link now registrations are back.
ALTER TABLE event_feedback ADD CONSTRAINT event_feedback_registration_fkey
  FOREIGN KEY (registration) REFERENCES event_registrations(id) ON DELETE SET NULL;
-- 0174: restore the unit-report event FK now events is back.
ALTER TABLE event_unit_reports ADD CONSTRAINT event_unit_reports_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE CASCADE;

\i services/directus/schema/migrations/20261020_0023_attendance_sessions.sql

-- AFC-1400: restore the 0088 schedule detail after the bare 0023 re-apply.
\i services/directus/schema/migrations/20261202_0088_session_schedule_details.sql

-- AFC sessions epic: restore the parked 0130 junctions.
\i services/directus/schema/migrations/20261206_0130_session_speakers.sql

-- Restore the 0098 spend categories and programme types (after 0023/0088
-- rebuilt attendance_sessions; 0098 widens its session_type CHECK).
\i services/directus/schema/migrations/20261203_0098_budget_defaults_and_sub_sessions.sql

-- AFC-826: re-add the parked 0050 FK now the sessions register is back.
ALTER TABLE session_activities ADD CONSTRAINT session_activities_session_fkey
  FOREIGN KEY (session) REFERENCES attendance_sessions(id) ON DELETE CASCADE;
-- AFC-843: re-add the parked 0053 event FK now events is back.
ALTER TABLE event_speakers ADD CONSTRAINT event_speakers_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE CASCADE;
-- AFC-844: re-add the parked 0054 event FK now events is back.
ALTER TABLE event_resources ADD CONSTRAINT event_resources_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE CASCADE;
-- AFC-828 phase 2: re-add the parked 0056 event FK now events is back.
ALTER TABLE event_feedback ADD CONSTRAINT event_feedback_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE CASCADE;
-- AFC-828 phase 4: re-add the parked 0057 event FK now events is back.
ALTER TABLE event_testimonies ADD CONSTRAINT event_testimonies_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE CASCADE;
-- AFC-880: re-add the parked 0060 event FK now events is back.
ALTER TABLE event_collaborators ADD CONSTRAINT event_collaborators_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE CASCADE;
-- Batch 61: re-add the parked 0263 event FK now events is back.
ALTER TABLE event_drive_links ADD CONSTRAINT event_drive_links_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE CASCADE;
-- AFC-883: re-add the parked 0061 session FK now sessions are back.
ALTER TABLE event_resources ADD CONSTRAINT event_resources_session_fkey
  FOREIGN KEY (session_id) REFERENCES attendance_sessions(id) ON DELETE SET NULL;
-- AFC-1400: re-add the parked 0085 event FK now events is back.
ALTER TABLE event_flyer_generations ADD CONSTRAINT event_flyer_generations_event_fkey
  FOREIGN KEY (event) REFERENCES events(id) ON DELETE CASCADE;
-- AFC-1400: re-add the parked 0084 registration FK now the roster is back.
ALTER TABLE event_speakers ADD CONSTRAINT event_speakers_registration_fkey
  FOREIGN KEY (registration) REFERENCES event_registrations(id) ON DELETE SET NULL;

-- AFC-1369: restore the accommodation FKs after the registers are back.
DO $$
BEGIN
  IF to_regclass('public.event_rooms') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_rooms_event_fkey') THEN
      ALTER TABLE event_rooms ADD CONSTRAINT event_rooms_event_fkey
        FOREIGN KEY (event) REFERENCES events(id) ON DELETE CASCADE;
    END IF;
  END IF;
  IF to_regclass('public.event_room_allocations') IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_room_allocations_event_fkey') THEN
      ALTER TABLE event_room_allocations ADD CONSTRAINT event_room_allocations_event_fkey
        FOREIGN KEY (event) REFERENCES events(id) ON DELETE CASCADE;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'event_room_allocations_registration_fkey') THEN
      ALTER TABLE event_room_allocations ADD CONSTRAINT event_room_allocations_registration_fkey
        FOREIGN KEY (registration) REFERENCES event_registrations(id) ON DELETE CASCADE;
    END IF;
  END IF;
END $$;

-- The 0023 re-apply above recreates attendance_sessions/attendance_records
-- bare: 0023 predates the scope layers, so the re-created tables lack the
-- 0030 scope columns + triggers and the 0031 fill triggers. Re-apply the
-- rebased idempotent forwards in apply order (AFC-698) plus the 0034 links,
-- so later suites see the enforced tree. 0039 is retired: the rebased 0031
-- no longer fills departments, so there is nothing to drop.
\i services/directus/schema/migrations/20261020_0034_blessings_count_recipients.sql
\i services/directus/schema/migrations/20261020_0030_child_scope_denorm.sql
\i services/directus/schema/migrations/20261020_0031_fill_scope_zone.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    to_regclass('public.events') IS NOT NULL
    AND to_regclass('public.event_registrations') IS NOT NULL
    AND to_regclass('public.attendance_sessions') IS NOT NULL
    AND to_regclass('public.attendance_records') IS NOT NULL, 'events',
    're-apply: all four registers are back (idempotent forwards, apply order)');
END $$;

-- Restore 79's fixtures exactly (same fixed ids).
INSERT INTO events (id, title, start_at, end_at)
VALUES
  ('00000000-0000-4000-8000-0000000000e1',
    'Office Fixture Event', TIMESTAMPTZ '2026-10-05 09:00:00+00', TIMESTAMPTZ '2026-10-05 12:00:00+00')
ON CONFLICT (id) DO NOTHING;

INSERT INTO event_referrals (id, event, invitee_name, status)
VALUES
  ('61111111-1111-4111-8111-111111111111',
    '00000000-0000-4000-8000-0000000000e1', 'Friend of member', 'invited')
ON CONFLICT (id) DO NOTHING;

DO $$
BEGIN
  PERFORM test_support.assert_true(
    EXISTS (SELECT 1 FROM events WHERE id = '00000000-0000-4000-8000-0000000000e1')
    AND EXISTS (SELECT 1 FROM event_referrals WHERE id = '61111111-1111-4111-8111-111111111111'), 'events',
    'restore: 79 fixtures back in place (tree as found)');
END $$;

-- ---------------------------------------------------------------------------
-- 86.8  ACCEPTANCE, as queries over the registers themselves.
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  v_orphan_regs integer;
  v_dup_tickets integer;
BEGIN
  SELECT count(*) INTO v_orphan_regs FROM event_registrations r
   WHERE NOT EXISTS (SELECT 1 FROM events e WHERE e.id = r.event);
  PERFORM test_support.assert_true(v_orphan_regs = 0, 'events',
    'ACCEPTANCE: zero orphan registrations (event FK holds)');

  SELECT count(*) INTO v_dup_tickets
    FROM (SELECT ticket_code FROM event_registrations
           WHERE ticket_code IS NOT NULL
           GROUP BY ticket_code HAVING count(*) > 1) d;
  PERFORM test_support.assert_true(v_dup_tickets = 0, 'events',
    'ACCEPTANCE: zero duplicate tickets (UNIQUE holds, Flow owns assignment)');
END $$;
