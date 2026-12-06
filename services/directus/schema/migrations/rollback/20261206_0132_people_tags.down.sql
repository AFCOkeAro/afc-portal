-- Rollback for 0132: drop the people tags column.
--
-- Tags are triage metadata, not primary records: unlike member rows, losing
-- them on rollback destroys no consent evidence or identity. The index goes
-- with the column.

DELETE FROM directus_fields
 WHERE collection = 'people' AND field = 'tags';

DROP INDEX IF EXISTS people_tags_idx;

ALTER TABLE people DROP COLUMN IF EXISTS tags;
