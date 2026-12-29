-- Reversing 0119 removes the v5 template row, but never a live one: an
-- approved row is a live sender, so refusing is the safe default (0101 down
-- follows the same rule for v4).
DELETE FROM message_templates
 WHERE key = 'ticket_confirmation_wa_v5'
   AND approval_status <> 'approved';
