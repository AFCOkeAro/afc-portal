-- Rollback for 0110: Oke-Aro back to Area-only. The BSC archive and the
-- widened check are left in place; restoring demo pins or narrowing the
-- check could strand a live row, so this reversal is intentionally
-- non-destructive.
UPDATE branches
   SET headquarters_type = 'area'
 WHERE code = 'OKE-ARO'
   AND headquarters_type = 'area_zone';
