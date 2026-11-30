# Production first-boot runbook — Church Portal (AFC-1283)

Owner: CTO. Parent: AFC-1283 (go-live). Status: **ready to execute, pending
the human inputs in §0.** Staging remains the working registration path
(`afc-staging.bluespace.ng`, SHA `74b4275`) until this runbook's acceptance
(§14) passes on production.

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

| # | Input | Who | Why it gates |
|---|---|---|---|
| 1 | Host + region: new isolated CT `afc-production` on the existing Proxmox host (Hetzner Helsinki), `DEPLOY_REGION=FI:hel1` | Board/counsel | Production holds child PII in Finland; NDPA processor-register entry and counsel must accept the location (AFC-171: the human with authority chooses; the boot guard enforces it) |
| 2 | Production Turnstile site key + secret | Board (Cloudflare owner) | The staging test keys cannot go live; the WP landing form's bot gate must use production keys, handed via the Paperclip secret flow — never in a comment |
| 3 | Mail identity: `events@afcokearo.org` for SMTP sender + the Directus admin address | Board | The ticket confirmation email and the Directus account need confirmed identities |
| 4 | DNS: proxied A/AAAA records for `portal.afcokearo.org` (and `api.afcokearo.org` only if/when the Caddyfile api block is enabled) | Board (Cloudflare owner) | Cloudflare is the only path in; Caddy answers the Host header but nothing resolves without the record |

Registration on afcokearo.org stays **closed** (pointing at nothing, not at
staging) until §12–§14 complete. Never point the production form at the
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
records for `portal` → CT IPv4/IPv6. Same pattern as staging §0.1c. TLS
terminates at Cloudflare; the origin never holds a certificate and the
Caddyfile site blocks keep the `http://` prefix (AFC-561 — removing it caused
the 2026-10-20 staging outage). Verify with `dig +short portal.afcokearo.org`
answering the CT address.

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

1. Point the `/ystc26/` landing form action at
   `https://portal.afcokearo.org/api/register` (the Nuxt SSR proxy — the only
   anonymous write; validated by `registrationFormSchema`, written with the
   public-role token).
2. Set the **production** Turnstile site key in the form widget and the
   secret in the WP-side verifier config. Both arrive via the Paperclip
   secret flow (§0.2) — never in a comment, never in the repo.
3. The form stays event-locked (no event picker): it submits the configured
   event id, matching the portal's locked `/register`.

## 13. WordPress theme + pages

Only after §11 passes: activate `afc-pathway-child` and publish the four
page drafts (Home `page-home`, Youth Summit + Teen Camp `page-ystc26`,
Registration confirmation `page-register-confirmation`, Register). Until this
step, afcokearo.org keeps serving the default theme and registration is not
advertised anywhere.

## 14. End-to-end acceptance (go/no-go)

1. Two live-form test rows through `https://afcokearo.org/ystc26/` (the real
   form, desktop + mobile), to a test mailbox and to `events@afcokearo.org`.
2. Each row: ticket code returned; confirmation email with inline QR and
   `.ics`; `ticket_email_sent_at` set by the Flow.
3. Staff admin: row visible, check-in resolves the ticket code.
4. Delete both test rows. Then registration is **open**.
5. Record the passed acceptance on AFC-1283 with the SHA from
   `/api/health`.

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
