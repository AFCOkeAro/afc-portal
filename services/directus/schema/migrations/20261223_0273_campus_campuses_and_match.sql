-- 0273: campus institution directory campuses + campus-student campus matching (batch 78).
--
-- 1. campus_campuses: reference table of institution campuses
--    (e.g. UNILAG Akoka / LUTH Idi-Araba; LASU Ojo / Epe / Ikeja).
-- 2. campus_students: optional campus, campus match status and note.
-- 3. campus_match_reports: youth-leader matching/call log for
--    free-text institution names from people.institution.

CREATE TABLE IF NOT EXISTS campus_campuses (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  institution   uuid NOT NULL REFERENCES campus_institutions(id) ON DELETE CASCADE,
  name          text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 200),
  town          text,
  state         text,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive')),
  notes         text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT campus_campuses_once UNIQUE (institution, name)
);

COMMENT ON TABLE campus_campuses IS
  'Reference list of campuses per institution (0273): UNILAG Akoka + LUTH Idi-Araba, LASU Ojo + Epe + Ikeja, etc. Read-only to directus_app like campus_institutions.';

CREATE INDEX IF NOT EXISTS campus_campuses_institution_idx
  ON campus_campuses (institution);

ALTER TABLE campus_students
  ADD COLUMN IF NOT EXISTS campus text;
ALTER TABLE campus_students
  ADD COLUMN IF NOT EXISTS campus_match_status text NOT NULL DEFAULT 'unmatched';
ALTER TABLE campus_students
  ADD COLUMN IF NOT EXISTS campus_match_note text;

ALTER TABLE campus_students DROP CONSTRAINT IF EXISTS campus_students_campus_match_status_check;
ALTER TABLE campus_students ADD CONSTRAINT campus_students_campus_match_status_check
  CHECK (campus_match_status IN ('unmatched', 'matched', 'needs_call'));

COMMENT ON COLUMN campus_students.campus IS
  'Campus name within the institution (e.g. LUTH Campus, Epe Campus), 0273.';
COMMENT ON COLUMN campus_students.campus_match_status IS
  'Institution/campus record matching state (unmatched, matched, needs_call), 0273.';
COMMENT ON COLUMN campus_students.campus_match_note IS
  'Free-text note/call report for institution/campus matching, 0273.';

CREATE TABLE IF NOT EXISTS campus_match_reports (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  raw_institution  text NOT NULL CHECK (char_length(btrim(raw_institution)) BETWEEN 1 AND 300),
  institution      uuid REFERENCES campus_institutions(id) ON DELETE SET NULL,
  campus           text,
  status           text NOT NULL DEFAULT 'needs_call'
                   CHECK (status IN ('matched', 'needs_call', 'called', 'no_answer', 'resolved')),
  note             text,
  student_count    integer NOT NULL DEFAULT 0 CHECK (student_count >= 0),
  reported_by      uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT campus_match_reports_raw_key UNIQUE (raw_institution)
);

COMMENT ON TABLE campus_match_reports IS
  'Youth leader institution/campus matching and call log for free-text people.institution values (0273).';

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'directus_app') THEN
    GRANT SELECT ON campus_campuses TO directus_app;
    GRANT SELECT ON campus_match_reports TO directus_app;
    GRANT INSERT (raw_institution, institution, campus, status, note, student_count, reported_by, updated_at)
      ON campus_match_reports TO directus_app;
    GRANT UPDATE (raw_institution, institution, campus, status, note, student_count, reported_by, updated_at)
      ON campus_match_reports TO directus_app;
    GRANT DELETE ON campus_match_reports TO directus_app;
    GRANT SELECT (campus, campus_match_status, campus_match_note),
          INSERT (campus, campus_match_status, campus_match_note),
          UPDATE (campus, campus_match_status, campus_match_note)
      ON campus_students TO directus_app;
  END IF;
END $$;

REVOKE ALL ON campus_campuses FROM PUBLIC;
REVOKE ALL ON campus_match_reports FROM PUBLIC;

