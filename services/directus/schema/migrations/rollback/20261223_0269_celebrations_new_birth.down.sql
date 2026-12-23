-- Rollback for 0269_celebrations_new_birth.sql (batch 75).
-- Refuse while any celebration uses the new_birth type.

DO $$
DECLARE
  v_count integer := 0;
BEGIN
  IF to_regclass('public.celebrations') IS NULL THEN
    RETURN;
  END IF;
  SELECT count(*) INTO v_count FROM celebrations WHERE type = 'new_birth';
  IF v_count > 0 THEN
    RAISE EXCEPTION
      'refusing to roll back new_birth celebration type: % celebration row(s) still use it. Archive/export them first.',
      v_count;
  END IF;
END $$;

ALTER TABLE celebrations
  DROP CONSTRAINT IF EXISTS celebrations_type_check;
ALTER TABLE celebrations
  ADD CONSTRAINT celebrations_type_check
  CHECK (type IN (
    'birthday',
    'wedding_anniversary',
    'academic_success',
    'admission',
    'graduation',
    'scholarship',
    'other'
  ));
