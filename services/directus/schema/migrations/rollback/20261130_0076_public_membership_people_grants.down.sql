-- Rollback 0076: revoke the column grants added for the public membership
-- writer. Revoking here is safe only when the membership route is disabled or
-- no longer writes these columns as directus_app.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    REVOKE INSERT (
      email, phone, date_of_birth, gender, marital_status, education_level,
      employment_status, occupation, membership_status, member_since,
      person_type, is_minor, is_youth, is_entrepreneur, guardian,
      consent_data, consent_media, consent_signed_at, status, notes
    ) ON people FROM directus_app;

    REVOKE UPDATE (
      email, phone, date_of_birth, gender, marital_status, education_level,
      employment_status, occupation, membership_status, member_since,
      person_type, is_minor, is_youth, is_entrepreneur, guardian,
      consent_data, consent_media, consent_signed_at, status, notes
    ) ON people FROM directus_app;
  END IF;
END $$;
