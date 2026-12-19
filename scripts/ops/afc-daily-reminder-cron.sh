#!/bin/sh
# AFC daily reminder cron — due attendance and reports by Telegram.
# Runs through container localhost so the route accepts the loopback caller.
docker exec afc-production-web-1 node -e "fetch('http://127.0.0.1:3000/api/cron/daily-reminders',{method:'POST'}).then(async r=>console.log(new Date().toISOString(),r.status,await r.text())).catch(e=>console.error(new Date().toISOString(),e))" >> /var/log/afc-daily-reminders.log 2>&1
