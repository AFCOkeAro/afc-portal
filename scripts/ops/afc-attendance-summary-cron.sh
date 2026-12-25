#!/bin/sh
# AFC Sunday attendance report cron — 21:00 Africa/Lagos (20:00 UTC).
# Sends branch full Sunday print images to Branch Pastor/Usher/Secretary and
# zone all-branches summaries to Zonal Pastor/Usher/Secretary + Area Overseer/Usher/Secretary.
docker exec afc-production-web-1 node -e "fetch('http://127.0.0.1:3000/api/cron/attendance-summary',{method:'POST'}).then(async r=>console.log(new Date().toISOString(),r.status,await r.text())).catch(e=>console.error(new Date().toISOString(),e))" >> /var/log/afc-attendance-summary.log 2>&1
