# WhatsApp ticket template v4 (proposed)

The live template `afc_event_ticket_qr_v3` carries a QR image header and one
body variable (event name). The board asked for a richer ticket message:

- a short event overview
- a button to create the registrant's flyer
- an invite-a-friend button
- a WhatsApp Channel button

This is a **provider-side** change. Meta must approve the new template before
the portal can send it. The local row `ticket_confirmation_wa_v4` is created
`pending_provider` with the definition below; it is not active.

## Proposed template

**Name:** `afc_event_ticket_qr_v4`
**Category:** Utility / operational
**Header:** Image (the ticket QR, sent as media)
**Body:**

```
Hello {{1}}, you are registered for {{2}}.

{{3}}

Ticket code: {{4}}
Present this code or the QR above at check-in.
```

Variables:

1. first name
2. event name
3. event overview/summary (keep it short; two or three sentences)
4. ticket code

**Buttons:**

1. URL — `Create your flyer` —
   `https://afcokearo.org/register/confirmation/?event={{1}}`
   (dynamic suffix: event slug)
2. URL — `Invite a friend` — `https://afcokearo.org/ystc26`
3. URL — `WhatsApp Channel` — `https://whatsapp.com/channel/{{1}}`
   (dynamic suffix: channel id)

## Enabling it after approval

1. Submit the template in Meta with the body and three buttons above.
2. Copy the approved template name and id into the production Directus
   `message_templates` row `ticket_confirmation_wa_v4`:
   `approval_status = 'approved'`, `provider_template_id = '<id>'`.
3. Set `WHATSAPP_TEMPLATE_NAME_TICKET` to the approved provider name and
   deploy the sender change that reads the v4 body/button variables.
4. Send a test ticket to a staff phone before the next event.

## Approval alert and test send

Production runs `scripts/ops/afc-whatsapp-v4-watch.{py,service,timer}` as
`afc-whatsapp-v4-watch.timer`. Every 10 minutes it reads the local
`ticket_confirmation_wa_v4` row. When the row becomes `approved` with a
provider name, it:

- sends one v4 test ticket to the board operator (+234 701 512 4113) using the
  approved template and the QR image header;
- emails the result to `tobsowo@gmail.com`;
- writes `/var/lib/afc-whatsapp-v4/state.json` so the alert is sent once.

If Meta rejects the send, the email carries the provider error and the watcher
retries twice more. After correcting the template row, delete
`/var/lib/afc-whatsapp-v4/state.json` to arm it again.

The current sender is deliberately left on the approved v3 template until
step 3, so registrations keep receiving their tickets while v4 is in review.
