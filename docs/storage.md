# Uploads: where photos, receipts and resources live

## Current production

Directus stores every uploaded file on the **server's local Docker volume**:

- production: the `uploads` volume mounted at `/directus/uploads`
- staging: the `directus_uploads` volume mounted at `/directus/uploads`

Photos, expense receipts, resource uploads and any other Directus file are in
that volume. They are **not** in S3 today. Backups must include the volume, not
just PostgreSQL.

## Switching to S3

The Directus service now accepts the standard S3 storage settings. They are
inert until `STORAGE_LOCATIONS` is changed:

```dotenv
STORAGE_LOCATIONS=s3
STORAGE_S3_KEY=...
STORAGE_S3_SECRET=...
STORAGE_S3_BUCKET=...
STORAGE_S3_REGION=...
STORAGE_S3_ENDPOINT=...          # optional (for S3-compatible stores)
STORAGE_S3_FORCE_PATH_STYLE=false
```

Then recreate Directus:

```sh
docker compose -p afc-production up -d --force-recreate directus
```

Important: switching storage does **not** move existing files. Copy the
existing objects from the local volume to the bucket first, preserving their
file IDs/names, or old photo/receipt links will break. Rotate the S3 keys out
of any shell history and keep them in the host `.env` (mode 600).
