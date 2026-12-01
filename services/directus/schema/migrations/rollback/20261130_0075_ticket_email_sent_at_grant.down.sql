-- rollback/20261130_0075_ticket_email_sent_at_grant.down.sql
--
-- Reversal for 20261130_0075_ticket_email_sent_at_grant.sql (AFC-1312).
--
-- What it destroys, stated plainly:
--   The single column grant this file's forward migration added:
--   directus_app's UPDATE on event_registrations.ticket_email_sent_at.
--   The flow-send marker PATCH fails again afterwards (the email still
--   sends, the route answers 502 ticket_email_mark_failed, already_sent
--   never arms, and a Flow retry re-sends the ticket email). That is the
--   consequence of the reversal stated here so nobody runs it casually.
--
-- What it does NOT destroy:
--   The column, its values (an already-stamped marker stays stamped),
--   its COMMENT, the directus_fields metadata row, every other grant on
--   the table, and the table itself. 0074 owns the column; reversing
--   0074 is 0074's business, not this file's.
--   No DROP TRIGGER / DROP FUNCTION / DROP RULE / DROP CONSTRAINT and no
--   ALTER TABLE appear anywhere in this file -- the rollback-control
--   gate has nothing to reconcile.
--
-- Where the objects are absent (forward never applied, or the table was
-- reversed first) the guards NOTICE-skip and this script is a no-op.
-- Re-runnable: revoking a privilege the role does not hold is a no-op.
-- Owner: whichever role ran the forward file (directus_migrator).

DO $$
BEGIN
  IF to_regclass('public.event_registrations') IS NULL THEN
    RAISE NOTICE
      'Skipping 20261130_0075 rollback: event_registrations not present on this database.';
    RETURN;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
     WHERE table_schema = 'public'
       AND table_name = 'event_registrations'
       AND column_name = 'ticket_email_sent_at'
  ) THEN
    RAISE NOTICE
      'Skipping 20261130_0075 rollback: event_registrations.ticket_email_sent_at not present (column grants die with the column).';
    RETURN;
  END IF;

  EXECUTE 'REVOKE UPDATE (ticket_email_sent_at) ON event_registrations FROM directus_app';

  RAISE NOTICE
    '20261130_0075 rolled back: directus_app UPDATE on ticket_email_sent_at revoked. The column, its comment, its metadata row and every stamped marker survive; the flow-send marker write fails again by design (502 ticket_email_mark_failed).';
END
$$;
