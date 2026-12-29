# Portal domain cutover: afc.afcokearo.org → office.afcokearo.org (AFC-1456)

**Status 2026-12-08: EVERYTHING IS STAGED. The only blocker is the `office` DNS record (owner, Cloudflare panel — the stored token is scoped to the convocx.com zone only).**

## Already done (staged, verified without DNS)

1. **CT106 Caddy** (`/opt/afc-production-spec/services/directus/Caddyfile`, backup
   `.bak-20261208-rename`): `http://office.afcokearo.org` block added — same
   web:3000 upstream, same security headers, config validated and reloaded
   (`docker restart afc-production-caddy-1`). Verified with a Host header:
   `curl -H "Host: office.afcokearo.org" http://65.109.86.226/api/health` → 200.
2. **CT114 nginx** (`/etc/nginx/conf.d/afc-portal-domains.conf`, backup
   `.bak-20261208-rename`): `office.afcokearo.org` added to the production
   server block (proxies to 192.168.1.118:80 with Host preserved, like afc).
   Reloaded. Direct edge check → 200.
3. **Repo** (`chore/portal-domain-office-20261208`): every live
   `afc.afcokearo.org` reference in app + WP theme now points at
   `office.afcokearo.org` (16 references: membership/email-confirm/register
   fallbacks, accommodation notify, WP patterns/assets). CI green.
4. **No DB change needed**: 23 message templates contain zero hardcoded
   hosts — every email/WhatsApp link is built from `SITE_URL` at send time.

## The one owner step

Cloudflare → zone `afcokearo.org` → DNS: add `office` (A, `65.109.86.226`,
proxied/orange) — mirroring the existing `afc` record. (Or hand Ops a CF API
token with the afcokearo.org zone; the record then takes one API call.)

## Cutover sequence (after DNS, ~5 minutes)

1. Verify `curl -s -o /dev/null -w '%{http_code}' https://office.afcokearo.org/api/health` → 200.
2. CT106: `sed -i 's|SITE_URL=https://afc.afcokearo.org|SITE_URL=https://office.afcokearo.org|; s|NUXT_PUBLIC_SITE_URL=https://afc.afcokearo.org|NUXT_PUBLIC_SITE_URL=https://office.afcokearo.org|' /opt/afc-production-spec/services/directus/.env` then `docker compose --project-name afc-production up -d --no-deps web`. (`DIRECTUS_PUBLIC_URL`/`afc-api` stays — it is not user-facing.)
3. CT114 `.htaccess` (`/var/www/afmokearo/data/www/afcokearo.org/.htaccess`):
   `AFC_PORTAL_REGISTER_URL=https://office.afcokearo.org/api/register`.
4. **Redirect the old host** (only after office verifies):
   - CT114: split `afc.afcokearo.org` into its own server block returning
     `return 301 https://office.afcokearo.org$request_uri;` (afc-api keeps
     proxying — it is not user-facing).
   - CT106 Caddy: convert the `http://afc.afcokearo.org` block to
     `redir https://office.afcokearo.org{uri} permanent`.
5. Cloudflare → Turnstile widget: add `office.afcokearo.org` to the allowed
   hostnames (the widget currently validates the afc host; the register form
   breaks without this one checkbox).
6. Verify: old link → 301 → office; login session; register Turnstile solves;
   member flows on office.

## Rollback

Flip `SITE_URL`/`NUXT_PUBLIC_SITE_URL` back, restore the two nginx/Caddy
backups, reload. The old host never stopped serving during staging.