INSERT INTO campus_institutions (id, name, town, state, status) VALUES
  ('c0a00001-0001-4001-8001-000000000001'::uuid, 'University of Lagos', 'Akoka', 'Lagos', 'active'),
  ('c0a00001-0001-4001-8001-000000000002'::uuid, 'Lagos State University', 'Ojo', 'Lagos', 'active'),
  ('edcb1a3b-c6de-5501-a1d8-4c28470e4420'::uuid, 'University of Ibadan', 'Ibadan', 'Oyo', 'active'),
  ('de7503a3-3199-52a8-920e-c12810ef0757'::uuid, 'Obafemi Awolowo University', 'Ile-Ife', 'Osun', 'active'),
  ('124b476b-4a7a-55e3-b809-d932700ba7fd'::uuid, 'University of Benin', 'Benin City', 'Edo', 'active'),
  ('7a24cd24-77ff-578c-9a8e-0021131f3372'::uuid, 'University of Nigeria', 'Nsukka', 'Enugu', 'active'),
  ('1d9a4e13-e78b-5285-a642-caef526e6008'::uuid, 'Ahmadu Bello University', 'Zaria', 'Kaduna', 'active'),
  ('96ea4fec-5813-58b1-86da-2f15c9639d44'::uuid, 'University of Ilorin', 'Ilorin', 'Kwara', 'active'),
  ('41f202db-767c-5c64-ac9a-039432c634e6'::uuid, 'Federal University of Agriculture, Abeokuta', 'Abeokuta', 'Ogun', 'active'),
  ('043d3e65-4725-52a2-aef4-a603ae939811'::uuid, 'Olabisi Onabanjo University', 'Ago-Iwoye', 'Ogun', 'active'),
  ('348c8c90-962e-59f2-952e-f055a781470a'::uuid, 'Ekiti State University', 'Ado-Ekiti', 'Ekiti', 'active'),
  ('4b855731-724f-51c4-b084-29c0ff493143'::uuid, 'Osun State University', 'Osogbo', 'Osun', 'active'),
  ('17755914-bbe7-5edd-ad9c-fbc0ba1f5887'::uuid, 'Tai Solarin University of Education', 'Ijagun', 'Ogun', 'active'),
  ('aee3dcdb-7fc8-5446-831e-313c34860b8a'::uuid, 'Lagos State University of Education', 'Ijanikin', 'Lagos', 'active'),
  ('6a706929-c4fe-573b-b69d-4109dbba9cb3'::uuid, 'Yaba College of Technology', 'Yaba', 'Lagos', 'active'),
  ('2862519a-e4d3-5976-9de4-54a299a7915a'::uuid, 'Federal Polytechnic, Ilaro', 'Ilaro', 'Ogun', 'active'),
  ('10b55789-def1-510b-bfca-4b06a18a9162'::uuid, 'Crawford University', 'Igbesa', 'Ogun', 'active'),
  ('cfee80ab-8530-5bb9-93cf-088b1bfdf894'::uuid, 'Covenant University', 'Ota', 'Ogun', 'active'),
  ('a6722ea0-8951-5d33-b95e-e8b8e503dbd7'::uuid, 'Federal University of Oye-Ekiti', 'Oye-Ekiti', 'Ekiti', 'active'),
  ('00d2f075-6e46-533c-877b-061fe1b481e7'::uuid, 'Federal University of Health Sciences, Ila-Orangun', 'Ila-Orangun', 'Osun', 'active'),
  ('da871c1f-c5ad-5056-8fb2-5ffaefbb2940'::uuid, 'Enugu State University of Science and Technology', 'Enugu', 'Enugu', 'active'),
  ('ee79b1f6-3dad-5f7a-8f7b-f6b9e6534529'::uuid, 'Adekunle Ajasin University', 'Akungba-Akoko', 'Ondo', 'active'),
  ('7b76e3fc-c948-5fd6-a614-12d07ef10c5f'::uuid, 'Olusegun Agagu University of Science and Technology', 'Okitipupa', 'Ondo', 'active'),
  ('3a0144e6-14cf-5c71-8901-6ae5d0681ec9'::uuid, 'Kwara State University', 'Malete', 'Kwara', 'active'),
  ('919a04cf-dccb-5f30-a243-a8a0aee750bd'::uuid, 'University of Ilesa', 'Ilesa', 'Osun', 'active')
