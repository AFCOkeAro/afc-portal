#!/bin/sh
# AFC church growth digest cron — weekly Monday 06:00 Africa/Lagos.
# Sends the Church growth digest to area, zone and branch leaders by Telegram
# and email. Runs through container localhost so the route accepts the
# loopback caller (same pattern as the pastor report and daily reminder cron).
docker exec afc-production-web-1 node -e "fetch('http://127.0.0.1:3000/api/cron/church-growth-digest',{method:'POST'}).then(async r=>console.log(new Date().toISOString(),r.status,await r.text())).catch(e=>console.error(new Date().toISOString(),e))" >> /var/log/afc-church-growth-digest.log 2>&1
