# AFC-1283 production launch runbook

Status: **live 2026-11-30** (staging rename + production portal + WordPress
registration). This runbook records the actual topology and the remaining
go-live gates.

## Public hostnames

| Host | Serves | Origin path |
| --- | --- | --- |
| `afcokearo.org` | Production WordPress front end | CT114 `fastpanel`, Apache :81 |
| `staging.afcokearo.org` | Staging WordPress front end (basic auth) | CT114 `fastpanel`, Apache :81 |
| `afc.afcokearo.org` | Production portal (Nuxt) | CT106 `afc-production` → Caddy :80 → web :3000 |
| `afc-api.afcokearo.org` | Production Directus API/admin | CT106 → Caddy :80 → Directus :8055 |
| `afc-staging.afcokearo.org` | Staging portal | CT105 `afc-staging` → Caddy :80 → web :3000 |
| `afc-staging-api.afcokearo.org` | Staging Directus API/admin | CT105 → Caddy :80 → Directus :8055 |

Legacy `afc-staging.bluespace.ng` and `afc-staging-api.bluespace.ng` now 301 to
the `afcokearo.org` names at the Caddy layer. The old DNS records may remain as
aliases.

All six names are proxied Cloudflare A records pointing at `65.109.86.226`.
TLS terminates at Cloudflare; origin nginx serves 443 with the existing
`afcokearo.org` certificate (zone is Full, not Full-Strict). Do not switch the
zone to Full-Strict without issuing certificates for the `afc*` names first.

## Hosts and routing

- CT106 `afc-production`, `192.168.1.118/24`, bridge `vmbr1`, 4 vCPU / 8 GB.
  Stack root: `/opt/afc-production/services/staging` (the vendored compose tree;
  the compose project name is `afc-production`).
- CT105 `afc-staging`, `192.168.1.117/24`, bridge `vmbr1`.
- CT114 `fastpanel`, public `65.109.86.226`, bridge `vmbr0`. It has a second
  interface `eth1` on `vmbr1` at `192.168.1.119/24` solely so nginx can proxy to
  CT105/CT106. The private route is configured in `/etc/pve/lxc/114.conf`.
- CT114 edge blocks: `/etc/nginx/conf.d/afc-portal-domains.conf` (system nginx,
  loaded by `/etc/nginx/nginx.conf`). `nginx -t && systemctl reload nginx`.
- Cloudflare zone `afcokearo.org` id `d58bc2c82b3087029f674e83a06dbcaf`.

## Production stack

- Compose: `services/staging/compose.yml` + `compose.directus.yml` in
  `/opt/afc-production`, project `afc-production`.
- Directus 11.17.4, Postgres 16-alpine, Nuxt web, custom Caddy 2.10.
- Bootstrapped from the staging compose (see gate 7): the `deploy-region` guard
  is not in this boot path, and Directus currently connects as the cluster owner
  `afc_portal`. The deployment region is physically `FI:hel1`.
- Database: `afc_portal` / role `afc_portal`. Password rotated from staging.
- Caddy registration backstop: 120/min global (the WordPress server posts from
  one IP); per-client limiting is in the Nuxt route.
- Event: `Youth Summit + Teen Camp 2026`
  - id `73e129f6-5bd3-48c2-a39f-52cc2fdd01e3`
  - slug `ystc26`
  - Dec 25–28 2026, free, public, registration open
  - capacity 500 (provisional), waitlist enabled
  - no age range; guardian-consent flag false (the teen path is still enforced
    by the schema/portal)
- Directus users: `admin@afcokearo.org` (Administrator),
  `portal-public@afcokearo.org`, `registration-writer@afcokearo.org`,
  `public-reader@afcokearo.org`. All seeded staging users were removed or
  suspended; `oluwatobi@bluespace.ng` is suspended/anonymised because Directus
  would not delete the row.
- The registration confirmation Flow request operation
  `fd5da01f-0939-4adc-9a15-6483428721e7` carries
  `x-afc-flow-secret` in its `options.headers`. **Whenever
  `NUXT_TICKET_FLOW_SECRET` is rotated, update that operation header too**, or
  tickets are created without an email.

## Secrets

- CT106 `/root/afc-production-secrets.json` (mode 600): Directus admin
  password/token, public/writer/reader tokens, Directus key/secret, session and
  flow secrets, Postgres password.
- CT106 `/root/afc-production-db-<utc>.dump`: pre-change database dumps.
- Host `/root/afc-production-root.txt` (mode 600): CT106 root password.
- The production `.env` is `/opt/afc-production/services/staging/.env` (mode 600).
- Never paste the writer token or admin password into a ticket.

## WordPress registration

- Theme: `afc-pathway-child`, active on `afcokearo.org`.
- Front page: page id 7 (`page-home`), `show_on_front=page`.
- Event page: `/ystc26/` (`page-ystc26`), includes the registration pattern.
- Confirmation: `/register/confirmation/` (child of page id 10, `register`).
- `.htaccess` on the production docroot sets:
  - `AFC_PORTAL_REGISTER_URL=https://afc.afcokearo.org/api/register`
  - `AFC_YSTC_REGISTRATION_OPEN=open`
  - `AFC_YSTC_EVENT_ID=73e129f6-5bd3-48c2-a39f-52cc2fdd01e3`
  - `AFC_TURNSTILE_SITE_KEY` (currently the Cloudflare always-pass test key)
- WordPress stores no PII. The handler posts server-to-server to the portal and
  redirects with `status` and `ref`; the confirmation template renders the ref
  from the query string and maps error/waitlist states.
