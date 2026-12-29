# WhatsApp ticket template v6 (7 fields + flyer/invite + channel + attend-ack)

Local row: `ticket_confirmation_wa_v6` (migration 0121, `pending_provider`).
Provider template to submit: `afc_event_ticket_qr_v6`, category **UTILITY**,
language `en_US`, header **IMAGE** (the ticket QR).

## Body (7 variables, in order)

```
Dear *{{1}}*,

Your registration for *{{2}}* is confirmed.

*Date:* {{3}}
*Location:* {{4}}, _{{5}}_
*Ticket ID:* {{6}}
*Team:* {{7}}

Present this QR code at check-in and bring along clothing that matches your team colour for team bonding.
```

| Slot    | Value      | Source                                                                                                                                                                                         |
| ------- | ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `{{1}}` | First name | registration `registrant_first_name`, else full name, else `Friend`                                                                                                                            |
| `{{2}}` | Event      | event `title`                                                                                                                                                                                  |
| `{{3}}` | Date       | event start and end in Africa/Lagos, e.g. `Sat, 12 Dec 2026 · 10:00 AM – 1:00 PM` (same day) or `Fri, 25 Dec 2026 · 9:00 AM – Mon, 28 Dec 2026 · 2:00 PM` (multi-day); start alone when no end |
| `{{4}}` | Venue      | event `location`, else `Venue to be confirmed`                                                                                                                                                 |
| `{{5}}` | Area       | event `address`, else `Address to be confirmed`                                                                                                                                                |
| `{{6}}` | Ticket ID  | registration `ticket_code` (also the QR payload)                                                                                                                                               |
| `{{7}}` | Team       | event team `name – colour` (e.g. `Jasper – Red`)                                                                                                                                               |

Header: QR image, uploaded as Cloud API media with public-link fallback
(same path as v5).

## Buttons (2 URL + 1 quick reply)

1. **Create Flyer & Invite** (URL, dynamic) →
   `https://afcokearo.org/register/confirmation/?ref={{1}}` with the ticket
   code as the suffix. That confirmation page already carries the client-side
   flyer generator AND invite-a-friend, so one button covers both asks.
   (Meta numbers button variables independently from the body: this `{{1}}`
   is the ticket-code suffix, unrelated to body `{{1}}` = first name. The
   send passes both — seven body params plus the button-0 suffix.)
2. **Rules and Guidelines** (URL, static) →
   `https://afc.afcokearo.org/rules-and-guidelines` (no variable, so no
   button component is sent for it). The page is the portal's public
   standing-rules page (`apps/web/pages/rules-and-guidelines.vue`,
   allowlisted in `auth.global.ts`, no session, no fetch). Meta does not
   allow a `whatsapp.com/channel` link in a template button, so the earlier
   Join Channel button was replaced (migration 0122).
3. **I Will Attend** (quick reply). The send carries button index `2` with a
   `payload` parameter `ATTEND:<ticket>`; tapping it hits the webhook, which
   stamps `event_registrations.attendance_ack_at/via`. A tap that only
   echoes the button text is matched by sender phone to the latest ticketed
   registration instead.

Only buttons 0 and 2 need `button` components. A static-URL button needs none.

## Team rule (unchanged from v5)

v6 is never sent with a placeholder team:

- The registration hook skips with `team_not_assigned` until the Teams tab
  assigns a team. The ticket **email** (no team variable) still sends
  immediately with the QR, so check-in is never blocked.
- Resends after assignment (staff resend, segment send, team notify) resolve
  the team from `event_registrations.team → event_teams` and send v6 with
  the real `Name – Colour`.

## Operator runbook: submitting v6

1. In WhatsApp Manager → Account tools → Message templates → **Create**:
   name `afc_event_ticket_qr_v6`, category UTILITY, language `en_US`,
   header IMAGE with the **Add sample** image, body exactly as above
   (keep the `*bold*` / `_italic_` markers — they are WhatsApp formatting),
   then the three buttons in order: URL `Create Flyer & Invite` with one
   `{{1}}` variable at the end of the flyer link, URL `Rules and
Guidelines` to `https://afc.afcokearo.org/rules-and-guidelines`
   (do NOT use a `whatsapp.com/channel` link — Meta disallows it),
   quick reply `I Will Attend`.
2. Wait for Meta approval, then stamp the row:
   `UPDATE message_templates SET provider_template_id = 'afc_event_ticket_qr_v6',
approval_status = 'approved' WHERE key = 'ticket_confirmation_wa_v6'`
   (or let the webhook flip it on Meta's approval event — but the row must
   already carry the provider name for the webhook to find it).
3. Flip the deploy env `WHATSAPP_TEMPLATE_NAME_TICKET` to
   `afc_event_ticket_qr_v6` so the registration-hook seam matches the
   approved template; the DB-driven resend path switches automatically.
4. Set the ticket locale: the v6 template was approved as plain "English"
   (generic `en`), NOT `en_US`. `WHATSAPP_TEMPLATE_LANG_TICKET=en` makes
   ticket sends (hook, resends, team notify, ticket segments) use `en`
   while digests/invites keep the shared `WHATSAPP_TEMPLATE_LANG=en_US`.
   A wrong locale answers 132001 (template not found for that
   name+language pair) even when the name is exactly right.
5. Send one staff resend and confirm `sent` (the resend UI now quotes the
   numeric provider code on failure, e.g. 132000 = template mismatch).

## Switching

The sender key is `TICKET_WHATSAPP_TEMPLATE_KEY = 'ticket_confirmation_wa_v6'`.
The v5 row stays `approved` as the fallback but no send path reads it anymore.
Until v6 is approved, sends fail closed with `template_not_approved` — the
email ticket still goes out, so check-in is never blocked by the v6 review.
