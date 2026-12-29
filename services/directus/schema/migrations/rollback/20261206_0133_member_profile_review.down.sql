-- Rollback for 0131: drop the member-supplied profile review flag.

DELETE FROM directus_fields
 WHERE collection = 'people'
   AND field IN ('profile_review_pending', 'profile_review_at');

DROP INDEX IF EXISTS people_review_pending_idx;

ALTER TABLE people DROP COLUMN IF EXISTS profile_review_at;
ALTER TABLE people DROP COLUMN IF EXISTS profile_review_pending;
