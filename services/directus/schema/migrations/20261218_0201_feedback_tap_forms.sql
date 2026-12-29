-- 0201: tap-friendly editable feedback forms (Dec 2026). Idempotent.
-- Event feedback messages become optional (stars / tap choices can carry the
-- response); MINDShift months get editable feedback questions and responses
-- gain answers keyed by those questions.

ALTER TABLE event_feedback ALTER COLUMN message DROP NOT NULL;
ALTER TABLE event_feedback DROP CONSTRAINT IF EXISTS event_feedback_message_check;
ALTER TABLE event_feedback
  ADD CONSTRAINT event_feedback_message_check
  CHECK (message IS NULL OR char_length(message) BETWEEN 1 AND 2000);

ALTER TABLE youth_mindshift_months
  ADD COLUMN IF NOT EXISTS feedback_questions jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE youth_mindshift_feedback
  ADD COLUMN IF NOT EXISTS answers jsonb;

GRANT SELECT (feedback_questions), INSERT (feedback_questions), UPDATE (feedback_questions)
  ON youth_mindshift_months TO directus_app;
GRANT SELECT (answers), INSERT (answers), UPDATE (answers)
  ON youth_mindshift_feedback TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_fields (collection, field)
  SELECT v.collection, v.field
  FROM (VALUES
    ('youth_mindshift_months', 'feedback_questions'),
    ('youth_mindshift_feedback', 'answers')
  ) AS v(collection, field)
  WHERE NOT EXISTS (
    SELECT 1 FROM directus_fields f
    WHERE f.collection = v.collection AND f.field = v.field
  );
END $$;
