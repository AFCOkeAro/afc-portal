#!/bin/sh
# AFC Church Portal — production db-backup entrypoint (AFC-1283).
#
# This is the script services/directus/compose.yml mounts at /backup/backup.sh
# and runs as the db-backup service entrypoint. Until AFC-1283 the compose file
# referenced it but it did not exist, so the production stack could not boot
# past db-backup.
#
# Spec: docs/planning/infra-spec.md §6 — nightly `pg_dump -Fc`, local volume +
# object storage, retention 30 daily / 12 weekly / 3 monthly (ADR-0005), RPO
# <= 24h, RTO <= 4h.
#
# WHAT THIS SCRIPT DOES AND DOES NOT DO (read before trusting it):
#   - It runs one backup immediately after Postgres is healthy, then one per
#     day at 02:15 UTC. The first-boot backup exists so the deploy acceptance
#     step can verify a dump file landed on the volume.
#   - It prunes the local volume to the KEEP_DAILY newest dumps.
#   - It pushes off-site ONLY if an upload tool exists in the running image.
#     The compose image is postgres:16-alpine, which ships neither aws nor
#     rclone. With S3_* set and no tool present the script prints a loud
#     OFFSITE_PUSH_SKIPPED warning on every run and keeps the dump local —
#     it does not exit, because restart: unless-stopped would turn an exit
#     into a spin loop.
#   - The 12-weekly / 3-monthly tiers and bucket-side versioning/object-lock
#     are OBJECT-STORAGE lifecycle configuration, not script logic (§6). The
#     erasure ledger is append-only in the bucket and is NEVER part of a
#     pg_dump (ADR-0005) — it is not this script's concern either.
#
# OFF-SITE TOOLING IS A DEPLOY-DAY DECISION (tracked in the production deploy
# runbook). Options: run db-backup on an image that carries rclone or aws, or
# add an rclone sidecar. Until one is chosen: local volume only. Watch
# `docker compose logs db-backup` for the skip warning — a silent green
# container is not a working backup pipeline.

set -u

POSTGRES_HOST="${POSTGRES_HOST:-postgres}"
POSTGRES_DB="${POSTGRES_DB:?POSTGRES_DB is empty — set it in the host .env}"
POSTGRES_USER="${POSTGRES_USER:?POSTGRES_USER is empty — set it in the host .env}"
if [ -z "${PGPASSWORD:-}" ]; then
  echo "FATAL: PGPASSWORD is empty — set POSTGRES_PASSWORD in the host .env." >&2
  exit 78
fi

BACKUP_DIR="${BACKUP_DIR:-/backups}"
KEEP_DAILY="${KEEP_DAILY:-30}"
FIRE_AT_UTC="${FIRE_AT_UTC:-0215}"
WAIT_TIMEOUT_S="${WAIT_TIMEOUT_S:-300}"

log() { echo "[db-backup] $(date -u +%FT%TZ) $*"; }

wait_for_postgres() {
  waited=0
  until pg_isready -h "$POSTGRES_HOST" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -q; do
    if [ "$waited" -ge "$WAIT_TIMEOUT_S" ]; then
      log "FATAL: postgres not ready after ${WAIT_TIMEOUT_S}s — exiting (restart policy will retry)."
      exit 1
    fi
    waited=$((waited + 5))
    sleep 5
  done
}

prune_local() {
  # KEEP_DAILY newest *.dump stay; older ones go. ls -t sorts newest first.
  ls -1t "$BACKUP_DIR"/*.dump 2>/dev/null | tail -n +"$((KEEP_DAILY + 1))" \
    | while IFS= read -r old; do
        rm -f "$old"
        log "pruned local dump: $old"
      done
}

push_offsite() {
  file="$1"
  if [ -z "${S3_BUCKET:-}" ]; then
    log "OFFSITE_PUSH_SKIPPED: S3_BUCKET empty — backup is LOCAL-ONLY by configuration."
    return 0
  fi
  if command -v aws >/dev/null 2>&1; then
    aws s3 cp "$file" "s3://${S3_BUCKET}/db/$(basename "$file")" \
      ${S3_ENDPOINT:+--endpoint-url "$S3_ENDPOINT"} \
      && log "off-site push OK: s3://${S3_BUCKET}/db/$(basename "$file")" \
      || log "OFFSITE_PUSH_FAILED: aws s3 cp exited non-zero — the dump is local-only."
    return 0
  fi
  if command -v rclone >/dev/null 2>&1; then
    rclone copyto "$file" "remote:${S3_BUCKET}/db/$(basename "$file")" \
      && log "off-site push OK: ${S3_BUCKET}/db/$(basename "$file")" \
      || log "OFFSITE_PUSH_FAILED: rclone exited non-zero — the dump is local-only."
    return 0
  fi
  log "OFFSITE_PUSH_SKIPPED: S3_BUCKET is set but this image has neither aws nor rclone. The dump is LOCAL-ONLY. Configure off-site tooling (see the production deploy runbook) — do not assume backups are safe."
}

run_backup() {
  stamp="$(date -u +%Y%m%d-%H%M)"
  file="$BACKUP_DIR/$stamp.dump"
  if pg_dump -h "$POSTGRES_HOST" -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc -f "$file"; then
    log "dump OK: $file ($(du -h "$file" | cut -f1))"
    prune_local
    push_offsite "$file"
  else
    log "BACKUP_FAILED: pg_dump exited non-zero — no dump written for $stamp."
    rm -f "$file"
  fi
}

mkdir -p "$BACKUP_DIR"
log "db-backup started: daily at ${FIRE_AT_UTC} UTC, keeping ${KEEP_DAILY} local dumps in $BACKUP_DIR."
wait_for_postgres
log "postgres is ready."
run_backup

# Nightly loop: poll the clock, fire once inside the target minute.
# No date arithmetic — busybox-safe and reviewable at a glance.
while :; do
  if [ "$(date -u +%H%M)" = "$FIRE_AT_UTC" ]; then
    run_backup
    sleep 60
  fi
  sleep 20
done
