-- 0123: worker profile claims (surname + DOB + manual approval).
--
-- No OTP channel is universal (no SMS, not every worker has email, not
-- every phone is on WhatsApp), so a worker proves who they are with surname
-- + date of birth and a role-holder approves manually. The headshot is part
-- of the claim (plain background advised so it can be stripped later) and
-- may be attached at claim time or added later.
--
-- Writes ride the portal service token (public claim route) or the admin
-- token after a portal requireCan gate (staff review routes), exactly like
-- the registration and team-notify paths — no Directus policy rows are
-- invented here. directus_app gets table-level SELECT/INSERT/UPDATE so the
-- service identity can operate the register.
--
-- Claims are append-only in spirit (no DELETE grant): a wrong approval is
-- corrected by rejecting/re-approving, never by deleting history.

CREATE TABLE IF NOT EXISTS worker_claims (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person uuid REFERENCES people(id) ON DELETE SET NULL,
  surname text NOT NULL,
  date_of_birth date NOT NULL,
  phone text,
  email text,
  branch uuid REFERENCES branches(id) ON DELETE SET NULL,
  headshot_file uuid,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected')),
  review_note text,
  reviewed_by uuid,
  reviewed_at timestamptz,
  idempotency_key text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS worker_claims_status_idx
  ON worker_claims (status) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS worker_claims_person_idx
  ON worker_claims (person) WHERE person IS NOT NULL;
CREATE INDEX IF NOT EXISTS worker_claims_branch_idx
  ON worker_claims (branch) WHERE branch IS NOT NULL;

COMMENT ON TABLE worker_claims IS
  'Worker profile claims: surname + DOB proof, manual role-holder approval, optional headshot (plain background advised).';

GRANT SELECT, INSERT, UPDATE ON worker_claims TO directus_app;

DO $$
BEGIN
  IF to_regclass('public.directus_fields') IS NULL THEN
    RAISE NOTICE 'Skipping 0123 Directus metadata: directus_fields not present.';
    RETURN;
  END IF;

  INSERT INTO directus_collections
    (collection, icon, note, hidden, singleton, accountability)
  VALUES
    ('worker_claims', 'badge',
     'Worker profile claim: surname + DOB, manual approval, headshot.',
     true, false, 'all')
  ON CONFLICT (collection) DO NOTHING;

  IF NOT EXISTS (
    SELECT 1 FROM directus_fields
     WHERE collection = 'worker_claims' AND field = 'headshot_file'
  ) THEN
    INSERT INTO directus_fields
      (collection, field, interface, options, readonly, hidden, sort, width, note)
    VALUES
      ('worker_claims', 'person', 'select-dropdown-m2o', '{}'::jsonb, false, false, 10, 'half',
       'Matched/linked person (set on unique match, confirmed on approval).'),
      ('worker_claims', 'headshot_file', 'file-image', '{}'::jsonb, false, false, 11, 'half',
       'Headshot (plain background advised; may be added after approval).'),
      ('worker_claims', 'status', 'select-dropdown', '{"choices":[{"text":"Pending","value":"pending"},{"text":"Approved","value":"approved"},{"text":"Rejected","value":"rejected"}]}'::jsonb, false, false, 12, 'half',
       'Review state.'),
      ('worker_claims', 'review_note', 'input-multiline', '{}'::jsonb, false, false, 13, 'full',
       'Reviewer note / rejection reason.'),
      ('worker_claims', 'reviewed_by', 'select-dropdown-m2o', '{}'::jsonb, true, true, 14, 'half',
       'Reviewing Directus user.'),
      ('worker_claims', 'reviewed_at', 'datetime', '{}'::jsonb, true, true, 15, 'half',
       'When the review landed.'),
      ('worker_claims', 'idempotency_key', 'input', '{}'::jsonb, true, true, 16, 'half',
       'Client idempotency key; retried submits return the same row.');
  END IF;
END $$;