ON CONFLICT (id) DO NOTHING;

INSERT INTO campus_campuses (id, institution, name, town, state, status) VALUES
  ('cb6dac01-82a6-529d-8744-925faf3a62a9'::uuid, 'c0a00001-0001-4001-8001-000000000001'::uuid, 'Akoka (Main Campus)', 'Akoka', 'Lagos', 'active'),
  ('8c0a9f8f-9399-5d6d-8bd2-dbe57481786b'::uuid, 'c0a00001-0001-4001-8001-000000000001'::uuid, 'LUTH Idi-Araba Campus', 'Idi-Araba', 'Lagos', 'active'),
  ('9de1913d-305c-578b-a295-4ef51734a745'::uuid, 'c0a00001-0001-4001-8001-000000000002'::uuid, 'Ojo (Main Campus)', 'Ojo', 'Lagos', 'active'),
  ('765ab100-ec07-52af-956f-0f19d5d46784'::uuid, 'c0a00001-0001-4001-8001-000000000002'::uuid, 'Epe Campus', 'Epe', 'Lagos', 'active'),
  ('c6681350-691c-5c9b-95e4-83021cfc7d02'::uuid, 'c0a00001-0001-4001-8001-000000000002'::uuid, 'Ikeja (LASUCOM) Campus', 'Ikeja', 'Lagos', 'active'),
  ('deffca50-c59d-5c1a-a73e-7e40d0ff376d'::uuid, 'edcb1a3b-c6de-5501-a1d8-4c28470e4420'::uuid, 'Ibadan (Main Campus)', 'Ibadan', 'Oyo', 'active'),
  ('ed3d2674-3c28-5a6c-90ca-7a27f322a788'::uuid, 'de7503a3-3199-52a8-920e-c12810ef0757'::uuid, 'Ile-Ife (Main Campus)', 'Ile-Ife', 'Osun', 'active'),
  ('9b3e41c4-9767-5aee-9c0a-73f67bbbbc0f'::uuid, '124b476b-4a7a-55e3-b809-d932700ba7fd'::uuid, 'Ugbowo Campus', 'Benin City', 'Edo', 'active'),
  ('346439fa-7d20-5a0d-b39e-adf5fd42f63e'::uuid, '124b476b-4a7a-55e3-b809-d932700ba7fd'::uuid, 'Ekenhuan Campus', 'Benin City', 'Edo', 'active'),
  ('f67850aa-55d6-5f3a-b8fa-104bb4694c6b'::uuid, '7a24cd24-77ff-578c-9a8e-0021131f3372'::uuid, 'Nsukka Campus', 'Nsukka', 'Enugu', 'active'),
  ('90646f94-1fe5-5569-95f9-26ad51219473'::uuid, '7a24cd24-77ff-578c-9a8e-0021131f3372'::uuid, 'Enugu Campus', 'Enugu', 'Enugu', 'active'),
  ('3abff9db-1eb6-5b4f-b3bb-79d143147553'::uuid, '1d9a4e13-e78b-5285-a642-caef526e6008'::uuid, 'Samaru (Main Campus)', 'Zaria', 'Kaduna', 'active'),
  ('6b1c0bea-1cf1-5f35-8da7-fc13ed4ea4b4'::uuid, '1d9a4e13-e78b-5285-a642-caef526e6008'::uuid, 'Kongo Campus', 'Zaria', 'Kaduna', 'active'),
  ('52541582-59fb-555b-9e3a-21a88a9d4843'::uuid, '96ea4fec-5813-58b1-86da-2f15c9639d44'::uuid, 'Ilorin (Main Campus)', 'Ilorin', 'Kwara', 'active'),
  ('535a7b66-1f3e-59fe-9519-cbed7948c6e0'::uuid, '41f202db-767c-5c64-ac9a-039432c634e6'::uuid, 'Alabata (Main Campus)', 'Abeokuta', 'Ogun', 'active'),
  ('b6c50be5-f3a0-50ae-bf64-1a04757edaa4'::uuid, '043d3e65-4725-52a2-aef4-a603ae939811'::uuid, 'Ago-Iwoye (Main Campus)', 'Ago-Iwoye', 'Ogun', 'active'),
  ('6bc56d76-cbf6-5f87-a3f6-0bb12d2cbf7e'::uuid, '043d3e65-4725-52a2-aef4-a603ae939811'::uuid, 'Ayetoro Campus', 'Ayetoro', 'Ogun', 'active'),
  ('ff9c8058-b783-593b-baba-fe3ba47ed88f'::uuid, '043d3e65-4725-52a2-aef4-a603ae939811'::uuid, 'Ijebu-Ode Campus', 'Ijebu-Ode', 'Ogun', 'active'),
  ('fd2b450e-8645-5b86-9675-291be85ec34c'::uuid, '348c8c90-962e-59f2-952e-f055a781470a'::uuid, 'Ado-Ekiti (Main Campus)', 'Ado-Ekiti', 'Ekiti', 'active'),
  ('1498833b-3ecf-524e-b888-4d6298de5f8e'::uuid, '4b855731-724f-51c4-b084-29c0ff493143'::uuid, 'Osogbo (Main Campus)', 'Osogbo', 'Osun', 'active'),
  ('eb7700ab-6892-57d3-b847-2ecbf1e9ada0'::uuid, '4b855731-724f-51c4-b084-29c0ff493143'::uuid, 'Ikire Campus', 'Ikire', 'Osun', 'active'),
  ('4027d68a-db18-53ed-a19e-9b239842d7f7'::uuid, '4b855731-724f-51c4-b084-29c0ff493143'::uuid, 'Okuku Campus', 'Okuku', 'Osun', 'active'),
  ('a42181b1-89ae-5165-90eb-d43d752a6481'::uuid, '4b855731-724f-51c4-b084-29c0ff493143'::uuid, 'Ipetu-Ijesa Campus', 'Ipetu-Ijesa', 'Osun', 'active'),
  ('3eeceb63-ce98-5c7a-8a95-b5d7b7952246'::uuid, '17755914-bbe7-5edd-ad9c-fbc0ba1f5887'::uuid, 'Ijagun (Main Campus)', 'Ijagun', 'Ogun', 'active'),
  ('43cc1e71-8b64-5b87-9eb2-ac7399cce185'::uuid, '17755914-bbe7-5edd-ad9c-fbc0ba1f5887'::uuid, 'Ososa Campus', 'Ososa', 'Ogun', 'active'),
  ('28db172a-db43-5f77-846f-27e6e9487e87'::uuid, 'aee3dcdb-7fc8-5446-831e-313c34860b8a'::uuid, 'Ijanikin (Main Campus)', 'Ijanikin', 'Lagos', 'active'),
  ('6da55ee6-218d-52cb-85e9-cc9a1540bc77'::uuid, 'aee3dcdb-7fc8-5446-831e-313c34860b8a'::uuid, 'Oto-Awori Campus', 'Oto-Awori', 'Lagos', 'active'),
  ('797c7a90-93df-5f9e-98c2-c4738b1b73eb'::uuid, '6a706929-c4fe-573b-b69d-4109dbba9cb3'::uuid, 'Yaba (Main Campus)', 'Yaba', 'Lagos', 'active'),
  ('e59338e4-5144-56c1-b728-221a4493d1c7'::uuid, '2862519a-e4d3-5976-9de4-54a299a7915a'::uuid, 'Ilaro (Main Campus)', 'Ilaro', 'Ogun', 'active'),
  ('8f8ec138-1b9f-59ff-8cab-454ba3910068'::uuid, '10b55789-def1-510b-bfca-4b06a18a9162'::uuid, 'Igbesa (Main Campus)', 'Igbesa', 'Ogun', 'active'),
  ('ebc15ba7-6e95-5459-87a7-18e10b1bf3d8'::uuid, 'cfee80ab-8530-5bb9-93cf-088b1bfdf894'::uuid, 'Ota (Main Campus)', 'Ota', 'Ogun', 'active'),
  ('c2037483-a6b1-5823-881d-956a9d2841e5'::uuid, 'a6722ea0-8951-5d33-b95e-e8b8e503dbd7'::uuid, 'Oye Campus', 'Oye-Ekiti', 'Ekiti', 'active'),
  ('c749ec2b-e07d-5c3d-ab22-61d1b7202fc1'::uuid, 'a6722ea0-8951-5d33-b95e-e8b8e503dbd7'::uuid, 'Ikole Campus', 'Ikole', 'Ekiti', 'active'),
  ('0e21cd03-5990-5aca-9be5-5b02adb44faa'::uuid, '00d2f075-6e46-533c-877b-061fe1b481e7'::uuid, 'Ila-Orangun Campus', 'Ila-Orangun', 'Osun', 'active'),
  ('843697ae-643c-5b7f-b353-611b4a6219b8'::uuid, 'da871c1f-c5ad-5056-8fb2-5ffaefbb2940'::uuid, 'Agbani (Main Campus)', 'Agbani', 'Enugu', 'active'),
  ('d6cbff72-18ff-588c-85ae-56bc25314bf4'::uuid, 'da871c1f-c5ad-5056-8fb2-5ffaefbb2940'::uuid, 'Enugu Campus', 'Enugu', 'Enugu', 'active'),
  ('76f94981-bb0f-596f-a9f4-f002d0e3d89e'::uuid, 'ee79b1f6-3dad-5f7a-8f7b-f6b9e6534529'::uuid, 'Akungba (Main Campus)', 'Akungba-Akoko', 'Ondo', 'active'),
  ('483c0a9b-49a2-5252-b5ad-7f4b1ee3470e'::uuid, '7b76e3fc-c948-5fd6-a614-12d07ef10c5f'::uuid, 'Okitipupa (Main Campus)', 'Okitipupa', 'Ondo', 'active'),
  ('a6bc9b18-c741-561d-beeb-d3e2b88fb253'::uuid, '3a0144e6-14cf-5c71-8901-6ae5d0681ec9'::uuid, 'Malete (Main Campus)', 'Malete', 'Kwara', 'active'),
  ('bbc19203-47fa-5777-9af2-48bd2b79b359'::uuid, '919a04cf-dccb-5f30-a243-a8a0aee750bd'::uuid, 'Ilesa (Main Campus)', 'Ilesa', 'Osun', 'active')
