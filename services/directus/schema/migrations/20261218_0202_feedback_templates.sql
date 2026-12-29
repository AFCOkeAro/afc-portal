-- 0202: reusable editable feedback templates (Dec 2026).
-- Admins can load, edit and save new question sets; default event and
-- retreat templates are seeded once so the previous built-in presets stay
-- available and become editable.

CREATE TABLE IF NOT EXISTS feedback_templates (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name        text NOT NULL CHECK (btrim(name) <> ''),
  description text,
  questions   jsonb NOT NULL DEFAULT '[]'::jsonb
                CHECK (jsonb_typeof(questions) = 'array'),
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT feedback_templates_name_uidx UNIQUE (name)
);
CREATE INDEX IF NOT EXISTS feedback_templates_updated_idx
  ON feedback_templates (updated_at DESC);

COMMENT ON TABLE feedback_templates IS
  'Reusable editable feedback question templates (0202) for event and MINDShift forms.';

INSERT INTO feedback_templates (name, description, questions)
VALUES
  ('Event feedback',
   'General event feedback: blessings received, highlight and improvement.',
   $json$[
     {"key":"event_blessings","label":"Blessings received (tap any you received)","type":"checkbox","options":["Salvation","Sanctification","Holy Ghost baptism","Healing","Re-anointing","Other"],"required":false},
     {"key":"event_highlight","label":"Which part stood out most?","type":"checkbox","options":["Worship","Teaching","Fellowship","Outreach","Other"],"required":false},
     {"key":"event_improve","label":"What could have been better?","type":"textarea","required":false}
   ]$json$::jsonb),
  ('Retreat feedback',
   'Detailed retreat review: punctuality, registration, accommodation, teaching, meals, review, altar call and remarks.',
   $json$[
     {"key":"retreat_punctuality","label":"Punctuality of invitees","type":"radio","options":["Timely","Slightly late","Very late"],"required":true},
     {"key":"retreat_registration","label":"Effectiveness of the registration process","type":"radio","options":["Very effective and orderly","A little disorganized","Very rowdy"],"required":true},
     {"key":"retreat_accommodation","label":"Accommodation / crowd management","type":"radio","options":["Very smooth","Some difficulties","Unmanageable"],"required":true},
     {"key":"retreat_class_distribution","label":"Class distribution","type":"radio","options":["Quick and effective","Somehow slow","Chaotic"],"required":true},
     {"key":"retreat_teaching","label":"Effectiveness of teaching","type":"radio","options":["Generally good","Average","Generally poor"],"required":true},
     {"key":"retreat_class_response","label":"Class response","type":"radio","options":["Lively","Average","Dull"],"required":true},
     {"key":"retreat_meals","label":"Meal time management / arrangement","type":"radio","options":["Very smooth","Some little hitches","Rowdy"],"required":true},
     {"key":"retreat_review_quality","label":"Quality of review","type":"radio","options":["Very good","Average","Poor"],"required":true},
     {"key":"retreat_altar_call","label":"Altar call response","type":"radio","options":["Very intense","Average","Rather cold"],"required":true},
     {"key":"retreat_challenges","label":"Challenges / suggested solutions","type":"textarea","required":false},
     {"key":"retreat_general_remark","label":"General remark / recommendations","type":"textarea","required":false}
   ]$json$::jsonb)
ON CONFLICT (name) DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON feedback_templates TO directus_app;
REVOKE ALL ON feedback_templates FROM PUBLIC;

DO $$
BEGIN
  IF to_regclass('public.directus_collections') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO directus_collections (collection, icon, note, hidden, singleton, accountability)
  VALUES ('feedback_templates', 'layout-template',
          'Reusable editable feedback question templates (0202).', false, false, 'all')
  ON CONFLICT (collection) DO NOTHING;
  IF to_regclass('public.directus_fields') IS NOT NULL THEN
    INSERT INTO directus_fields (collection, field)
    SELECT v.collection, v.field
    FROM (VALUES
      ('feedback_templates','id'), ('feedback_templates','name'),
      ('feedback_templates','description'), ('feedback_templates','questions'),
      ('feedback_templates','created_by'), ('feedback_templates','created_at'),
      ('feedback_templates','updated_at')
    ) AS v(collection, field)
    WHERE NOT EXISTS (
      SELECT 1 FROM directus_fields f
      WHERE f.collection = v.collection AND f.field = v.field
    );
  END IF;
END $$;
