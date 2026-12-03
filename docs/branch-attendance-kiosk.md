# Branch attendance kiosk

A no-login form for a branch pastor to record Sunday or special-service
attendance. It is separate from event check-in: it writes the branch
`attendance_sessions` / `attendance_counts` rows and the `sunday_services`
header the Services report reads.

## Flow

1. The church office (or the Sunday reminder job) creates a code for one
   branch, one service date and one service type (`sunday` or `special`).
2. The pastor receives a WhatsApp message with the code and a link:
   `https://afc.afcokearo.org/attendance/record?code=...`.
3. The page shows only that branch, date and service. The pastor enters men,
   women, children, teens, youth and first-timers (male/female) and submits.
4. Submitting again corrects the same service; it does not create a second one.

## Security

- The database stores only the SHA-256 of the code (`branch_attendance_codes`).
  A database read cannot be replayed as a working link.
- The code is bound to one branch, one service date and one service type, and
  expires after 14 days.
- The public route exposes no branch list and no person data. A wrong or
  expired code answers 404.
- The page is in `PUBLIC_ROUTES` as `/attendance/record`; the rest of
  `/attendance` stays staff-only.

## Creating a code

In the portal: **Attendance → Branch attendance kiosk**. Pick branch, date and
service; the page shows the code and link. It tries the pastor's WhatsApp and
tells you when the template is still awaiting Meta approval, so you can copy
the link manually.

The reminder job also mints codes; they appear in the same table.

## Automatic reminders

`scripts/ops/afc-attendance-reminder.py` runs daily at 07:00 WAT from
`afc-attendance-reminder.timer` on the production host:

- **Sunday:** sends an invite with a code/link to every active branch.
- **Monday:** sends a reminder only to branches with no completed Sunday
  submission for the previous day.
- Other days: no-op.

The WhatsApp message uses the `branch_attendance_wa` template
(`afc_branch_attendance_v1`). It starts `pending_provider`; until Meta approves
it, the job emails the same link and code to the pastor/branch email instead of
dropping the reminder. Once approved, no code change is needed: the script
reads the approved row.

The pastor phone comes from `branches.pastor → people.phone`; the branch phone
is the fallback. Branches with neither phone nor email are skipped and logged
in the journal.

```sh
systemctl status afc-attendance-reminder.timer
journalctl -u afc-attendance-reminder.service -n 40
/usr/local/bin/afc-attendance-reminder.py --mode check
```