ON CONFLICT (institution, name) DO NOTHING;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('campus_campuses', 'building-2',
     'Institution campuses reference (0273).', false, false, 'all'),
    ('campus_match_reports', 'list-checks',
     'Institution/campus matching and call log (0273).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT 'campus_campuses', v.field FROM (VALUES
      ('id'), ('institution'), ('name'), ('town'), ('state'), ('status'), ('notes'), ('created_at'), ('updated_at')
    ) AS v(field)
    WHERE NOT EXISTS (SELECT 1 FROM directus_fields f WHERE f.collection = 'campus_campuses' AND f.field = v.field);
    INSERT INTO directus_fields (collection, field)
    SELECT 'campus_match_reports', v.field FROM (VALUES
      ('id'), ('raw_institution'), ('institution'), ('campus'), ('status'), ('note'), ('student_count'), ('reported_by'), ('created_at'), ('updated_at')
    ) AS v(field)
    WHERE NOT EXISTS (SELECT 1 FROM directus_fields f WHERE f.collection = 'campus_match_reports' AND f.field = v.field);
    INSERT INTO directus_fields (collection, field)
    SELECT 'campus_students', v.field FROM (VALUES
      ('campus'), ('campus_match_status'), ('campus_match_note')
    ) AS v(field)
    WHERE NOT EXISTS (SELECT 1 FROM directus_fields f WHERE f.collection = 'campus_students' AND f.field = v.field);
  END IF;
END $$;
