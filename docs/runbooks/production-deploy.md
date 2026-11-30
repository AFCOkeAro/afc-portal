# Production first-boot runbook — Church Portal (AFC-1283)

Owner: CTO. Parent: AFC-1283 (go-live). Status: **partially executed — see
"Deployed reality" below.**

## Deployed reality (2026-11-30)

Production went live on 2026-11-30 through the parallel AFC-1283 work line
(branch `afc-1250-email-qr-ics`; its launch record
`docs/runbooks/afc-1283-production-launch.md` — merge pending). Verified
live from outside the same day: `afc.afcokearo.org/api/health` → 200
`directusConfigured:true` `registrationOpen:true` (SHA `74b4275`); the
production event `73e129f6-…` carries real copy while staging's row with the
same id keeps the synthetic text — separate databases confirmed; the
WordPress form on `afcokearo.org/ystc26/` is live, event-locked (no picker),
and posts via `admin-post.php` to
`AFC_PORTAL_REGISTER_URL=https://afc.afcokearo.org/api/register`; one live
acceptance probe returned ticket `YSTC26-FE5E7E` end-to-end (delete that test
row). The `portal.afcokearo.org` name this runbook proposed was not used:
the deployed names are `afc.afcokearo.org` (portal) and
`afc-api.afcokearo.org` (Directus API/admin). What remains of §0: Turnstile
keys, NDPA sign-off, mail confirmation, capacity — plus the debt gates the
launch runbook records (compose parity, off-host backups, image tags, and
the open Directus-admin exposure at `afc-api.afcokearo.org`). §1–§13 below
record the intended first-boot path; the deployed stack bootstrapped from
the staging compose instead, so treat them as the parity-migration target,
not as history.

This runbook assembles steps that already exist and are proven, in the order
they must run. It does not restate them: the migration procedure is owned by
`services/staging/README.md` §8, the environment names by
`services/directus/.env.example`, the topology/sizing/backup targets by
`docs/planning/infra-spec.md` §2/§3/§6, and the region law by the ADR "Pin the
production hosting region" (AFC-171).

**Non-negotiables** (mirror of staging README §6): no secrets in the repo, in
comments, or in pasted logs — values live in the host `.env` (mode 600) or the
Paperclip secret flow. `NUXT_STUB_AUTH` stays `false` (hardcoded in compose).
NEVER `down -v` — it deletes `pgdata` and `uploads`.

## 0. Preconditions — human inputs (blockers, in order)

