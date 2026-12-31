-- 0310: merge Children's Program into Christmas Program (Dec 2026).
--
-- Children's Program is retired as a special-programme type: existing rows
-- and their linked sessions are converted to christmas_program, and the
-- attendance_sheets CHECK constraint no longer accepts childrens_program.
-- Idempotent. Rollback: rollback/20261231_0310_merge_childrens_program_into_christmas.down.sql

DO $$
BEGIN
  IF to_regclass('public.attendance_sheets') IS NULL THEN
    RETURN;
  END IF;
  UPDATE attendance_sheets
     SET special_program = 'christmas_program',
         special_note = CASE
           WHEN lower(btrim(coalesce(special_note, ''))) IN (
             'children program', 'children''s program', 'childrens program'
           ) THEN 'Christmas Program'
           ELSE special_note
         END
   WHERE special_program = 'childrens_program';

  IF to_regclass('public.attendance_sessions') IS NOT NULL THEN
    UPDATE attendance_sessions
       SET special_note = 'Christmas Program'
     WHERE lower(btrim(coalesce(special_note, ''))) IN (
       'children program', 'children''s program', 'childrens program'
     );
    UPDATE attendance_sessions
       SET session_name = replace(session_name, 'Children Program', 'Christmas Program')
     WHERE session_name ILIKE '%children program%';
  END IF;

  ALTER TABLE attendance_sheets
    DROP CONSTRAINT IF EXISTS attendance_sheets_special_program_check;
  ALTER TABLE attendance_sheets
    ADD CONSTRAINT attendance_sheets_special_program_check CHECK (
      special_program IS NULL OR special_program IN (
        'wedding', 'concert', 'youth_program', 'christmas_service',
        'christmas_program', 'watch_night', 'new_year_service', 'funeral',
        'retreat', 'rally', 'easter_retreat', 'december_retreat',
        'october_rally', 'birthday_celebration', 'other'
      )
    );
END $$;
