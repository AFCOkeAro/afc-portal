-- 0172: configurable feedback questions + optional ticket linking.
--
-- Board Dec 2026: feedback was a fixed name/message/rating/contact form.
-- Events can now define their own questions (text, textarea, radio,
-- checkbox, stars) stored on events.feedback_questions (jsonb array of
-- {key,label,type,options?,required?}); answers land on
-- event_feedback.answers (jsonb). Participants may optionally supply
-- their ticket code, which the public route resolves to their
-- registration row (event_feedback.registration) so feedback can be
-- linked to a known attendee while staying optional. Idempotent.

ALTER TABLE events
  ADD COLUMN IF NOT EXISTS feedback_questions jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE event_feedback
  ADD COLUMN IF NOT EXISTS answers jsonb,
  ADD COLUMN IF NOT EXISTS ticket_code text,
  ADD COLUMN IF NOT EXISTS registration uuid
    REFERENCES event_registrations(id) ON DELETE SET NULL;

GRANT SELECT (feedback_questions), INSERT (feedback_questions), UPDATE (feedback_questions)
  ON events TO directus_app;
GRANT SELECT (answers, ticket_code, registration),
       INSERT (answers, ticket_code, registration),
       UPDATE (answers, ticket_code, registration)
  ON event_feedback TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  VALUES
    ('events', 'feedback_questions'),
    ('event_feedback', 'answers'),
    ('event_feedback', 'ticket_code'),
    ('event_feedback', 'registration')
  ON CONFLICT DO NOTHING;
END $$;
