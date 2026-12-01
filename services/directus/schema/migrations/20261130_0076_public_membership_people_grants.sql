-- 0076: ensure the public membership people columns and grant them.
--
-- The public two-step form creates a people row and, for minors, a guardian
-- row through the server-side membership route. Two things were missing:
--
--   1. The columns. A database built from this migration history has
--      first_name/last_name/branch (0038), date_of_birth/status (0004),
--      household/household_role (0020/0026), and the youth/education fields
--      (0012), but NOT the contact/membership/consent fields the membership
--      route writes. Those existed only on the live staging/production
--      databases, which were synced through Directus rather than this
--      history. A fresh rebuild would 42703 before it ever reached the grant.
--      This file adds them with the live types/defaults; IF NOT EXISTS keeps
--      the live columns untouched.
--
--   2. The grant. On the least-privilege identity the writes run as
--      directus_app, which only held INSERT/UPDATE on the identity and
--      household columns. The route therefore failed with "permission denied
--      for table people" even though the Directus policy allowed the request.
--
-- The grant is column-scoped, not table-wide. It covers exactly the fields the
-- membership route writes: contact, demographic, membership and consent data.
-- No id/audit/safeguarding columns and no DELETE are granted.
--
-- Idempotent; conditional on the directus_app role so a database without the
-- bootstrap roles (the old quick production stack) still applies.
--
-- Rollback: rollback/20261130_0076_public_membership_people_grants.down.sql
-- revokes only the added grants. It deliberately does NOT drop the columns:
-- they may already hold live member data, and a rollback must not destroy it.

-- ---------------------------------------------------------------------------
-- 1. Columns the membership route writes, with the live production types.
-- ---------------------------------------------------------------------------
ALTER TABLE people ADD COLUMN IF NOT EXISTS email varchar(255);
ALTER TABLE people ADD COLUMN IF NOT EXISTS phone varchar(255);
ALTER TABLE people ADD COLUMN IF NOT EXISTS gender varchar(255) DEFAULT 'unspecified';
ALTER TABLE people ADD COLUMN IF NOT EXISTS membership_status varchar(255) DEFAULT 'member';
ALTER TABLE people ADD COLUMN IF NOT EXISTS member_since date;
ALTER TABLE people ADD COLUMN IF NOT EXISTS is_minor boolean DEFAULT false;
ALTER TABLE people ADD COLUMN IF NOT EXISTS guardian varchar(255);
ALTER TABLE people ADD COLUMN IF NOT EXISTS consent_data boolean DEFAULT false;
ALTER TABLE people ADD COLUMN IF NOT EXISTS consent_media boolean DEFAULT false;
ALTER TABLE people ADD COLUMN IF NOT EXISTS consent_signed_at timestamptz;
ALTER TABLE people ADD COLUMN IF NOT EXISTS notes text;

COMMENT ON COLUMN people.email IS
  'Member contact email (AFC-1296). Added to the migration history by 0076; the live databases already carried it.';
COMMENT ON COLUMN people.phone IS
  'Member phone/WhatsApp number (AFC-1296).';
COMMENT ON COLUMN people.consent_data IS
  'Data-processing consent captured by the public membership form (AFC-1296).';
COMMENT ON COLUMN people.consent_media IS
  'Media consent captured by the public membership form (AFC-1296).';

-- ---------------------------------------------------------------------------
-- 2. The column grants. Only INSERT/UPDATE; SELECT is already table-wide.
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT INSERT (
      email, phone, date_of_birth, gender, marital_status, education_level,
      employment_status, occupation, membership_status, member_since,
      person_type, is_minor, is_youth, is_entrepreneur, guardian,
      consent_data, consent_media, consent_signed_at, status, notes
    ) ON people TO directus_app;

    GRANT UPDATE (
      email, phone, date_of_birth, gender, marital_status, education_level,
      employment_status, occupation, membership_status, member_since,
      person_type, is_minor, is_youth, is_entrepreneur, guardian,
      consent_data, consent_media, consent_signed_at, status, notes
    ) ON people TO directus_app;
  END IF;
END $$;
