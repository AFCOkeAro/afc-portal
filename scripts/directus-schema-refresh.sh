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
if ! [[ "$IP" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
  echo "container $CONTAINER has an unexpected network address" >&2
  exit 1
fi
IFS=. read -r -a IP_OCTETS <<< "$IP"
for octet in "${IP_OCTETS[@]}"; do
  if (( 10#$octet > 255 )); then
    echo "container $CONTAINER has an invalid network address" >&2
    exit 1
  fi
done
DIRECTUS_URL="http://${IP}:8055"
LOGIN_URL="${DIRECTUS_URL}/auth/login"
CACHE_URL="${DIRECTUS_URL}/utils/cache/clear?system"

for attempt in 1 2 3 4 5; do
  # skylos: ignore-start SKY-D216 DIRECTUS_URL uses an IPv4 address validated from docker inspect on the directus container
  RESPONSE="$(curl -fsS --max-time 15 -X POST "$LOGIN_URL" \
    -H 'content-type: application/json' \
    -d "{\"email\":\"$EMAIL\",\"password\":\"$PASSWORD\"}" 2>/dev/null || true)"
  TOKEN="$(printf '%s' "$RESPONSE" | sed -n 's/.*"access_token":"\([^"]*\)".*/\1/p')"
  if [ -n "$TOKEN" ]; then
    if curl -fsS --max-time 30 -X POST \
      -H "Authorization: Bearer $TOKEN" \
      "$CACHE_URL" >/dev/null 2>&1; then
      echo "Directus schema cache cleared on $CONTAINER"
      exit 0
    fi
  fi
  # skylos: ignore-end
  sleep $((attempt * 5))
done

echo "Directus schema cache refresh failed on $CONTAINER" >&2
exit 1
