-- 20261130_0075_ticket_email_sent_at_grant.sql
--
-- AFC-1312: the missing Postgres column grant for the one-send marker.
--
-- DEFECT (found live on CT105 staging 2026-11-30; the same chain is live
-- on CT106). 0074 added event_registrations.ticket_email_sent_at and
-- its directus_fields metadata row, but no PG column grant. 0021
-- grants directus_app UPDATE on 25 named columns of
-- event_registrations; 0070 added idempotency_key (26 live, matching
-- the information_schema.column_privileges evidence); 0074 added
-- nothing. Directus connects as PG role directus_app (DB_USER), so the
-- marker PATCH in /api/tickets/flow-send (directusFetch PATCH
-- /items/event_registrations/{id} with {ticket_email_sent_at}) fails
-- at the PG layer (42501) even though the Directus policy allows it.
-- The email is already out at that point, so the route answers
-- 502 ticket_email_mark_failed, the already_sent guard never arms,
-- ticket_email_sent_at stays NULL, and any Flow retry re-sends the
-- ticket email (a live duplicate was confirmed on staging).
--
-- FIX. Exactly one grant, one column, one role:
--   GRANT UPDATE (ticket_email_sent_at) ON event_registrations TO
--   directus_app;
--
-- WHAT THIS FILE DELIBERATELY DOES NOT DO
--   No INSERT on the column: the marker is server-stamped through the
--   PATCH after a successful SMTP send, never a form/insert field, and
--   no public/writer allowlist carries it (the 0074 comment contract,
--   pinned by tests/db/105_ticket_email_marker_grant.sql).
--   No DELETE anywhere (retention guard: erasure runs as
--   retention_worker, never through the API).
--   No table-level UPDATE: the grant ceiling stays column-level
--   (0021 §4 posture).
--   No roles minted, no role-creation or superuser capability; only
--   GRANT below (ADR-0002, scripts/migration-privilege-gate.sh).
--
-- Guarded: on a database without the collection, or without the
-- column (0074 not applied there yet), skip loudly (0073/0074 pattern)
-- so boot never breaks -- the grant lands with the column. A missing
-- bootstrap role fails closed naming this file (0021/0070 §0
-- pattern): a deploy that skipped bootstrap gets a sentence, not a
-- partial install.
--
-- Rerunnable: re-granting a column privilege the role already holds is
-- a no-op notice. No Directus restart is required: nothing here
-- changes the schema Directus caches at boot (the column and its
-- metadata row predate this file), only the ACL entry.
--
-- Rollback: rollback/20261130_0075_ticket_email_sent_at_grant.down.sql
-- revokes exactly this grant and nothing else.
-- Owner: migration role (directus_migrator). Never run as directus_app.

DO $$
DECLARE
  v_missing text;
BEGIN
  IF to_regclass('public.event_registrations') IS NULL THEN
    RAISE NOTICE
      'Skipping 20261130_0075: event_registrations not present on this database.';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'event_registrations'
       AND column_name = 'ticket_email_sent_at'
  ) THEN
    RAISE NOTICE
      'Skipping 20261130_0075: event_registrations.ticket_email_sent_at not present (20261127_0074 not applied on this database). The grant lands with the column.';
    RETURN;
  END IF;

  -- Bootstrap roles exist. Fail closed naming this file (0021/0070 §0
  -- pattern): only GRANT below -- this file mints no roles.
  SELECT string_agg(r, ', ') INTO v_missing
     FROM unnest(ARRAY['directus_migrator', 'directus_app']) AS r
    WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r);

  IF v_missing IS NOT NULL THEN
    RAISE EXCEPTION
      'bootstrap role(s) % are missing. They are provisioned by the cluster-owner '
      'bootstrap step BEFORE the migration sequence (ADR-0002), not by a migration. '
      'See services/directus/schema/bootstrap/README.md.',
      v_missing
      USING ERRCODE = 'restrict_violation';
  END IF;

  -- 0005 §5 precedent: GRANT is a utility statement; EXECUTE carries it
  -- inside the guarded block so the skips above are honoured.
  EXECUTE 'GRANT UPDATE (ticket_email_sent_at) ON event_registrations TO directus_app';

  RAISE NOTICE
    '20261130_0075 applied: directus_app may UPDATE event_registrations.ticket_email_sent_at (the flow-send one-send marker).';
END
$$;
