# AFC production db-backup image.
#
# The spec stack originally pinned postgres:16-alpine for db-backup, but that
# image ships neither aws nor rclone, so backup.sh could only print
# OFFSITE_PUSH_SKIPPED. AFC-1299 needs working off-site copies to SeaweedFS.
# This adds the AWS CLI without changing the backup script or its pg_dump
# toolchain.
FROM postgres:16-alpine
RUN apk add --no-cache aws-cli
