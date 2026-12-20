-- 0233: repair stale youth/adult age bands and WhatsApp ticket markers.
--
-- Age group is derived from the registrant's date of birth (the person's DOB
-- when the registration snapshot is blank): child <13, teen 13-17, youth
-- 18-35, adult 36+. The portal's earlier public form stored the self-selected
-- label verbatim, which left 36-year-olds as youth and 27-year-olds as adult.
-- Also backfill ticket_whatsapp_sent_at for automatic sends that reached the
-- provider before the hook stamped the marker. Idempotent.

WITH bands AS (
  SELECT er.id,
         COALESCE(
           CASE WHEN er.date_of_birth IS NOT NULL AND er.date_of_birth <= CURRENT_DATE
                THEN er.date_of_birth END,
           CASE WHEN p.date_of_birth IS NOT NULL AND p.date_of_birth <= CURRENT_DATE
                THEN p.date_of_birth END
         ) AS dob
    FROM event_registrations er
    LEFT JOIN people p ON p.id = er.person
),
fixed AS (
  SELECT id,
         CASE
           WHEN date_part('year', age(CURRENT_DATE, dob)) < 13 THEN 'child'
           WHEN date_part('year', age(CURRENT_DATE, dob)) < 18 THEN 'teen'
           WHEN date_part('year', age(CURRENT_DATE, dob)) <= 35 THEN 'youth'
           ELSE 'adult'
         END AS age_group
    FROM bands
   WHERE dob IS NOT NULL
     AND date_part('year', age(CURRENT_DATE, dob)) BETWEEN 0 AND 120
)
UPDATE event_registrations er
   SET age_group = fixed.age_group
  FROM fixed
 WHERE er.id = fixed.id
   AND er.age_group IS DISTINCT FROM fixed.age_group;

WITH sent AS (
  SELECT er.id, MIN(r.sent_at) AS sent_at
    FROM event_registrations er
    JOIN communications c ON c.event = er.event
    JOIN communication_recipients r ON r.communication = c.id
   WHERE r.channel = 'whatsapp'
     AND r.status IN ('sent', 'delivered', 'read')
     AND r.sent_at IS NOT NULL
     AND r.message_rendered IN (
       'ticket_confirmation_wa_v6',
       'afc_event_ticket_qr_v6',
       'ticket_confirmation_wa_v5',
       'ticket_confirmation_wa_v4'
     )
     AND right(regexp_replace(
           CASE
             WHEN er.age_group IN ('child', 'teen')
               THEN COALESCE(NULLIF(er.guardian_phone, ''), er.phone, '')
             ELSE COALESCE(er.phone, '')
           END, '[^0-9]', '', 'g'), 10)
       = right(regexp_replace(COALESCE(r.contact_value, ''), '[^0-9]', '', 'g'), 10)
   GROUP BY er.id
)
UPDATE event_registrations er
   SET ticket_whatsapp_sent_at = sent.sent_at
  FROM sent
 WHERE er.id = sent.id
   AND er.ticket_whatsapp_sent_at IS NULL;
