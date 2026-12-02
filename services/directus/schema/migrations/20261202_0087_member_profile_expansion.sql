-- 0087: member profile expansion (board direction 2026-12-02).
--
-- The public membership form now collects the full person profile the board
-- asked the portal to show: alternate contact, structured address, profession
-- and experience, education stage/sub-stage, and how the person belongs
-- (own member / member of another area / visitor).
--
-- Additive only: every column is nullable or has a stated default, so existing
-- people rows keep parsing. `profession` reuses the existing `occupation`
-- column; the UI label changes, the data does not fork.
--
-- The PII columns are not granted to the public registration writer. The
-- membership route writes them with the server token; staff reads/writes use
-- the people policy. Directus metadata is guarded because the scratch DB used
-- by the migration suite has no directus_fields table.

ALTER TABLE people
  ADD COLUMN IF NOT EXISTS other_names varchar(255),
  ADD COLUMN IF NOT EXISTS alternate_phone varchar(40),
  ADD COLUMN IF NOT EXISTS address_house_number varchar(120),
  ADD COLUMN IF NOT EXISTS address_street varchar(200),
  ADD COLUMN IF NOT EXISTS address_bus_stop varchar(200),
  ADD COLUMN IF NOT EXISTS address_landmark varchar(200),
  ADD COLUMN IF NOT EXISTS address_lga varchar(120),
  ADD COLUMN IF NOT EXISTS address_city varchar(120),
  ADD COLUMN IF NOT EXISTS address_state varchar(120),
  ADD COLUMN IF NOT EXISTS address_country varchar(80) DEFAULT 'Nigeria',
  ADD COLUMN IF NOT EXISTS address_latitude numeric(9,6),
  ADD COLUMN IF NOT EXISTS address_longitude numeric(9,6),
  ADD COLUMN IF NOT EXISTS years_experience integer,
  ADD COLUMN IF NOT EXISTS secondary_department text,
  ADD COLUMN IF NOT EXISTS post_secondary_status text,
  ADD COLUMN IF NOT EXISTS undergraduate_level text,
  ADD COLUMN IF NOT EXISTS admission_year integer,
  ADD COLUMN IF NOT EXISTS course_of_study varchar(200),
  ADD COLUMN IF NOT EXISTS graduation_year integer,
  ADD COLUMN IF NOT EXISTS post_tertiary_status text,
  ADD COLUMN IF NOT EXISTS member_origin text NOT NULL DEFAULT 'member',
  ADD COLUMN IF NOT EXISTS other_area varchar(160),
  ADD COLUMN IF NOT EXISTS other_branch varchar(160);

