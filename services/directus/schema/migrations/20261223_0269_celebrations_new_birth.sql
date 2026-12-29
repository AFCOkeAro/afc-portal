-- 0269: add new_birth to celebration types (batch 75 welfare celebrations).
-- Group announcements already carried a new_birth template; the celebrations
-- register now accepts it too.

ALTER TABLE celebrations
  DROP CONSTRAINT IF EXISTS celebrations_type_check;
ALTER TABLE celebrations
  ADD CONSTRAINT celebrations_type_check
  CHECK (type IN (
    'birthday',
    'wedding_anniversary',
    'new_birth',
    'academic_success',
    'admission',
    'graduation',
    'scholarship',
    'other'
  ));
