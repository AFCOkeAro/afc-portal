#!/bin/sh
# AFC pastor report cron — daily 06:00 Africa/Lagos.
# Sundays send the weekly (next 7 days) celebrations edition; other days
# send today's. Runs through container localhost so the route accepts the
# loopback caller (same pattern as afc-event-reminder-cron.sh).
#
# Telegram delivery needs, inside the web container env:
#   NUXT_TELEGRAM_BOT_TOKEN=...          (from @BotFather)
#   NUXT_TELEGRAM_PASTOR_CHAT_IDS=...    (personal chat ids, comma-separated)
# Without them the route answers telegram_not_configured and this script
# logs one line — install the env, recreate web, and delivery starts.
set -eu
kind="${1:-auto}"
if [ ! -f /etc/afc-telegram.env ]; then
  echo "$(date -u +%FT%TZ) pastor-report skipped: /etc/afc-telegram.env missing (Telegram not configured)" >> /var/log/afc-pastor-report.log
  exit 0
fi
docker exec afc-production-web-1 node -e "fetch('http://127.0.0.1:3000/api/cron/pastor-report?kind=${kind}',{method:'POST'}).then(async r=>console.log(new Date().toISOString(),r.status,await r.text())).catch(e=>console.error(new Date().toISOString(),e))" >> /var/log/afc-pastor-report.log 2>&1
