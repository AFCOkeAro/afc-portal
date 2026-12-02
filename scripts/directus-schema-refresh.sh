#!/usr/bin/env bash
# Refresh Directus's in-memory schema cache after a migration.
#
# Directus caches the database schema in memory. A migration that adds a table
# or a column is invisible to the Directus API until that cache is cleared, and
# the symptom is a misleading 403 ("does not exist / no permission"). The
# supported cache endpoint clears the schema without restarting Directus:
#
#   POST /utils/cache/clear?system
#
# Usage: directus-schema-refresh.sh <directus-container> <env-file>
#
# The env file must carry DIRECTUS_ADMIN_EMAIL and DIRECTUS_ADMIN_PASSWORD,
# the same credentials the container was bootstrapped with. The container is
# reached on its compose network address; no host port is exposed.
set -euo pipefail

CONTAINER="${1:?usage: directus-schema-refresh.sh <container> <env-file>}"
ENV_FILE="${2:?usage: directus-schema-refresh.sh <container> <env-file>}"

[ -r "$ENV_FILE" ] || { echo "env file not readable: $ENV_FILE" >&2; exit 1; }
EMAIL="$(sed -n 's/^DIRECTUS_ADMIN_EMAIL=//p' "$ENV_FILE" | head -1)"
PASSWORD="$(sed -n 's/^DIRECTUS_ADMIN_PASSWORD=//p' "$ENV_FILE" | head -1)"
[ -n "$EMAIL" ] && [ -n "$PASSWORD" ] || {
  echo "DIRECTUS_ADMIN_EMAIL/PASSWORD missing from $ENV_FILE" >&2
  exit 1
}
IP="$(docker inspect "$CONTAINER" --format '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' 2>/dev/null | tr -d '[:space:]')"
[ -n "$IP" ] || { echo "cannot resolve $CONTAINER" >&2; exit 1; }

for attempt in 1 2 3 4 5; do
  TOKEN="$(curl -fsS --max-time 15 -X POST "http://$IP:8055/auth/login" \
    -H 'content-type: application/json' \
    -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" 2>/dev/null \
    | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')" || TOKEN=""
  if [ -n "$TOKEN" ]; then
    if curl -fsS --max-time 30 -X POST \
      -H "Authorization: Bearer $TOKEN" \
      "http://$IP:8055/utils/cache/clear?system" >/dev/null 2>&1; then
      echo "Directus schema cache cleared on $CONTAINER"
      exit 0
    fi
  fi
  sleep $((attempt * 5))
done

echo "Directus schema cache refresh failed on $CONTAINER" >&2
exit 1
