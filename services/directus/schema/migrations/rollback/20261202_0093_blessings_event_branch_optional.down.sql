DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM blessings WHERE branch IS NULL) THEN
    RAISE EXCEPTION
      'refusing to restore NOT NULL on blessings.branch: branchless event blessing rows exist. Assign a branch or remove those rows first.';
  END IF;
END $$;

ALTER TABLE blessings ALTER COLUMN branch SET NOT NULL;
-- blessings_branch_or_event_check remains installed; NOT NULL implies it.
