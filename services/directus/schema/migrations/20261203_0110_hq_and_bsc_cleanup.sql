-- 0110: Oke-Aro as Area + Zonal HQ, and remove the BSC demo pins.
--
-- Oke-Aro is both the Area headquarters and the Oke Aro zonal headquarters.
-- The earlier two-value mark could only say one; widen it to area_zone.
-- The Bible Study Centre rows seeded for the demo map are archived so they
-- stop appearing on the Churches map/list (status='active' is the feed gate).

ALTER TABLE branches DROP CONSTRAINT IF EXISTS branches_headquarters_type_check;
ALTER TABLE branches ADD CONSTRAINT branches_headquarters_type_check
  CHECK (headquarters_type IN ('none', 'zone', 'area', 'area_zone'));

UPDATE branches
   SET headquarters_type = 'area_zone'
 WHERE code = 'OKE-ARO';

UPDATE bible_study_centres
   SET status = 'inactive'
 WHERE status = 'active';
