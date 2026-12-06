-- Rollback for 0134: drop the tag vocabulary.
--
-- Assignments on people.tags are untouched (free text survives without the
-- registry); re-running 0134 recreates the table and re-backfills from them.

DROP TABLE IF EXISTS tags;
