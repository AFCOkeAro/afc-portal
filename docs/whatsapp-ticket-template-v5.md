# WhatsApp ticket template v5 (team + flyer/invite + channel)

Live provider template: `afc_event_ticket_qr_v5` (Meta-approved).
Local row: `ticket_confirmation_wa_v5` (migration 0118, `approved`).

## Body (4 variables, in order)

```
Hello {{1}}, your registration for {{2}} is confirmed.

Event: {{3}}
Reference: {{4}}

Present this QR at check-in.
```

| Slot | Value | Source |
| --- | --- | --- |
| `{{1}}` | First name | registration `registrant_first_name`, else full name, else `Friend` |
| `{{2}}` | Team | event team `name – colour` (e.g. `Jasper – Red`) |
| `{{3}}` | Event | event `title` |
| `{{4}}` | Ticket | registration `ticket_code` (also the QR payload) |

Header: QR image, uploaded as Cloud API media (same media-upload path as v3).

## Buttons (2 URL buttons)

1. **Create personalized flyer** → `https://afcokearo.org/register/confirmation/?ref={{1}}`
   with the ticket code as the dynamic suffix. That confirmation page already
   carries the client-side flyer generator AND invite-a-friend, so one button
   covers both asks.
2. **Join WhatsApp Channel** → `https://whatsapp.com/channel/0029Vb9iQfSDeON5PYuNlb2i`
   (static link, no variable, so no button component is sent for it).

Only button 1 needs a `button` component (`sub_type: url`, index `0`,
suffix = ticket code). A static-URL button needs no component.

## Team rule

v5 is never sent with a placeholder team:

- The registration hook skips with `team_not_assigned` until the Teams tab
  assigns a team. The ticket **email** (no team variable) still sends
  immediately with the QR, so check-in is never blocked.
- Resends after assignment (staff resend, segment send) resolve the team
  from `event_registrations.team → event_teams` and send v5 with the real
  `Name – Colour`.
- The Teams → Email teams message already carries team, colour, QR, room,
  guidelines and packing list.

## Switching

The sender key is `TICKET_WHATSAPP_TEMPLATE_KEY = 'ticket_confirmation_wa_v5'`.
The v3 row stays in the table for history. The v4 row stays `approved` as a
fallback but no send path reads it anymore.