- Rollback flag: set `AFC_YSTC_REGISTRATION_OPEN=closed` in `.htaccess` and
  reload Apache. No redeploy.

## Verification

```sh
curl -sS https://afc.afcokearo.org/api/health
curl -sS https://afc-staging.afcokearo.org/api/health
curl -sS https://afc-api.afcokearo.org/server/health
curl -sS -o /dev/null -w '%{http_code}\n' https://afcokearo.org/
curl -sS https://afcokearo.org/ystc26/ | grep -E 'afc-register|cf-turnstile'
```

End-to-end (server-side, test Turnstile secret accepts any token):

```sh
pct exec 114 -- bash -lc '
  cd /tmp
  curl -sSL -c c.txt https://afcokearo.org/ystc26/ -o f.html
  N=$(grep -oE "name=\"_wpnonce\" value=\"[^\"]+\"" f.html | head -1 | sed -E "s/.*value=\"([^\"]+)\".*/\1/")
  curl -sS -i -b c.txt -X POST https://afcokearo.org/wp-admin/admin-post.php \
    --data-urlencode action=afc_ystc_register --data-urlencode "_wpnonce=$N" \
    --data-urlencode audience=youth-self --data-urlencode "full_name=Test User" \
    --data-urlencode email=events@afcokearo.org --data-urlencode phone=08012345704 \
    --data-urlencode cf-turnstile-response=XXXX.DUMMY.TOKEN
'
```

Expect `302` to `/register/confirmation/?status=success&ref=YSTC26-…`, then
`ticket_email_sent_at` set in `event_registrations`. Delete test rows afterwards:

```sh
docker exec afc-production-postgres-1 psql -U afc_portal -d afc_portal \
  -c 'TRUNCATE event_registrations;'
```

## Membership, group registration, member login (AFC-1282 follow-up)

- **Branch-assisted group event registration is built and verified.** Log in,
  open the event, go to **Registrations → Register group**. The modal takes a
  group code, a branch, ticked branch members, and per-member rows. A **Branch
  Admin** account is branch-scoped and cannot see the area-wide YSTC26 event;
  use an **Area Admin** account for the registration team, or add a narrower
  dedicated role later.
- **Branch-assisted membership is available now.** Log in, open
  **Households → New household**, use **Add person** (up to 20), set the
  membership status, and **Save family**. Public self-membership is not built.
- **Member login is not enabled.** The phone-OTP routes exist but are hard-gated
  by `NUXT_MEMBER_OTP_ENABLED=true` plus the AFC-478 SecurityEngineer re-review
  and CTO approval; the route currently answers `503 member_otp_disabled`. There
  is also no member OTP login page yet. Staff email/password login works.
- `admin@afcokearo.org` needed `staff_role='super_admin'`; without it the portal
  login returned 200 but the dashboard guard bounced back to `/login`. This is
  fixed and verified.

## Open go-live gates

1. **Real Turnstile keys.** The production portal still uses the staging
   always-pass test secret, and the WordPress form uses the always-pass test
   site key. Replace both with a Cloudflare Turnstile widget scoped to
   `afcokearo.org`, then restart the web container and update `.htaccess`:
   - `NUXT_TURNSTILE_SECRET_KEY` in CT106 `.env`
   - `AFC_TURNSTILE_SITE_KEY` in the production docroot `.htaccess`
   The DNS-only Cloudflare token on CT300 cannot create/read Turnstile widgets
   (403); a dashboard/API token with Turnstile permission is required.
2. **Production SMTP identity.** Currently sends as
   `YDD Lagos North <events@afcokearo.org>` through
   `mail.bluespace.com.ng:587`. Confirm this mailbox is the intended production
   sender and that its password is not shared with staging long-term.
3. **Data residency / NDPA.** The stack is on the existing Hetzner Helsinki
   Proxmox (`FI:hel1`). The board/DPO still needs to accept Finland for child
   PII, or the stack must move.
4. **Capacity.** 500 is provisional; confirm the real cap before promotion.
5. **Image tags.** The production web image is `afc-web:production`; Caddy is
   still `afc-caddy:staging`. Rename/rebuild Caddy for production hygiene.
6. **Compose tree location.** The production stack currently runs from
   `/opt/afc-production/services/staging`. Move to `services/production` on the
   next maintenance window if desired; the compose project name and volumes do
   not change.
7. **Production compose parity.** The live stack was bootstrapped from the
   staging compose for speed. It therefore does not run the `deploy-region`
   guard from `services/directus/compose.yml`, and Directus connects as the
   cluster owner (`afc_portal`) rather than the least-privilege `directus_app`
   role. The Caddy registration backstop was raised to 120/min because the
   WordPress server posts from one source IP; per-client limiting remains in
   the Nuxt route keyed on `CF-Connecting-IP`. Before general availability,
   migrate to the spec compose with `DEPLOY_REGION=FI:hel1`, provision
   `directus_app`, and use the production Caddy TLS pattern (Full Strict) only
   after issuing certificates for the `afc*` names.
8. **Automated off-host backups.** The spec `db-backup` service (S3) is not in
   the staging compose, so it is not running. A local stopgap is in place:
   `/usr/local/bin/afc-backup.sh` on CT106, cron `15 2 * * *`, 14-day retention
   under `/root/backups`, gzipped `pg_dump`. A pre-launch dump also exists at
   `/root/afc-production-db-<utc>.dump`. Configure S3/off-host copy before real
   registrations accumulate.
9. **Public self-membership and member OTP login** need a product + security
   decision. Group/branch-assisted membership works today through the household
   wizard; member self-service login needs the AFC-478 gate lifted and a login
   page built.