| # | Input | Who | Status (2026-11-30) |
|---|---|---|---|
| 1 | Host + region: isolated CT `afc-production` on the existing Proxmox host (Hetzner Helsinki), `DEPLOY_REGION=FI:hel1` | Board/counsel | **DONE — NDPA sign-off received 2026-11-30** (board answer "Finland is fine" on card 026daa46). CT106 `afc-production`, region `FI:hel1`; AFC-171 can close with this sign-off |
| 2 | Production Turnstile site key + secret | Board (Cloudflare owner) | **OPEN — top item.** The live form still carries the always-pass test site key (`AFC_TURNSTILE_SITE_KEY 1x00000000000000000000AA` in the WP `.htaccess` on CT114) and the portal the test secret; an acceptance probe with a dummy token registered successfully. The existing DNS-only Cloudflare token cannot manage Turnstile widgets (403) — a token with **Account → Turnstile → Edit** is required. Board direction 2026-11-30: "use the Cloudflare key to generate one" — the CTO run will create the widget as soon as a Turnstile-capable token (or the widget's sitekey+secret) lands in the Paperclip secret store bound to CTO runs — never in a comment. Application path verified: sitekey via CT114 SFTP `.htaccess`; secret via CT106 `.env` `NUXT_TURNSTILE_SECRET_KEY` + web restart (needs the production credential below) |
| 3 | Mail identity: `events@afcokearo.org` for SMTP sender + the Directus admin address | Board | **DONE — confirmed 2026-11-30** (board answer "Email received": the acceptance-probe ticket mail for `YSTC26-FE5E7E` arrived in the `events@afcokearo.org` mailbox). Sender `YDD Lagos North <events@afcokearo.org>` via `mail.bluespace.com.ng:587` stands. Password-separation from staging remains a rotate-when-convenient hygiene item, not a launch gate |
| 4 | DNS: proxied records for the production portal | Board (Cloudflare owner) | **DONE** — deployed as `afc.afcokearo.org` + `afc-api.afcokearo.org` (not the `portal.*` name proposed here), proxied to the edge CT114 `65.109.86.226` |
| 5 | Capacity for YSTC26 | Board/event owner | **DONE — confirmed 2026-11-30** (board answer "Yes" on card 026daa46): capacity stands at **500**, waitlist active; the event row already carries this value, no change needed |

Registration on afcokearo.org is **live** (verified 2026-11-30 with
acceptance probe `YSTC26-FE5E7E` — that test row must be deleted). The board
approved the CTO-run acceptance path on 2026-11-30 ("Good and go ahead",
card 026daa46): delete the probe row, verify the staff view shows it, verify
check-in reads the ticket code. The remaining enabler is a **production
credential in the Paperclip secret store bound to CTO runs** — either the
CT106 root password (held at host `/root/afc-production-root.txt`) or the
production Directus admin token (held at CT106 `/root/afc-production-secrets.json`,
mode 600). Agent-run network position verified 2026-11-30: the run sandbox sits
on the CT bridge (192.168.1.0/24) with CT105/CT106/CT114 SSH-SFTP reachable;
CT106 credentials are the only missing piece. Never point the production form at the
staging API — that would put real child PII in the staging database.

## 1. Provision the CT

On the existing Proxmox host (the staging CT105 host): create an isolated
container `afc-production`, Ubuntu 24.04 LTS, unprivileged, **4 vCPU / 8 GB /
80 GB** (infra-spec §3 production-launch row), dedicated zfs/dir volume. Do
not reuse CT105: production PII must not share a container with staging.
Record nothing about the location anywhere except `DEPLOY_REGION` in the host
`.env` (AFC-171). The value proposed to the board is `FI:hel1`; the guard
exits 78 on a missing or malformed value and the stack refuses to boot.

## 2. Install Docker + Compose plugin

Identical to `services/staging/README.md` §0.1b (Ubuntu 24.04). `docker
compose version` must print a v2 version before continuing.

## 3. DNS

In the Cloudflare dashboard for `afcokearo.org`: proxied (orange cloud) A/AAAA
records for the portal name → CT IPv4/IPv6. Same pattern as staging §0.1c. TLS
terminates at Cloudflare; the origin never holds a certificate and the
Caddyfile site blocks keep the `http://` prefix (AFC-561 — removing it caused
the 2026-10-20 staging outage). Verify with `dig +short afc.afcokearo.org`
answering the edge address. Deployed 2026-11-30: `afc` + `afc-api` are
proxied to the edge CT114 `65.109.86.226`, which nginx-routes to CT106 — an
edge layer this section did not anticipate; see the launch runbook.

## 4. Configure the environment

```sh
cp services/directus/.env.example services/directus/.env && chmod 600 services/directus/.env
```

Fill per the comments in `.env.example`. On-host secret generation: `openssl
rand -base64 48` for `POSTGRES_PASSWORD`, `DIRECTUS_DB_PASSWORD`,
`DIRECTUS_KEY`, `DIRECTUS_SECRET`, `NUXT_SESSION_SECRET`, and
`DIRECTUS_ADMIN_PASSWORD`. `DEPLOY_REGION` is written once, by the human who
confirmed §0.1. `DIRECTUS_DB_USER=directus_app` (the runtime identity owns
nothing; AFC-754 parity). Email block per §0.3. Preflight the same way as
staging §7.1 (`test "${DIRECTUS_DB_USER:?}" = directus_app`), and never paste
`docker compose config` output anywhere — it renders secrets to stdout.

## 5. Build ref — the registration line, not bare main

The verified registration code (event lock on `/register`, QR + `.ics` ticket
email) lives on the staging line: `origin/staging` @ `74b4275` or later —
exactly the SHA the staging server reports. **Bare `origin/main` does not
contain those commits**; building from it would ship a portal with an event
picker and no ticket email. Build the production image from the same commit
the staging server is serving (`WEB_IMAGE` + `NUXT_PUBLIC_BUILD_SHA` from that
SHA), or merge the staging→main promotion PR first and build from the
promotion merge. The SHA-proof on `/api/health` must answer the commit you
built.

## 6. First boot

From the repo root on the CT:

```sh
docker compose -f services/directus/compose.yml --env-file services/directus/.env up -d --build
docker compose -f services/directus/compose.yml ps
```

The `deploy-region` guard runs first and exits 78 on a bad `DEPLOY_REGION`
(all other services depend on its success). `db-backup` writes one immediate
dump (§16). Portal: `docker compose ... exec web wget -qO-
http://127.0.0.1:3000/api/health` — expect 200 with `directusConfigured:true`
and `registrationOpen:false` (no public token yet). Directus admin UI: SSH
tunnel `ssh -L 8055:127.0.0.1:8055 <ct>` → `http://127.0.0.1:8055`
(loopback-only publish, AFC-535 pattern).

## 7. Schema: fresh-database sequence

Fresh database, so the staging README §8.3 fresh-DB path applies. In order:

1. **Bootstrap roles once** as the cluster owner — staging README §8.1:
   `psql "$CLUSTER_ADMIN_DATABASE_URL" -v ON_ERROR_STOP=1 -f
   services/directus/schema/bootstrap/0001_roles.sql`.
2. **One-time owner-capable Directus run** to initialise the `directus_*`
   system schema (fresh DB has none; 0042 is a NOTICE-only no-op until they
   exist). Never grant `directus_app` CREATE to skip this.
3. **Transfer ownership** of every application table and each `directus_*`
   table/sequence to `directus_migrator`, then verify the §8.3 ownership
   query answers zero rows.
4. **Apply migrations as `directus_migrator`** — staging README §8.2 (the
   order-preserving `20*.sql` glob + engine file last, `SET ROLE` inside the
   same psql session). Never as `directus_app`, never a hand-picked subset.
5. **Restart Directus and prove the API round-trip** — staging README §8.4:
   `docker restart`, wait for `/server/health` 200, then a write+read
   round-trip of a row that touches the migrated columns. `\d` in psql proves
   nothing (Directus 11 serves a stale in-memory snapshot until restarted).

## 8. Tokens and roles

Over the SSH tunnel, in the Directus admin UI, per the permission matrix
(`docs/planning/data-model.md` §10):

1. Create the **server/writer-role token** → host `.env`
   `NUXT_DIRECTUS_SERVER_TOKEN`.
2. Create the **public-role token** → `NUXT_DIRECTUS_PUBLIC_TOKEN`. The
   public role's policy must expose exactly the `PUBLIC_REGISTRATION_FIELDS`
   allowlist plus filtered public reads — nothing else (AFC-174 ratified
   decision; the registration proxy is the only anonymous write and must not
   hold application privilege).
3. `docker compose ... up -d web` to pick up the new env. `/api/health` must
   flip to `registrationOpen:true` only after the event row (§9) is also
   correct.
4. **SecurityEngineer review of the public-role policy** is scheduled
   post-deploy, before registration is advertised (readiness report item 9).

## 9. Production event row

Create the event in Directus (or via the admin UI) with the same values the
verified staging event uses, so behaviour is identical:

| Field | Value |
|---|---|
| Title | Youth Summit + Teen Camp 2026 |
| Dates | 2026-12-25 → 2026-12-28 (09:00–18:00 Africa/Lagos) |
| Cost | free |
| Visibility | public, registration public, status published |
| Registration | open, waitlist enabled |
| Capacity | 500 (provisional — staff ops may adjust) |
| Age range | none (the WP form collects no DOB) |

## 10. Ticket Flow (confirmation email)

Recreate the staging ticket Flow on production. Source of truth: the staging
instance (the Flow was built there and is live-verified). Behaviour to match
exactly: triggered on `event_registrations` create; assigns the ticket code;
sends from `YDD Lagos North <events@afcokearo.org>`; inline QR (`cid:ticket-qr`);
`.ics` attachment with `DTSTART;TZID=Africa/Lagos:20261225T090000` /
`DTEND:20261228T180000`; stamps `ticket_email_sent_at`. Requires the §0.3
SMTP identity (`EMAIL_*` in compose). Export the Flow JSON from the staging
admin UI where possible and import it, rather than re-typing it blind; a
follow-up repo export (`services/directus/flows/`) removes this manual step
for the next environment.

## 11. Staging parity check before cutover

Before touching WordPress, prove the production backend with the same
sequence the readiness report §4 documents: `/api/health` → 200
`directusConfigured:true` `registrationOpen:true`; a minor-age registration
without guardian → 400 `invalid_registration`; with guardian → ticket code +
`pending`; capacity overfill → `waitlisted`; staff view shows the row. Clean
up every test row.

## 12. WordPress landing form — repoint + Turnstile

On the production WordPress host (afcokearo.org):

1. Point the form at the production portal. Deployed mechanism (2026-11-30):
   the form posts to WP `admin-post.php`; the theme handler then posts
   server-to-server to `AFC_PORTAL_REGISTER_URL`, set in the production
   docroot `.htaccess` to `https://afc.afcokearo.org/api/register` (the Nuxt
   SSR proxy — the only anonymous write; validated by
   `registrationFormSchema`, written with the public-role token).
2. Set the **production** Turnstile keys: the site key via
   `AFC_TURNSTILE_SITE_KEY` in the docroot `.htaccess`, the secret via
   `NUXT_TURNSTILE_SECRET_KEY` in the CT106 `.env` (then restart the web
   container). Both arrive via the Paperclip secret flow — never in a
   comment, never in the repo. The portal verifies the token; WordPress
   only fails fast on an empty one.
3. The form stays event-locked (no event picker): it submits the configured
   event id, matching the portal's locked `/register`.

## 13. WordPress theme + pages

Only after §11 passes: activate `afc-pathway-child` and publish the four
page drafts (Home `page-home`, Youth Summit + Teen Camp `page-ystc26`,
Registration confirmation `page-register-confirmation`, Register). Until this
step, afcokearo.org keeps serving the default theme and registration is not
advertised anywhere.

Deployed-reality note (2026-11-30): the live launch inverted this ordering —
theme active and pages published while the test Turnstile key was still in
place. Keep the original ordering for future events; for YSTC26 the exposure
is recorded in §0 item 2 and closed by the key swap.

## 14. End-to-end acceptance (go/no-go)

1. Two live-form test rows through `https://afcokearo.org/ystc26/` (the real
   form, desktop + mobile), to a test mailbox and to `events@afcokearo.org`.
2. Each row: ticket code returned; confirmation email with inline QR and
   `.ics`; `ticket_email_sent_at` set by the Flow.
3. Staff admin: row visible, check-in resolves the ticket code.
4. Delete both test rows. Then registration is **open**.
5. Record the passed acceptance on AFC-1283 with the SHA from
   `/api/health`.

Deployed-reality note (2026-11-30): probe 1 ran through the live form and
issued ticket `YSTC26-FE5E7E` to the test mailbox; that row's deletion is
pending production DB access. Still open: the second row (mobile,
`guardian-teen` path), confirmation-email verification from the mailbox,
staff-view + check-in resolution, and row cleanup. Do not mark §14 passed
until all four close.

## 15. Rollback

- Registration off-switch (fastest): unset `NUXT_DIRECTUS_PUBLIC_TOKEN` in
  the host `.env` and `up -d web` — the route answers 503 and the form is
  closed; or set the event's registration closed. This is the first lever on
  any bad live signal; it does not touch data.
- Web rollback: previous `WEB_IMAGE` tag in the host `.env`, re-run the
  start command (§6). Keep the last good tag until §14 passes again.
- Stack rollback: `down` WITHOUT `-v` (named volumes survive), fix, re-run
  §6. NEVER `down -v`.
- DB: pre-deploy `pg_dump` before ANY schema apply (§7); restore is the
  gated pipeline only (`docs/runbooks/restore-drill.md`).

## 16. Backup acceptance + off-site decision

1. `docker compose ... logs db-backup` — the first-boot dump must exist on
   the `backupdata` volume.
2. Off-site push: `postgres:16-alpine` ships neither `aws` nor `rclone`;
   with `S3_*` set the script logs `OFFSITE_PUSH_SKIPPED` loudly every night.
   Do not accept a green container as a working pipeline. Decide at deploy:
   db-backup image with a tool, or an rclone sidecar; target per infra-spec
   §6 (versioned/object-locked bucket, separate credentials, 30/12/3
   lifecycle, erasure ledger never in a pg_dump). Until decided, backups are
   local-volume only — say so on the issue.
3. Quarterly restore drill through the gated pipeline
   (`docs/runbooks/restore-drill.md`); RPO ≤ 24h, RTO ≤ 4h (ADR-0005).

## 17. Observability

`services/directus/monitoring/` ships `exporter-queries.sql` and
`ndpa_breach_clock.rules.yml`. Wire them at deploy (NDPA breach clock first —
it is the compliance-facing clock). Optional `SENTRY_DSN` /
`UPTIME_CHECK_URL` in the host `.env`.

## 18. Known open items — not solved by this runbook

- Anonymous-write rate limiting: AFC-1285 (the registration proxy is the
  documented open door until it lands).
- Browser/mobile validation of the live production form: AFC-1287 re-run on
  production after §14.
- SecurityEngineer review of the public-role policy (§8.4).
- Off-site backup tooling decision (§16.2) and the S3 provider choice
  (infra-spec §6/§8).
- `NUXT_DIRECTUS_URL` uses internal compose DNS (`http://directus:8055`) —
  do not "fix" it to a public URL; the browser-visible URL is the separate
  `DIRECTUS_PUBLIC_URL`.
