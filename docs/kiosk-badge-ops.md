# Kiosk + badge print operations note (AFC-985 Phase 1)

How the Sunday team runs self check-in with printed badges, and what to buy.
All names in examples are synthetic fixtures, never real registrants.

## Recommended kit

- **Printer:** Zebra ZD220d class or Xprinter XP-420B/470B class, USB/LAN,
  203dpi. Premium alternative: Brother QL-1100/QL-820NWB.
- **Do NOT buy an 80mm receipt printer.** The badge QR needs a 25mm minimum
  print size plus quiet zone; 80mm paper cannot carry the badge layout.
- **Paper:** 76x102mm (3x4in) adhesive labels, plus one spare box on site.
  Fallback: 102x152mm (4x6in) labels with badge sleeves, then A4 cardstock
  (the badge route's `?size=large` / `?size=a4` switch covers both).
- **Tablets:** 2–3 kiosk tablets plus one staffed exception (welcome) desk.
- **Venue:** assume offline/flaky venue Wi-Fi — the kiosk queues check-ins
  on-device and replays when online. Bring power backup (power bank per
  tablet, printer on mains/UPS).

## QR spec

- Payload is the `ticket_code` string exactly as issued (signed
  eventID+attendeeID lives server-side; no new crypto).
- EC-M error correction, quiet zone from TicketQr padding, **min 25mm**
  printed.
- **Before bulk printing:** test-scan the first badge with **2 different
  phones** (iOS + Android) at arm's length. If either fails, stop and reprint
  the test — do not bulk-print unscanned badges.

## Sunday runbook

1. Open `/events/<id>/kiosk` on each tablet. The queued strip at the top
   must read "nothing waiting to sync".
2. Attendees type their ticket code (or full name) → confirm → checked in.
   Already-checked-in shows a notice, not an error — do not scan twice.
3. After success, tap **Print my badge** (`/events/<id>/badge`). One badge
   per page; check the size switch matches the loaded paper.
4. **Printer jam:** the check-in is already saved — it was stored BEFORE the
   print queued. Clear the jam, then **reprint from the queue**; never ask
   the attendee to check in again.
5. **Airplane-mode / venue Wi-Fi down:** the kiosk shows "Saved on this
   tablet" and a queued count. Keep checking people in. When the connection
   returns, tap **Sync now** (it also replays automatically). Intents that
   the server refuses (child code, missing consent, void badge, ambiguous
   name) settle as "needs the welcome desk" — walk those attendees over.
6. **Rose screens (blocked):** child codes and missing-consent rows go to the
   welcome desk with a person. The kiosk records nothing for them — do not
   attempt a kiosk override; there is none.
7. **Amber screen (tablet refused):** the tablet holds no check-in grant.
   Send attendees to the usherer's desk and get the tablet re-authorised.

## Offline check-in + LAN printing (internet down)

Check-in already survives a dropped internet link: the kiosk saves each intent
in `localStorage` first, then queues the badge print. **Sync now** now replays
both the check-in intents and any queued print records through the badge print
queue. What does **not** work while the internet is down is automatic cloud
printing, because the print agent runs at the desk and polls the portal over the
internet (`/api/events/<id>/print-agent/next`). If the venue cannot reach the
portal, the portal cannot hand the agent a job.

Practical options, in order of effort:

1. **Local LAN print bridge on the badge desk (recommended for a mostly-online
   venue).** Download `/api/print-agent.mjs` (single file; see the badge printer setup guide) and run `print-agent.mjs` on the desk laptop/mini-PC, connected
   to the same router/switch as the kiosk tablets and label printer. Add a small
   LAN-only endpoint/page on the agent (for example
   `http://<desk-ip>:8787/print?ticket=...&name=...`) that renders the same TSPL
   from a cached event template and writes straight to the printer. The kiosk's
   offline/success screen can link to that URL (or call it with a shared desk
   secret). Check-in still queues locally; when internet returns, Sync now
   replays check-ins. Decide one duplicate policy before the event: either let
   the cloud queue print again (safe, one extra badge) or mark local prints as
   already done at the desk.
   - Bind the bridge to the LAN interface only, not the public internet; use a
     shared secret or kiosk allowlist, and an isolated staff VLAN/WPA network.
   - Cache the badge template on the desk machine so rendering does not need the
     portal. Keep the printer on mains/UPS and give the desk a static IP or
     mDNS name.
2. **Browser print from a cached badge page.** If the printer is already shared
   on the LAN and the badge page was opened before the outage (and its template
   is available from cache), the kiosk/desk can print through the browser print
   dialog. This is a manual fallback: the badge page currently loads its
   template from the portal, so it needs a cached-template step to be reliable.
3. **Local edge copy of the portal.** For long, planned off-grid events, run the
   web app, Directus/Postgres and the print agent on a local mini-PC and
   reconcile when back online. This is the most robust and the most operational
   work; only choose it if multi-hour outages are normal.

Before the event, open the kiosk page on each tablet while online (so the app
is loaded), confirm the printer is reachable from the desk machine, run an
airplane-mode check-in + local test print, and agree who owns Sync now and
duplicate-print cleanup.

## Beacon pilot

Explicitly NOT built in Phase 1. No Bluetooth/proximity check-in exists;
do not promise it to the welcome team.
