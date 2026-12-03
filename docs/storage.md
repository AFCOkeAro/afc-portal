# Uploads: where photos, receipts and resources live

## Current production (2026-12-03)

Production Directus writes new uploads to **S3-compatible object storage**:

- endpoint: the church Garage/S3 service on the internal network
- bucket: `afc-production-backups`
- prefix: `uploads/` (`STORAGE_S3_ROOT=uploads`)
- path-style addressing: on
- the bucket is shared with database backups; the prefix keeps the two apart

Directus stores a file row's location in `directus_files.storage`. The two
files that existed before the switch were copied into the bucket under the same
file names and their rows changed from `local` to `s3`, so existing links keep
working. The local Docker volume is still mounted at `/directus/uploads` and is
now only a fallback/copy; it is no longer the live store.

Staging still uses its local Docker volume (`staging_directus_uploads`).

Credentials live only in the production host `.env` (mode 600) as
`STORAGE_S3_KEY`, `STORAGE_S3_SECRET`, `STORAGE_S3_BUCKET`,
`STORAGE_S3_REGION`, `STORAGE_S3_ENDPOINT`, `STORAGE_S3_ROOT` and
`STORAGE_S3_FORCE_PATH_STYLE`. They are the backup service's existing keys; the
same keys already had put/get/delete on the bucket.

## Adding or rotating a bucket

The Compose file reads the standard Directus S3 settings. They are inert until
`STORAGE_LOCATIONS` names the location:

```dotenv
STORAGE_LOCATIONS=s3
STORAGE_S3_KEY=...
STORAGE_S3_SECRET=...
STORAGE_S3_BUCKET=...
STORAGE_S3_REGION=...
STORAGE_S3_ENDPOINT=...          # optional (for S3-compatible stores)
STORAGE_S3_ROOT=uploads          # optional key prefix
STORAGE_S3_FORCE_PATH_STYLE=true
```

Then recreate Directus:

```sh
docker compose -p afc-production up -d --force-recreate directus
```

## Moving existing files (the step that is easy to miss)

Switching storage does **not** move existing objects, and it does not rewrite
`directus_files.storage`. After the objects are copied to the bucket under
their existing names:

```sql
UPDATE directus_files SET storage = 's3' WHERE storage = 'local';
```

Without that update Directus answers `Location "local" doesn't exist` for old
assets once `local` is dropped from `STORAGE_LOCATIONS`.

To move a volume to the bucket with the AWS CLI:

```sh
# from the Directus volume into a temporary directory
docker exec afc-production-directus-1 tar cf - -C /directus/uploads . \
  | tar xf - -C /root/afc-uploads-backup-$(date +%Y%m%d)

# then, from a container that has the AWS CLI and the bucket credentials
aws --endpoint-url "$STORAGE_S3_ENDPOINT" s3 sync /root/afc-uploads-backup-YYYYMMDD \
  "s3://$STORAGE_S3_BUCKET/uploads/"
```

Test one old asset and one fresh upload through Directus before removing the
local volume from the mount. Rotate the S3 keys out of any shell history and
keep them in the host `.env` (mode 600).
