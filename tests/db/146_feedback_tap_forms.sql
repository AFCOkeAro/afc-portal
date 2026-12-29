\i services/directus/schema/migrations/20261218_0201_feedback_tap_forms.sql

DO $$
BEGIN
  PERFORM test_support.assert_true(
    has_column_privilege('directus_app','public.youth_mindshift_months','feedback_questions','INSERT')
    AND has_column_privilege('directus_app','public.youth_mindshift_months','feedback_questions','UPDATE')
    AND has_column_privilege('directus_app','public.youth_mindshift_feedback','answers','INSERT')
    AND has_column_privilege('directus_app','public.youth_mindshift_feedback','answers','UPDATE'),
    'feedback_forms', 'MINDShift question/answer column grants exist');
  PERFORM test_support.assert_true(
    (SELECT is_nullable FROM information_schema.columns
      WHERE table_schema='public' AND table_name='event_feedback' AND column_name='message') = 'YES',
    'feedback_forms', 'event feedback message is optional');
  PERFORM test_support.assert_true(
    EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'public.event_feedback'::regclass
        AND conname = 'event_feedback_message_check'
    ),
    'feedback_forms', 'event feedback message length guard remains');
  PERFORM test_support.assert_true(
    (SELECT data_type = 'jsonb' AND is_nullable = 'NO' AND column_default IS NOT NULL
      FROM information_schema.columns
      WHERE table_schema='public' AND table_name='youth_mindshift_months'
        AND column_name='feedback_questions'),
    'feedback_forms', 'MINDShift feedback questions jsonb default exists');
END $$;
