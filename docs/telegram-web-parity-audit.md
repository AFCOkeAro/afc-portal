# Telegram, web portal and member login parity audit

Audit date: 2027-01-01. Sources: `apps/web/utils/navigation.ts`,
`apps/web/server/utils/telegram-mini-sections.ts`,
`apps/web/server/utils/position-modules.ts`, `apps/web/pages/member/index.vue`.

## How Telegram receives modules

The Telegram dashboard has two tile sources:

1. **Native mini-app screens** — Attendance, Newcomers, AVS Weekly Report, Set
   coordinates, Quarterly Report, Leave, Feedback, Badge scanner, Sunday School,
   Youth Report/Coverage, church profile, organiser workspace, attendee access.
2. **Mirrored web portal tiles** — every `NAVIGATION` entry with
   `inSidebar !== false` is exposed automatically in Telegram under its web
   group, gated by the same permission pair as the web sidebar. Tapping it opens
   the portal page inside Telegram.

Member-only accounts receive only their configured positional modules,
department/group modules, organiser/attendee sections and event badge scanner.

## Group-by-group comparison

| Web group               | Mirrored to Telegram                                                                                                                                                               | Differences / notes                                                                                                                                                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard               | Query builder, Custom dashboards, Search, Notifications                                                                                                                            | Mirrored as `dashboard modules` when `people:read` is present.                                                                                                                                                                                     |
| Church Office           | Map, Calendar, Management, Workflows, Forms, Documents, Churches, Quarterly reports, Services, Worship templates, Workers                                                          | Mirrored in the Office section. Native Leave/Quarterly tiles exist. **Minutes, Marriage, Funerals, Transfers and Tasks** now also have direct mirrored Telegram tiles (Jan 2027 board decision) even though they stay hidden from the web sidebar. |
| Events                  | Programmes, Schedule, Event Drive                                                                                                                                                  | Mirrored in Events. Native Feedback tile and per-event organiser workspace cover registration, schedule, speakers, resources, budget, announcements and badge scanner.                                                                             |
| Reports                 | Attendance report, Programme reports, Annual reports, 2023–2026 comparison, new Church growth 2023–2026, Outreach & AVS reports, Attendance register, Weekly attendance, Blessings | Mirrored in the Reports portal section. Native Attendance/AVS capture screens are streamlined entry forms; full analytics/downloads use the mirrored report pages.                                                                                 |
| Sunday School / Worship | Sunday School, Weekly Teaching Roster, Teachers Conference, Kiosk                                                                                                                  | Mirrored; native Sunday School register/enrolment tile also exists.                                                                                                                                                                                |
| Finance                 | Finance, Weekly remittances, Submission chart, Expenses & cash controls, Monthly financial summary, Budgets, Chart of accounts, Allowances, Current formula, Event Finance         | Mirrored in the Finance portal section. Hidden legacy routes (`/finance/records`, `/finance/returns`, `/finance/summary`) and duplicate `/finance/account-codes` are intentionally not mirrored.                                                   |
| People                  | People dashboard                                                                                                                                                                   | Mirrored. People/household detail screens are reached from the People hub inside the embedded page.                                                                                                                                                |
| Welfare                 | Visitors, Celebrations, Welfare                                                                                                                                                    | Mirrored when the matching grants exist.                                                                                                                                                                                                           |
| Outreach & AVS          | AVS & Outreach                                                                                                                                                                     | Mirrored into the native AVS section. Native AVS Weekly Report and Set coordinates tiles sit beside it.                                                                                                                                            |
| Departments & Groups    | Departments & Groups                                                                                                                                                               | Staff see the mirrored hub. Members with department/group roles get one section per assigned department/group and module buttons.                                                                                                                  |
| Youth                   | All Youth sidebar modules + Campus modules                                                                                                                                         | Mirrored/native Youth Report and Coverage plus configured youth module links. Area/zone pastors do not receive Youth modules.                                                                                                                      |
| Admin                   | Automations, Approval Flow, Announcements, Templates, Communications, Hardening status, Tags, Data import, Roles and Permission, Role modules, Preview scope                       | Mirrored in the Admin portal section. Hidden routes `/communications/new`, `/communications/chains` and `/campaigns` now also appear as direct Telegram tiles (Jan 2027 board decision).                                                           |

## Known intentional differences

- Telegram native capture forms are intentionally smaller than the full portal
  workspace. The full portal page is still available through the mirrored tile.
- Telegram Quarterly Report now matches the web report content fields and
  supports up to **6 photo uploads** (JPEG/PNG/WebP/GIF/HEIC/AVIF, max 15 MB each),
  stored in the same S3-backed `church_quarterly_report` photo attachments as the
  web/public form.
- Hidden web sidebar routes are mirrored to Telegram only when intentionally
  listed in the Telegram allowlist: Minutes, Marriage, Funerals, Transfers and
  Tasks (Office) plus New communication, Communications workflows and Campaigns
  (Admin). Other hidden routes (Leave, legacy Finance redirects, duplicate
  Chart of accounts) stay out to avoid duplicate navigation and are reachable
  through their hub or native tile.
- Telegram quarterly and youth monthly report forms preload any existing
  report for the selected branch and period, show previously uploaded photos
  and allow editing, uploading and deleting photos up to 6 per report.
- There is no separate Telegram tile for `/finance/account-codes` because it is
  a legacy alias of Chart of accounts; both legacy Finance routes remain
  web-only redirects/bookmarks.

## Member login (web)

Before this audit, the member home page only showed:

- department/group workspaces from the member's department/group module grants;
- youth profile details;
- event registrations/open events and organiser workspace link.

The auth guard/API already allowed positional members to open granted staff
routes, but the member home page did not list them. It now calls
`/api/member/modules` and shows a **Your role modules** card with links for:

- Youth modules (dashboard, profiles, officers, purse, reports, candidate
  pipeline, exams, school leavers, POCs, admissions, checklists, higher
  education, corps, graduates, academic reports, digital skills, MINDShift,
  book club, campus forum, careers, coaching and campus modules);
- Outreach & AVS modules (dashboard, outreach list, secretaries, quarterly);
- Treasurer modules (dashboard, weekly remittances, monthly summary, expenses,
  budgets, chart of accounts, late approval, branch settings);
- Usher modules (weekly attendance, special programmes, attendance reports);
- Ministry reports;
- Management team modules (finance, reports, attendance, people, events,
  Sunday School).

Ordinary members with no positional role remain limited to member self-service
and event/organiser participation.
