-- 0122: v6 ticket button 2 — Rules & Guidelines page instead of the channel link.
--
-- Meta does not allow the whatsapp.com channel link inside a template
-- button, so the v6 "Join Channel" button is replaced with a "Rules and
-- Guidelines" URL button pointing at the portal's public standing-rules
-- page (apps/web/pages/rules-and-guidelines.vue, public route). The button
-- stays static (no variable), so no send path changes: button 0 keeps its
-- ticket-code suffix component and button 2 keeps its ATTEND payload.
--
-- Guarded to unapproved rows: if Meta had already approved v6 with the old
-- buttons, this refuses to silently desync the row from the approved
-- template (re-submit first, then stamp). The v6 row has never been
-- submitted, so the normal path is a plain update.

DO $$
DECLARE
  v_status text;
BEGIN
  SELECT approval_status INTO v_status FROM message_templates
   WHERE key = 'ticket_confirmation_wa_v6'
     AND channel = 'whatsapp';
  IF NOT FOUND THEN
    RAISE NOTICE 'Skipping 20261205_0122: v6 row not present.';
    RETURN;
  END IF;
  IF v_status = 'approved' THEN
    RAISE NOTICE 'Skipping 20261205_0122: v6 is already approved — re-submit the new buttons to Meta first.';
    RETURN;
  END IF;
  UPDATE message_templates
     SET buttons = '[
       {"type":"URL","text":"Create Flyer & Invite","url":"https://afcokearo.org/register/confirmation/?ref={{1}}"},
       {"type":"URL","text":"Rules and Guidelines","url":"https://afc.afcokearo.org/rules-and-guidelines"},
       {"type":"QUICK_REPLY","text":"I Will Attend"}
     ]'::jsonb,
         updated_at = now()
   WHERE key = 'ticket_confirmation_wa_v6'
     AND channel = 'whatsapp';
END $$;
