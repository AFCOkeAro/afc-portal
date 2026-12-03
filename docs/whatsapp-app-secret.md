# WhatsApp app secret (`WHATSAPP_APP_SECRET`)

The portal's Meta webhook (`POST /api/webhooks/whatsapp`) updates a template's
`approval_status` when Meta sends `message_template_status_update`. That
endpoint needs a shared secret to prove the request came from Meta.

Today the production value is **empty**, so the route falls back to the
`WHATSAPP_WEBHOOK_PATH_TOKEN` in the callback URL. The fallback works (the
route is not unauthenticated), but the URL token is weaker than an HMAC: it can
leak through logs or a copied callback URL. The app secret closes that gap.

## Where to get it

1. Open <https://developers.facebook.com/apps>.
2. Select the AFC WhatsApp app (the one that owns the production phone number).
3. **App settings → Basic**.
4. Next to **App secret**, choose **Show**, confirm your Meta password, copy
   the 32-character value. Treat it like the access token: never paste it into
   an issue, chat, or commit.

## Set it on production

`WHATSAPP_APP_SECRET` is the key name the web container reads; Compose maps it
to `NUXT_WHATSAPP_APP_SECRET`. Only the web service uses it, so only the web
container needs recreating.

```sh
# on the production host (CT106), as root
cd /opt/afc-production-spec/services/directus
cp -a .env /root/directus.env.bak-$(date +%Y%m%d-%H%M%S)

# paste the secret at the prompt; it is not echoed and not kept in shell history
read -rsp "Meta app secret: " AFC_APP_SECRET; echo
python3 - "$AFC_APP_SECRET" <<'PY'
import re, sys
secret = sys.argv[1].strip()
if not re.fullmatch(r'[0-9a-fA-F]{32}', secret):
    raise SystemExit('That is not a 32-character hex app secret; nothing changed.')
p = '.env'
lines = [line for line in open(p).read().splitlines() if not line.startswith('WHATSAPP_APP_SECRET=')]
lines.append(f'WHATSAPP_APP_SECRET={secret}')
open(p, 'w').write('\n'.join(lines) + '\n')
print('updated .env')
PY
unset AFC_APP_SECRET

docker compose -p afc-production up -d --force-recreate --no-deps web
```

Then verify the container sees it (prints only the length):

```sh
docker exec afc-production-web-1 sh -lc 'printf "len=%s\n" "${#NUXT_WHATSAPP_APP_SECRET}"'
```

It should print `len=32`.

## Confirm the webhook in Meta

1. In the Meta app: **WhatsApp → Configuration → Webhook → Edit**.
2. Callback URL:
   `https://afc.afcokearo.org/api/webhooks/whatsapp?token=<WHATSAPP_WEBHOOK_PATH_TOKEN>`
   (the path token stays as a second factor even after the secret is set).
3. Verify token: the value of `WHATSAPP_VERIFY_TOKEN` in the same `.env`.
4. Subscribe to the **message_template_status_update** field (the route also
   accepts delivery statuses and ignores the rest).

Meta sends a verification `GET` immediately; the portal answers the
`hub.challenge` when the verify token matches.

## Why this matters for template v4

The watcher that alerts the board when `ticket_confirmation_wa_v4` is approved
polls the local row, so it works without the webhook. But with the app secret
set, Meta's approval event lands in the row immediately and the alert fires on
the next 10-minute sweep, instead of waiting for an operator to update the row
by hand.
