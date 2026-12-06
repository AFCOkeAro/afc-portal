# Worker profile claim

Board directive 2026-12-05. A worker proves who they are with **surname +
date of birth**, and a role-holder approves manually.

## Why not OTP

No OTP channel is universal in this workforce:

- OTP via SMS is not an option (no SMS provider);
- not every worker has an email address;
- not every phone number is on WhatsApp.

So there is no code to wait for. Proof at intake is surname + DOB; proof
of identity is the manual review (the reviewer confirms the person in
church or by phone before approving).

## Flow

1. **Claim** (`/workers/claim`, public, rate-limited + honeypot).
   Surname (required), DOB (required), branch (required — it routes the
   claim to the right reviewers), phone/email (optional), headshot
   (optional). The route matches surname + DOB exactly against active
   people rows; a unique match is stored on the claim, anything else stays
   for the reviewer to resolve. A failed headshot upload never blocks the
   claim — the photo can be added later.
2. **Review** (`/workers/claims`, staff, branch-scoped; approve = branch
   admin and above, intake = desk-assisted too). The queue shows pending
   claims with live person candidates. Approve links the person, stores
   the headshot as the portrait when empty, and — when the worker has an
   email and no account — creates a member login plus a 60-minute
   set-password link (same HMAC token as the member reset flow). Without
   an email there is no login to create; the record is confirmed anyway.
   Reject records a reason.
3. **Headshot.** Part of the claim, optional at claim time, attachable
   later (re-submit while pending, or the reviewer attaches the file to
   the person). Guidance on the form: **plain background**, so it can be
   stripped to the portrait alone. JPEG/PNG/WebP, 5 MB cap.
4. **No re-queue.** A worker's data never shows up in the claim queue
   twice: a non-rejected claim already on file for the person is returned
   as-is, and a person who already has a login is pointed at sign-in /
   password reset instead of filing another row. After approval the
   worker signs in (set-password link, 60 minutes) and completes anything
   missing at `/member/profile` — the existing member self-service.

## Sheet register (read-only)

The master worker roster is a link-shared Google Sheet. The portal reads
it anonymously through the CSV export endpoint (no credentials — the
sheet is link-readable; the gviz JSON endpoint answers datacenter egress
with a consent page), caches rows for 10 minutes, and matches surname +
DOB exactly like the people table. A sheet match becomes the claim
source; approval imports the row into `people` first, then proceeds
exactly like a people match (headshot, login, no-requeue).

| Sheet column                                               | Portal field                                      | Notes                                                                            |
| ---------------------------------------------------------- | ------------------------------------------------- | -------------------------------------------------------------------------------- |
| SURNAME                                                    | `people.last_name`                                | match key (normalised)                                                           |
| FIRST NAME                                                 | `people.first_name`                               | required for import                                                              |
| OTHER NAME                                                 | `people.other_names`                              |                                                                                  |
| SEX                                                        | `people.gender`                                   | Male→male, Female→female                                                         |
| BRANCH                                                     | reviewer scope only                               | claim branch (dropdown) is authoritative                                         |
| BIRTHDATE                                                  | `people.date_of_birth`                            | match key; gviz `Date()` months are 0-based                                      |
| MARITAL                                                    | `people.marital_status`                           | single/married/widowed/divorced/separated                                        |
| PHONE                                                      | `people.phone`                                    | bare local → `+234…`; worker-supplied wins                                       |
| EMAIL                                                      | `people.email`                                    | kept only if valid; worker-supplied wins                                         |
| OCCUPATION                                                 | `people.occupation`                               |                                                                                  |
| HOME ADDRESS                                               | `people.address`                                  |                                                                                  |
| NEXT OF KIN / NOK PHONE                                    | review display only                               | no portal field                                                                  |
| Pastor…Altar Worker (years)                                | review display only                               | e.g. `Usher (2021)`                                                              |
| Ordained / Credentials / Retired / STATUS / BIRTHDAY / AGE | review display only                               | reference, not imported                                                          |
| WID                                                        | `worker_claims.sheet_wid` → `people.hq_worker_id` | HQ worker id, reserved join key for the future HQ integration; never hand-edited |

New people rows are stamped `membership_status/member_origin/person_type`
= member. If the sheet cannot be reached the claim still lands (people
match only) — the integration never blocks intake.

## HQ worker id (reserved join key)

The sheet's **WID** column is the headquarters portal's worker id. It is
stored as `worker_claims.sheet_wid` on the claim and copied to
`people.hq_worker_id` on a sheet-sourced approval (unique — a collision
fails loudly instead of linking the wrong record). Treat it as the
reserved join key for the future HQ integration: never edit it by hand,
never reuse it for anything else. The review card shows it next to the
register name.

## Write-back (optional, needs a service account)

With `GOOGLE_SHEETS_CLIENT_EMAIL` + `GOOGLE_SHEETS_PRIVATE_KEY` set, the
portal writes the claim outcome back into the register (columns AB:AC —
label them `PORTAL CLAIM` / `PORTAL UPDATED`): `PENDING <date>` on
creation, `APPROVED <date>` / `REJECTED <date>` on review, matched by WID
in column A. Without credentials everything still works exactly as
before — matching, review and approval are credential-free; only the
write is skipped (logged, never a 500).

Setup: Google Cloud Console → create a service account → Keys → JSON key;
share the register sheet with the service-account email (Editor); put the
client email + private key (`\n` newlines escaped) in the host `.env` as
`GOOGLE_SHEETS_CLIENT_EMAIL` / `GOOGLE_SHEETS_PRIVATE_KEY` and redeploy
(`compose.yml` already maps them). Spreadsheet/tab override via
`GOOGLE_SHEETS_SPREADSHEET_ID` / `GOOGLE_SHEETS_TAB_GID`; defaults are
the known register.

## Data

`worker_claims` (migration 0123): person (nullable FK), surname, DOB,
phone/email/branch (nullable contact, required branch), headshot_file
(Directus file id), status pending/approved/rejected, review note +
reviewer + timestamp, idempotency key (unique — retried submits return
the same row). No DELETE grant: a wrong approval is corrected by state,
never by deleting history.

Portal gates live in `role-matrix.ts` (`workerClaims`); review reads ride
the admin token after `requireCan` + branch scope (staff Directus policies
predate this collection — the team-notify precedent). Public writes ride
the server token.
