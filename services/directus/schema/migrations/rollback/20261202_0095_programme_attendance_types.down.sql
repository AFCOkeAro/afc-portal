DELETE FROM service_type_definitions
 WHERE key IN ('breakout','panel','talk','q_and_a','workshop','worship','other')
   AND (SELECT count(*) FROM attendance_sessions s WHERE s.session_type = service_type_definitions.key) = 0;
