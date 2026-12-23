# Restructure programme guide (Phases 1–4)

This guide records how the portal restructure fits together for staff,
administrators and the Telegram mini app.

## Phase 1 — navigation and role foundations

- Top-level hub navigation with section dashboards, visible Admissions and
  checklist links, and shared Reports/Schedule/Event Finance entry points.
- Role permission foundations: searchable collection editor, effective-access
  preview, temporary per-user permission exceptions (deny-wins), append-only
  role snapshots with audited restore/rollback, and shared role profiles.
- Finance chart foundation: shared account codes with area/super write access.

## Phase 2 — hub consolidation

- Office → Management tabbed workspace over tasks, transfers, leave, minutes,
  marriage and funerals; Office → Workers directory + Claims.
- People hub extras (Workers, Tags, Data import), Notifications centre,
  Church Profiles kind tabs, stricter CSV/XLSX `YYYY-MM-DD` date validation.
- Departments → Groups tabbed workspace, with collapsible hierarchy tree,
  leadership sync and member active/inactive controls.
- Account codes / chart of accounts CRUD workspace.

## Phase 3 — report and workflow additions

- Reports hub with dedicated Attendance and Programme reports, child
  dedications, Extended Sunday School and combined-class counts, plus
  Outreach & AVS quarterly narratives and branch comparison.
- Central Admin → Approval Flow inbox covering nine approval chains, worker
  claim candidate matching, inline decisions and audit history.
- Youth Campus Fellowship workspace: mentor/POC pairing, institution and
  campus matching reports, admission/year-on-campus columns and call-log
  check-ins.
- Event Drive links, organiser resource status/visibility, speaker display
  names and event finance actor stamps.

## Phase 4 — Telegram parity, guides and broader tests

- **Telegram parity:** the mini app's portal-module sections are generated
  from the same `NAVIGATION` data as the web sidebar. Entries hidden from the
  web sidebar (`inSidebar: false`, including legacy simplified finance routes)
  are now skipped in Telegram too, so removed modules never reappear there
  while newly added finance tabs mirror automatically.
- **Guides:** the finance workbook module has a dedicated operator guide
  (`docs/finance-module-guide.md`); this file summarises the restructure
  programme across all four phases.
- **Broader tests:** the real finance build adds DB suite 201 (chart, weekly
  payments, statements, budgets, legacy migration and rollback guard) and
  batch-80 contract tests covering formula configuration, quarter selection,
  route scoping and UI surfaces. Batch-81 contract tests pin the Telegram
  visibility parity and guide presence.

## Finance quick reference

Open `/finance` for Dashboard, Weekly remittances, Monthly statements,
Budgets and Chart of accounts. The module reads the board-ratified
`weca-2026-01` formula row, applies weekly remittance thresholds per month,
supports any combination of Q1–Q4 for budget review; budgets are captured per branch and zone/area views sum the branches under them, and preserves existing
confirmed simplified finance records in the statement archive.
