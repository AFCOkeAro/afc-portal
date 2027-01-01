# Growth digest, data quality and Telegram reporting updates (Jan 2027)

This note records the operational and user-facing changes delivered in the
January 2027 improvement batches so support and leadership users can find them.

## Telegram reporting

- **Quarterly reports** (`/telegram` → Quarterly Report) now preload any saved
  report for the selected branch and quarter, show previously uploaded photos
  with previews, and allow editing the report, adding up to 6 photos and
  removing saved photos.
- **Youth monthly reports** use the same preload/edit/photo flow as the web and
  public forms (up to 6 photos per report, stored in S3-backed Directus files
  under `youth_monthly_report` attachments).
- **Office and Communications tiles**: Minutes, Marriage, Funerals, Transfers,
  Tasks, New communication, Communications workflows and Campaigns are now
  direct Telegram tiles even though they remain hidden from the web sidebar.
  Other hidden web routes stay web-only.

## Church growth analytics

- **Branch yearly targets**: Finance/Reports admins can set yearly targets per
  branch for attendance, newcomers, blessings and special-programme attendance
  (`growth_targets`, migration 0316). The Church growth page shows actual vs
  target variance and achievement status, and the Excel/CSV workbook includes a
  Growth targets sheet.
- **Print / PDF**: the Church growth page has a Print / PDF button that opens a
  clean printable report at `/reports/church-growth-print`.
- **Growth digest**: a digest is sent to area, zone and branch leaders by
  Telegram and email. The host cron runs it Monday 06:00 UTC (07:00 Lagos) via
  `/usr/local/bin/afc-church-growth-digest-cron.sh` on the production host.
  Authorised Reports users can also send it on demand with **Send digest now**.
  Set `NUXT_GEOCODE_*` only for address geocoding; digest email delivery uses the
  existing `NUXT_SMTP_*` settings.
- Growth report results are cached for 5 minutes in-process and the cache is
  cleared immediately when a branch target is saved.

## Data quality and coordinates

- **Admin → Data quality** (`/admin/data-quality`) provides scoped tables for
  missing coordinates, missing contacts, possible duplicate people/households
  and incomplete member profiles, with search, filters, sorting, column
  visibility and CSV export.
- **Coordinate template**: `/api/coordinates/template.csv` provides the blank
  `kind,id,latitude,longitude` import template. The existing missing-coordinate
  CSV remains the pre-filled template for a branch.
- **Optional validated geocoding**: the Coordinate completion tool has a
  **Geocode address** button for records with an address. It calls
  `/api/coordinates/geocode` (OpenStreetMap Nominatim by default), validates the
  result is inside Nigeria and then saves it through the scoped coordinate
  endpoint. Configure `NUXT_GEOCODE_URL` / `NUXT_GEOCODE_USER_AGENT`, or set
  `NUXT_GEOCODE_DISABLED=1` to turn the feature off.

## Automated checks

- `pnpm test:web` runs the full web contract suite (Node 22
  `--experimental-strip-types --test tests/web/*.mjs`). CI now runs it in the
  **Web contract tests** job and the production image publish waits for it.