-- The legacy education CHECK predates the new ladder. Drop it before the
-- value conversion, then re-add the wider set once the rows are mapped.
ALTER TABLE people DROP CONSTRAINT IF EXISTS people_education_level_valid;
UPDATE people SET education_level = 'post_tertiary'
 WHERE education_level = 'postgraduate';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_years_experience_range'
  ) THEN
    ALTER TABLE people ADD CONSTRAINT people_years_experience_range
      CHECK (years_experience IS NULL OR (years_experience >= 0 AND years_experience <= 80));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_secondary_department_valid'
  ) THEN
    ALTER TABLE people ADD CONSTRAINT people_secondary_department_valid
      CHECK (secondary_department IS NULL OR secondary_department IN ('art','commercial','science'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_post_secondary_status_valid'
  ) THEN
    ALTER TABLE people ADD CONSTRAINT people_post_secondary_status_valid
      CHECK (post_secondary_status IS NULL OR post_secondary_status IN ('awaiting_result','processing_admission'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_undergraduate_level_valid'
  ) THEN
    ALTER TABLE people ADD CONSTRAINT people_undergraduate_level_valid
      CHECK (undergraduate_level IS NULL OR undergraduate_level IN ('100','200','300','400','500','600'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_admission_year_range'
  ) THEN
    ALTER TABLE people ADD CONSTRAINT people_admission_year_range
      CHECK (admission_year IS NULL OR (admission_year >= 1950 AND admission_year <= 2100));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_graduation_year_range'
  ) THEN
    ALTER TABLE people ADD CONSTRAINT people_graduation_year_range
      CHECK (graduation_year IS NULL OR (graduation_year >= 1950 AND graduation_year <= 2100));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_post_tertiary_status_valid'
  ) THEN
    ALTER TABLE people ADD CONSTRAINT people_post_tertiary_status_valid
      CHECK (post_tertiary_status IS NULL OR post_tertiary_status IN ('graduated','nysc_awaiting','nysc_serving','postgraduate'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'people_member_origin_valid'
  ) THEN
    ALTER TABLE people ADD CONSTRAINT people_member_origin_valid
      CHECK (member_origin IN ('member','other_area','visitor'));
  END IF;
END $$;

ALTER TABLE people DROP CONSTRAINT IF EXISTS people_education_level_valid;
ALTER TABLE people ADD CONSTRAINT people_education_level_valid
  CHECK (education_level IS NULL OR education_level IN
    ('none', 'primary', 'secondary', 'post_secondary', 'undergraduate', 'post_tertiary'));

COMMENT ON COLUMN people.alternate_phone IS
  'AFC-1355: optional second phone/WhatsApp number from the membership form.';
COMMENT ON COLUMN people.member_origin IS
  'AFC-1355: own member, member of another area, or visitor. Drives the form branch path and the visitor tag.';
COMMENT ON COLUMN people.years_experience IS
  'AFC-1355: whole years in the stated profession/industry.';

CREATE INDEX IF NOT EXISTS people_member_origin_idx ON people (member_origin);

GRANT INSERT (other_names, alternate_phone, address_house_number, address_street,
  address_bus_stop, address_landmark, address_lga, address_city, address_state,
  address_country, address_latitude, address_longitude, years_experience,
  secondary_department, post_secondary_status, undergraduate_level,
  admission_year, course_of_study, graduation_year, post_tertiary_status,
  member_origin, other_area, other_branch, institution, professional_status)
  ON people TO directus_app;

GRANT UPDATE (other_names, alternate_phone, address_house_number, address_street,
  address_bus_stop, address_landmark, address_lga, address_city, address_state,
  address_country, address_latitude, address_longitude, years_experience,
  secondary_department, post_secondary_status, undergraduate_level,
  admission_year, course_of_study, graduation_year, post_tertiary_status,
  member_origin, other_area, other_branch, institution, professional_status)
  ON people TO directus_app;

DO $$
DECLARE
  row record;
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0087 Directus field metadata: directus_fields not present.';
    RETURN;
  END IF;
  FOR row IN
    SELECT * FROM (VALUES
      ('alternate_phone', 'Alternate phone', 46),
      ('address_house_number', 'House number', 47),
      ('address_street', 'Street', 48),
      ('address_bus_stop', 'Nearest bus stop', 49),
      ('address_landmark', 'Landmark', 50),
      ('address_lga', 'LGA', 51),
      ('address_city', 'City', 52),
      ('address_state', 'State', 53),
      ('address_country', 'Country', 54),
      ('years_experience', 'Years of experience', 55),
      ('secondary_department', 'Secondary department', 56),
      ('post_secondary_status', 'Post-secondary status', 57),
      ('undergraduate_level', 'Undergraduate level', 58),
      ('admission_year', 'Admission year', 59),
      ('course_of_study', 'Course of study', 60),
      ('graduation_year', 'Graduation year', 61),
      ('post_tertiary_status', 'Post-tertiary status', 62),
      ('member_origin', 'Membership origin', 63),
      ('other_area', 'Other area', 64),
      ('other_branch', 'Other branch', 65)
    ) AS t(field, label, sort)
  LOOP
    IF NOT EXISTS (
      SELECT 1 FROM directus_fields
       WHERE collection='people' AND field=row.field
    ) THEN
      INSERT INTO directus_fields (collection, field, interface, options, readonly, hidden, sort, width, note)
      VALUES ('people', row.field, 'input', jsonb_build_object('placeholder', row.label),
              false, false, row.sort, 'half', 'AFC-1355 member profile field.');
    END IF;
  END LOOP;
END $$;

-- Member welcome email (AFC-1355). The membership step now sends the login
-- route and the member dashboard so a person whose event step failed can
-- finish without re-entering the membership form.
INSERT INTO message_templates
  (key, channel, category, subject, approval_status, body, variables, mjml, active)
VALUES
(
  'member_welcome_email',
  'email',
  'operational',
  'Your Apostolic Faith Church member account',
  'approved',
  'Hello {{first_name}},

Your Apostolic Faith Church member account is ready.

Sign in: {{login_url}}
Your member page: {{member_url}}

If your PATHWAY event registration did not complete, sign in and use the event card on your member page. Your membership details are already saved.

AFC Oke Aro',
  '["first_name","login_url","member_url"]'::jsonb,
  $mjml$<mjml>
  <mj-head>
    <mj-title>Your AFC member account</mj-title>
    <mj-preview>Sign in to your member page</mj-preview>
  </mj-head>
  <mj-body background-color="#F3F6FC" width="600px">
    <mj-section background-color="#1A63B4" padding="28px" border-radius="16px 16px 0 0">
      <mj-column>
        <mj-text color="#ffffff" font-size="12px" letter-spacing="2px" text-transform="uppercase">Apostolic Faith Church, Oke Aro</mj-text>
        <mj-text color="#ffffff" font-size="26px" font-weight="700" line-height="1.2">Your member account is ready</mj-text>
        <mj-text color="#ffffff" font-size="14px">Sign in, view your ticket, or finish an event registration.</mj-text>
      </mj-column>
    </mj-section>
    <mj-section background-color="#ffffff" padding="28px" border="1px solid #E8F0FA" border-top="0">
      <mj-column>
        <mj-text font-size="16px">Hi {{first_name}},</mj-text>
        <mj-text font-size="16px" line-height="1.6">Your membership record is saved. Use the button below to open the member portal. If your PATHWAY event registration did not complete, the member page shows an event card so you can finish it without re-entering your details.</mj-text>
        <mj-button href="{{login_url}}" background-color="#1A63B4" border-radius="10px" font-size="16px" font-weight="600" padding="14px 28px">Sign in to the member portal</mj-button>
        <mj-text font-size="13px" line-height="1.6" color="#525968">If the button does not work, open <a href="{{login_url}}">{{login_url}}</a>.</mj-text>
        <mj-section background-color="#F3F6FC" border-left="5px solid #F5BE00" border-radius="10px" padding="18px 20px">
          <mj-column>
            <mj-text font-size="11px" letter-spacing="1.5px" text-transform="uppercase" color="#525968">Member page</mj-text>
            <mj-text font-size="14px" line-height="1.6"><a href="{{member_url}}">{{member_url}}</a></mj-text>
          </mj-column>
        </mj-section>
        <mj-text font-size="14px" color="#525968">Need help? Reply to this email or contact events@afcokearo.org.</mj-text>
      </mj-column>
    </mj-section>
    <mj-section background-color="#29186B" padding="18px 28px" border-radius="0 0 16px 16px">
      <mj-column><mj-text color="#ffffff" font-size="12px">YDD Lagos North · events@afcokearo.org</mj-text></mj-column>
    </mj-section>
  </mj-body>
</mjml>$mjml$,
  true
)
ON CONFLICT (key) DO NOTHING;
