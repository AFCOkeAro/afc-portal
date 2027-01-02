<script setup lang="ts">
import {
  COLLECTIONS,
  DEFAULT_UNIT_REPORT_FIELDS,
  EXPENSE_CATEGORIES,
  shouldListSession,
  renderMarkdownSafe,
  departmentalReturnFormSchema,
  EXPENSE_FUNDING_SOURCE_LABELS,
  expenseEditSchema,
  expenseFormSchema,
  PARTICIPANT_CATEGORIES,
  PARTICIPANT_CATEGORY_LABELS,
} from '@afc/shared'
import { ApiRequestError } from '~/composables/useApi'
import type {
  BranchSummary,
  BudgetRow,
  DepartmentalReturnRow,
  EventAllocationRow,
  EventDetail,
  EventIncomeRow,
  EventSettlementRow,
  EventRow,
  ExpenseRow,
  RegistrationRow,
} from '~/types/portal'

/**
 * Programme detail (AFC-649 §A–D, F; AFC-666 Tasks tab): hero with public
 * link + 7 tabs (Overview, Registrations, Check-in, Reports, Schedule,
 * Materials, Tasks) matching the reference screenshots.
 *
 * Data paths unchanged (GET /api/events/[id], rollups, check-in,
 * registrations, invites, visitors — all scope-filtered server-side).
 * Overview analytics are folded client-side from the already-loaded
 * scoped rows (rollups precedent: no summary tables, no new endpoint).
 * Tab is `?tab=` so each tab deep-links.
 */
definePageMeta({ middleware: 'staff' })

interface RegistrationRollups {
  registered: number
  confirmed: number
  attended: number
  expected: number
  collected: number
  outstanding: number
  byStatus: Record<string, number>
}

const TABS = [
  { id: 'overview', label: 'Overview', icon: 'i-lucide-layout-grid' },
  { id: 'registrations', label: 'Registrations', icon: 'i-lucide-users' },
  { id: 'invitations', label: 'Invitations', icon: 'i-lucide-mail-plus' },
  { id: 'organisers', label: 'Organisers', icon: 'i-lucide-shield-check' },
  { id: 'accommodation', label: 'Accommodation', icon: 'i-lucide-bed-double' },
  { id: 'checkin', label: 'Check-in', icon: 'i-lucide-scan-line' },
  { id: 'reports', label: 'Reports', icon: 'i-lucide-chart-column' },
  { id: 'schedule', label: 'Schedule', icon: 'i-lucide-calendar-days' },
  { id: 'announcements', label: 'Announcements', icon: 'i-lucide-megaphone' },
  { id: 'materials', label: 'Resources', icon: 'i-lucide-folder-open' },
  { id: 'drive', label: 'Event Drive', icon: 'i-lucide-folder-sync' },
  { id: 'flyer', label: 'Flyer', icon: 'i-lucide-image' },
  { id: 'planning', label: 'Planning', icon: 'i-lucide-notebook-pen' },
  { id: 'expenses', label: 'Expenses', icon: 'i-lucide-receipt' },
  { id: 'speakers', label: 'Speakers', icon: 'i-lucide-mic' },
] as const

type TabId = (typeof TABS)[number]['id']
const REPORT_SUBTABS = [
  'Dashboard',
  'Single report',
  'Unit reports',
  'Attendance',
  'Feedback',
  'Blessings',
  'Summary',
  'Testimonies',
] as const

const route = useRoute()
const router = useRouter()

/* Public kiosk/badge leaves are children of this staff-guarded route
   (AFC-1003): the child page brings layout 'public' and this parent must
   contribute neither layout nor staff chrome, so yield both when a child
   matches. Staff content below renders only for the bare route. */
const isChildRoute = computed(() => route.matched.length > 1)
const api = useApi()
const permissions = usePermissions()
const id = String(route.params.id)
const showEdit = ref(false)
const duplicating = ref(false)
const showBlessingForm = ref(false)
const showWalkinForm = ref(false)
const showGroupForm = ref(false)
const showComms = ref(false)
const showInviteGaps = ref(false)
const managingRegistration = ref<RegistrationRow | null>(null)
const sendingRegistration = ref<RegistrationRow | null>(null)
const showSendOpen = computed({
  get: () => sendingRegistration.value !== null,
  set: (open: boolean) => {
    if (!open) sendingRegistration.value = null
  },
})
const showManageOpen = computed({
  get: () => managingRegistration.value !== null,
  set: (open: boolean) => {
    if (!open) managingRegistration.value = null
  },
})
const savingStatus = ref(false)
const actionError = ref('')
const checkinTicket = ref('')
/** Operator confirms overnight need before any room is surfaced (Dec 2026). */
const checkinAccommodation = ref(false)
const checkinStation = ref('')
const checkinName = ref('')
const checkinMode = ref<'scan' | 'type'>('scan')
const checkinBadge = ref<{
  registrationId: string
  ticket: string
  name: string
  category: string
  branch: string
  team: string
  roomCode: string
  roomName: string
  at: string
} | null>(null)
const queueingBadge = ref(false)
const undoingDeskCheckin = ref(false)
const queueBadgeMessage = ref('')
const queueBadgeError = ref(false)
const checkinBadgeUrl = computed(() => {
  if (!checkinBadge.value) return undefined
  return {
    path: `/events/${id}/badge`,
    query: {
      ticket: checkinBadge.value.ticket,
      name: checkinBadge.value.name,
      event: event.value?.title ?? '',
      category: checkinBadge.value.category,
      branch: checkinBadge.value.branch,
      team: checkinBadge.value.team,
      room_code: checkinBadge.value.roomCode,
      room_name: checkinBadge.value.roomName,
      at: checkinBadge.value.at,
    },
  }
})
const checkinSession = ref('arrival')
/** Desk-only accommodation correction for an already checked-in attendee. */
const checkinAccommodationOverride = ref(false)
/** Registered desk check-ins appear in the return check immediately. */
const checkinRefreshTick = ref(0)
/* Kiosk picker width (migration 0137): which sessions the kiosk offers. */
const kioskScopeOptions = [
  { label: 'Today only', value: 'today' },
  { label: 'Today, else upcoming', value: 'today_or_upcoming' },
  { label: 'All upcoming sessions', value: 'all_upcoming' },
]
const kioskScope = ref('today_or_upcoming')
const kioskScopeSaving = ref(false)
const kioskScopeError = ref('')
async function saveKioskScope(value: string): Promise<void> {
  kioskScopeError.value = ''
  if (value !== 'today' && value !== 'today_or_upcoming' && value !== 'all_upcoming')
    return
  kioskScopeSaving.value = true
  try {
    await api.patch(`/api/events/${id}/kiosk-session-scope`, {
      kiosk_session_scope: value,
    })
    if (event.value) {
      ;(event.value as unknown as { kiosk_session_scope?: string }).kiosk_session_scope =
        value
    }
  } catch (e) {
    kioskScopeError.value =
      e instanceof Error ? e.message : 'Could not save the kiosk scope.'
  } finally {
    kioskScopeSaving.value = false
  }
}
const checkinSessions = ref<
  Array<{
    id: string
    session_name: string
    session_date: string
    session_type: string
    public_visible: boolean
    requires_checkout: boolean
    start_time: string | null
    end_time: string | null
    summary: string | null
    headcount_total: number | null
  }>
>([])

/* Series report: a parent series has no attendance of its own. Each
   occurrence owns its sessions and registrations, so the roll-up loads both
   per occurrence and sums them. This is the only place the series parent
   reports attendance; the single-event Summary stays unchanged. */
interface SeriesReportRow {
  id: string
  title: string
  start_at: string
  status: string
  registered: number
  confirmed: number
  attended: number
  sessions: Array<{
    id: string
    session_name: string
    session_date: string
    summary: string | null
    headcount_total: number | null
  }>
}
const seriesReportRows = ref<SeriesReportRow[]>([])
const seriesReportLoading = ref(false)
const seriesReportError = ref('')
const seriesReportLoaded = ref(false)

async function loadSeriesReport(): Promise<void> {
  if (!event.value?.is_series || seriesReportLoading.value) return
  seriesReportLoading.value = true
  seriesReportError.value = ''
  try {
    if (seriesOccurrences.value.length === 0) await loadSeriesOccurrences()
    const rows = await Promise.all(
      seriesOccurrences.value.map(async (occurrence: EventRow) => {
        const [rollups, sessions] = await Promise.all([
          api
            .get<{ data: { registered: number; confirmed: number; attended: number } }>(
              `/api/events/${occurrence.id}/rollups`,
            )
            .catch(() => ({ data: { registered: 0, confirmed: 0, attended: 0 } })),
          api
            .get<{
              data: Array<{
                id: string
                session_name: string
                session_date: string
                summary: string | null
                headcount_total: number | null
              }>
            }>(`/api/events/${occurrence.id}/sessions`)
            .catch(() => ({ data: [] })),
        ])
        return {
          id: occurrence.id,
          title: occurrence.title,
          start_at: occurrence.start_at,
          status: occurrence.status,
          registered: rollups.data.registered ?? 0,
          confirmed: rollups.data.confirmed ?? 0,
          attended: rollups.data.attended ?? 0,
          sessions: sessions.data ?? [],
        } satisfies SeriesReportRow
      }),
    )
    seriesReportRows.value = rows.sort((a: SeriesReportRow, b: SeriesReportRow) =>
      String(a.start_at).localeCompare(String(b.start_at)),
    )
    seriesReportLoaded.value = true
  } catch (cause) {
    seriesReportError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not load the series report.'
  } finally {
    seriesReportLoading.value = false
  }
}

function seriesSessionCount(row: SeriesReportRow): number {
  return row.sessions.filter(
    (session: SeriesReportRow['sessions'][number]) =>
      String(session.summary ?? '').trim() !== '',
  ).length
}

const seriesReportTotals = computed(() => {
  const totals = { registered: 0, confirmed: 0, attended: 0, summaries: 0 }
  for (const row of seriesReportRows.value) {
    totals.registered += row.registered
    totals.confirmed += row.confirmed
    totals.attended += row.attended
    totals.summaries += row.sessions.filter(
      (session: SeriesReportRow['sessions'][number]) =>
        String(session.summary ?? '').trim(),
    ).length
  }
  return totals
})

const seriesReportText = computed(() =>
  [
    `${String(event.value?.title ?? 'Series')} — series report`,
    `Occurrences: ${seriesReportRows.value.length} · registered ${seriesReportTotals.value.registered} · confirmed ${seriesReportTotals.value.confirmed} · attended ${seriesReportTotals.value.attended}`,
    '',
    ...seriesReportRows.value.map((row: SeriesReportRow) => {
      const sessionLines = row.sessions.map(
        (session: SeriesReportRow['sessions'][number]) => {
          const attendance =
            session.headcount_total === null || session.headcount_total === undefined
              ? ''
              : ` — attendance ${session.headcount_total}`
          return `  ${session.session_name || 'Session'} · ${formatDay(session.session_date)}${attendance}\n  ${session.summary?.trim() || 'No summary recorded yet.'}`
        },
      )
      return [
        `${row.title} · ${formatDay(row.start_at)}`,
        `Registered ${row.registered} · confirmed ${row.confirmed} · attended ${row.attended}`,
        ...(sessionLines.length > 0 ? sessionLines : ['  No sessions recorded.']),
      ].join('\n')
    }),
  ].join('\n\n'),
)

async function copySeriesReport(): Promise<void> {
  try {
    await navigator.clipboard.writeText(seriesReportText.value)
  } catch {
    /* The report is visible; the user can select it. */
  }
}

function printSeriesReport(): void {
  const win = window.open('', '_blank', 'width=900,height=700')
  if (!win) return
  win.document.write(
    `<!doctype html><html><head><title>${escapeReportHtml(
      String(event.value?.title ?? 'Series'),
    )} — series report</title><style>body{font-family:Arial,sans-serif;color:#111;margin:36px;line-height:1.55}h1{font-size:22px}h2{font-size:16px;margin:18px 0 4px}.meta{color:#555;font-size:12px;margin:0 0 6px}p{margin:0}</style></head><body><h1>${escapeReportHtml(
      String(event.value?.title ?? 'Series'),
    )}</h1><p class="meta">Occurrences: ${seriesReportRows.value.length} · registered ${seriesReportTotals.value.registered} · confirmed ${seriesReportTotals.value.confirmed} · attended ${seriesReportTotals.value.attended}</p>${seriesReportRows.value
      .map((row: SeriesReportRow) => {
        const sessions = row.sessions
          .map(
            (session: SeriesReportRow['sessions'][number]) =>
              `<p class="meta">${escapeReportHtml(`${session.session_name || 'Session'} · ${formatDay(session.session_date)}`)}${session.headcount_total === null || session.headcount_total === undefined ? '' : ` — attendance ${session.headcount_total}`}</p><p>${escapeReportHtml(session.summary?.trim() || 'No summary recorded yet.').replace(/\n/g, '<br>')}</p>`,
          )
          .join('')
        return `<section><h2>${escapeReportHtml(row.title)} · ${escapeReportHtml(formatDay(row.start_at))}</h2><p class="meta">Registered ${row.registered} · confirmed ${row.confirmed} · attended ${row.attended}</p>${sessions || '<p>No sessions recorded.</p>'}</section>`
      })
      .join('')}</body></html>`,
  )
  win.document.close()
  win.focus()
  win.print()
}

/* ---------- Unit reports (0174): per-day area/zone/branch reporting ---------- */
interface UnitReportRow {
  id: string
  day: string
  level: 'area' | 'zone' | 'branch' | 'department'
  unit_id: string | null
  unit_key: string
  unit_label: string
  attendance: number
  blessings: number
  newcomers: number
  answers: Record<string, unknown> | null
}
interface UnitFieldDef {
  key: string
  label: string
  type: 'text' | 'textarea' | 'radio' | 'checkbox' | 'stars'
  options?: string[]
  required?: boolean
}
const unitReportDay = ref(new Date().toISOString().slice(0, 10))
const unitReportLevel = ref<'area' | 'zone' | 'branch' | 'department'>('branch')
const unitReportLevels = computed<Array<'area' | 'zone' | 'branch' | 'department'>>(() =>
  isSingleLocationEvent.value
    ? ['area', 'zone', 'department']
    : ['area', 'zone', 'branch', 'department'],
)
const unitReports = ref<UnitReportRow[]>([])
const unitZones = ref<Array<{ id: string; name: string }>>([])
const unitDepartments = ref<Array<{ id: string; name: string }>>([])
const unitReportPending = ref(false)
const unitReportError = ref('')
const showUnitReportForm = ref(false)
const unitReportForm = ref({
  unitId: '' as string,
  unitLabel: '',
  attendance: '',
  blessings: '',
  newcomers: '',
  answers: {} as Record<string, unknown>,
})
const unitReportSaving = ref(false)
const unitReportNotice = ref('')
const reportFieldDefs = ref<UnitFieldDef[]>([])
const reportFieldsSaving = ref(false)
const reportFieldsError = ref('')
const reportFieldsSaved = ref(false)

const eventDays = computed(() => {
  const days: string[] = []
  const start = event.value?.start_at ? String(event.value.start_at).slice(0, 10) : ''
  const end = event.value?.end_at ? String(event.value.end_at).slice(0, 10) : start
  if (/^\d{4}-\d{2}-\d{2}$/.test(start)) {
    let cursor = start
    for (let i = 0; i < 31; i++) {
      days.push(cursor)
      if (cursor >= end) break
      const d = new Date(`${cursor}T12:00:00Z`)
      d.setUTCDate(d.getUTCDate() + 1)
      cursor = d.toISOString().slice(0, 10)
    }
  }
  if (!days.includes(unitReportDay.value) && unitReportDay.value) {
    days.push(unitReportDay.value)
    days.sort()
  }
  return days
})

const unitReportUnits = computed<Array<{ id: string | null; label: string }>>(() => {
  if (unitReportLevel.value === 'area') return [{ id: null, label: 'Area' }]
  if (unitReportLevel.value === 'zone') {
    return unitZones.value.map((z: { id: string; name: string }) => ({
      id: String(z.id),
      label: z.name,
    }))
  }
  if (unitReportLevel.value === 'department') {
    return unitDepartments.value.map((d: { id: string; name: string }) => ({
      id: String(d.id),
      label: d.name,
    }))
  }
  return (branches.data.value ?? []).map((b: BranchSummary) => ({
    id: String(b.id),
    label: b.name,
  }))
})

const unitReportByKey = computed(() => {
  const map = new Map<string, UnitReportRow>()
  for (const row of unitReports.value) map.set(row.unit_key, row)
  return map
})

const unitCoverage = computed(() => {
  const reported = unitReportUnits.value.filter(
    (u: { id: string | null; label: string }) =>
      unitReportByKey.value.has(u.id ?? unitReportLevel.value),
  ).length
  return {
    reported,
    total: unitReportUnits.value.length,
    attendance: unitReports.value.reduce(
      (sum: number, r: UnitReportRow) => sum + Number(r.attendance ?? 0),
      0,
    ),
    blessings: unitReports.value.reduce(
      (sum: number, r: UnitReportRow) => sum + Number(r.blessings ?? 0),
      0,
    ),
    newcomers: unitReports.value.reduce(
      (sum: number, r: UnitReportRow) => sum + Number(r.newcomers ?? 0),
      0,
    ),
  }
})

async function loadUnitReports(): Promise<void> {
  unitReportPending.value = true
  unitReportError.value = ''
  try {
    if (unitZones.value.length === 0) {
      const zonesRes = await api
        .get<Array<{ id: string; name: string }>>('/api/zones')
        .catch(() => [])
      unitZones.value = Array.isArray(zonesRes) ? zonesRes : []
    }
    if (unitReportLevel.value === 'department' && unitDepartments.value.length === 0) {
      const depsRes = await api
        .get<{ data: Array<{ id: string; name: string }> }>('/api/departments', {
          query: { limit: 200, status: 'active' },
        })
        .catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
      unitDepartments.value = Array.isArray(depsRes.data) ? depsRes.data : []
    }
    const res = await api.get<{ data: UnitReportRow[] }>(
      `/api/events/${id}/unit-reports?day=${unitReportDay.value}`,
    )
    unitReports.value = (res.data ?? []).filter((r) => r.level === unitReportLevel.value)
    const defs = (event.value as { report_fields?: unknown } | null)?.report_fields
    reportFieldDefs.value =
      Array.isArray(defs) && defs.length > 0
        ? (defs as UnitFieldDef[])
        : DEFAULT_UNIT_REPORT_FIELDS.map((field) => ({ ...field }))
  } catch (cause) {
    unitReportError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not load unit reports.'
    unitReports.value = []
  } finally {
    unitReportPending.value = false
  }
}

watch([unitReportDay, unitReportLevel], () => {
  if (tab.value === 'reports' && reportSubtab.value === 'Unit reports') {
    void loadUnitReports()
  }
})

function openUnitReport(unit: { id: string | null; label: string }): void {
  const existing = unitReportByKey.value.get(unit.id ?? unitReportLevel.value)
  unitReportForm.value = {
    unitId: unit.id ?? '',
    unitLabel: existing?.unit_label ?? unit.label,
    attendance: existing ? String(existing.attendance) : '',
    blessings: existing ? String(existing.blessings) : '',
    newcomers: existing ? String(existing.newcomers) : '',
    answers: existing?.answers ? { ...existing.answers } : {},
  }
  unitReportNotice.value = ''
  showUnitReportForm.value = true
}

function toggleUnitMulti(key: string, option: string): void {
  const current = Array.isArray(unitReportForm.value.answers[key])
    ? (unitReportForm.value.answers[key] as string[])
    : []
  unitReportForm.value.answers[key] = current.includes(option)
    ? current.filter((o) => o !== option)
    : [...current, option]
}

async function submitUnitReport(): Promise<void> {
  unitReportSaving.value = true
  unitReportError.value = ''
  try {
    await api.post(`/api/events/${id}/unit-reports`, {
      day: unitReportDay.value,
      level: unitReportLevel.value,
      ...(unitReportForm.value.unitId ? { unit_id: unitReportForm.value.unitId } : {}),
      unit_label: unitReportForm.value.unitLabel,
      attendance: Number(unitReportForm.value.attendance || 0),
      blessings: Number(unitReportForm.value.blessings || 0),
      newcomers: Number(unitReportForm.value.newcomers || 0),
      answers: unitReportForm.value.answers,
    })
    unitReportNotice.value = 'Report saved.'
    showUnitReportForm.value = false
    await loadUnitReports()
  } catch (cause) {
    unitReportError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not save that report.'
  } finally {
    unitReportSaving.value = false
  }
}

function addReportField(): void {
  reportFieldDefs.value.push({
    key: `f${reportFieldDefs.value.length + 1}`,
    label: '',
    type: 'text',
    required: false,
  })
}

function loadUnitReportTemplate(): void {
  reportFieldDefs.value = DEFAULT_UNIT_REPORT_FIELDS.map((field) => ({ ...field }))
  reportFieldsSaved.value = false
  reportFieldsError.value = ''
}

async function saveReportFields(): Promise<void> {
  reportFieldsSaving.value = true
  reportFieldsError.value = ''
  reportFieldsSaved.value = false
  try {
    await api.patch(`/api/events/${id}/report-fields`, {
      report_fields: reportFieldDefs.value.map((f: UnitFieldDef, i: number) => ({
        ...f,
        key: f.key.trim() || `f${i + 1}`,
        options:
          f.type === 'radio' || f.type === 'checkbox'
            ? (f.options ?? []).filter((o: string) => o.trim() !== '')
            : undefined,
      })),
    })
    reportFieldsSaved.value = true
  } catch (cause) {
    reportFieldsError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not save the report fields.'
  } finally {
    reportFieldsSaving.value = false
  }
}

const summarySessions = computed(() =>
  [...checkinSessions.value].sort((a, b) =>
    `${a.session_date} ${a.session_name}`.localeCompare(
      `${b.session_date} ${b.session_name}`,
    ),
  ),
)
const generalSummary = computed(() =>
  summarySessions.value
    .map((session: (typeof checkinSessions.value)[number]) => {
      const heading = `${session.session_name || 'Session'} · ${formatDay(session.session_date)}`
      const attendance =
        session.headcount_total === null || session.headcount_total === undefined
          ? ''
          : `Attendance: ${session.headcount_total}\n`
      return `${heading}\n${attendance}${session.summary?.trim() || 'No summary recorded yet.'}`
    })
    .join('\n\n'),
)

const visibleCheckinSessions = computed(() => {
  const now = new Date()
  const settings = event.value ?? {}
  return checkinSessions.value.filter((session: (typeof checkinSessions.value)[number]) =>
    shouldListSession(
      settings,
      {
        session_date: session.session_date,
        start_time: session.start_time,
        end_time: session.end_time,
        requires_checkout: session.requires_checkout === true,
      },
      now,
    ),
  )
})

const checkinSessionOptions = computed(() => [
  { label: 'Arrival (accreditation)', value: 'arrival' },
  ...visibleCheckinSessions.value.map(
    (session: {
      id: string
      session_name: string
      session_date: string
      session_type: string
    }) => ({
      label: `${session.session_name} · ${formatDay(session.session_date)}`,
      value: session.id,
    }),
  ),
])

const selectedCheckinSession = computed(
  () =>
    checkinSessions.value.find(
      (session: { id: string }) => String(session.id) === checkinSession.value,
    ) ?? null,
)
const checkinRequiresCheckout = computed(
  () => selectedCheckinSession.value?.requires_checkout === true,
)

interface ReturnCheckData {
  session: { id: string; name: string; requires_checkout: boolean }
  checked_in: number
  checked_out: number
  not_returned: Array<{
    id: string
    name: string
    ticket_code: string | null
    phone: string | null
    checked_in_at?: string | null
    session_checked_in_at?: string | null
  }>
  returned: Array<{
    id: string
    name: string
    ticket_code: string | null
    checked_in_at: string | null
    session_checked_in_at: string | null
    checked_out_at: string | null
    recorded_by: string | null
    rapid_movement: boolean
  }>
  activity: Array<{
    id: string
    registration: string | null
    name: string
    ticket_code: string | null
    action: string
    occurred_at: string | null
    recorded_by: string | null
    source: string
    suspicious: boolean
  }>
  suspicious_count: number
}
const returnCheck = ref<ReturnCheckData | null>(null)
const returnCheckLoading = ref(false)
const returnCheckTicket = ref('')
const returnCheckSaving = ref(false)
const returnCheckMessage = ref('')
const returnCheckError = ref(false)

const RETURN_ACTION_LABELS: Record<string, string> = {
  check_in: 'Session check-in',
  check_in_duplicate: 'Already in session (repeat scan)',
  check_out: 'Return recorded',
  check_out_duplicate: 'Return repeated',
  check_in_after_checkout: 'Checked in again after return',
}

function returnActionLabel(action: string): string {
  return RETURN_ACTION_LABELS[action] ?? action.replace(/_/g, ' ')
}

function formatCheckTime(value: string | null | undefined): string {
  if (!value) return 'time not recorded'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

async function loadReturnCheck(): Promise<void> {
  if (!checkinRequiresCheckout.value) {
    returnCheck.value = null
    return
  }
  returnCheckLoading.value = true
  returnCheckError.value = false
  try {
    const response = await api.get<{ data: ReturnCheckData }>(
      `/api/events/${id}/checkouts`,
      { query: { session: checkinSession.value } },
    )
    returnCheck.value = response.data
  } catch (cause) {
    returnCheck.value = null
    returnCheckError.value = true
    returnCheckMessage.value =
      (cause as { message?: string }).message ?? 'Could not load the return check.'
  } finally {
    returnCheckLoading.value = false
  }
}

async function submitReturnCheck(person?: {
  id: string
  name?: string
  ticket_code?: string | null
}): Promise<void> {
  const ticket = returnCheckTicket.value.trim()
  const payload = person
    ? { registration_id: person.id }
    : ticket !== ''
      ? { ticket_code: ticket }
      : null
  if (!payload) return
  returnCheckSaving.value = true
  returnCheckMessage.value = ''
  try {
    const response = await api.post<{
      data?: { already?: boolean; checked_out_at?: string | null }
    }>(`/api/events/${id}/checkout`, {
      session: checkinSession.value,
      ...payload,
    })
    const stamp = response.data?.checked_out_at ?? new Date().toISOString()
    const who = person?.name ? `${person.name} — ` : ''
    returnCheckMessage.value = response.data?.already
      ? `${who}already marked returned at ${formatCheckTime(response.data.checked_out_at)}.`
      : `${who}return recorded at ${formatCheckTime(stamp)}.`
    returnCheckTicket.value = ''
    returnCheckError.value = false
    await loadReturnCheck()
  } catch (cause) {
    returnCheckError.value = true
    returnCheckMessage.value =
      (cause as { message?: string }).message ?? 'Could not record the return.'
  } finally {
    returnCheckSaving.value = false
  }
}

watch([checkinSession, checkinRefreshTick], () => {
  void loadReturnCheck()
})

async function loadCheckinSessions(): Promise<void> {
  try {
    const response = await api.get<{ data: typeof checkinSessions.value }>(
      `/api/events/${id}/sessions`,
    )
    checkinSessions.value = response.data ?? []
  } catch {
    checkinSessions.value = []
  }
}

const checkingIn = ref(false)
const checkinMessage = ref('')
const checkinIsError = ref(false)
/** People checked in on this device, this session (client-side only). */
const deviceCheckins = ref<Array<{ name: string; at: string }>>([])

/**
 * Camera QR scanning for check-in. Uses the browser's native BarcodeDetector
 * (Chrome/Edge/Android). Browsers without it keep the manual ticket-code entry
 * and get a plain explanation instead of a dead black square.
 */
const scannerVideo = ref<HTMLVideoElement | null>(null)
const scannerActive = ref(false)
const scannerError = ref('')
let scannerStream: MediaStream | null = null
let scannerTimer: ReturnType<typeof setTimeout> | null = null

function extractTicketCode(raw: string): string {
  const text = raw.trim()
  const urlMatch =
    text.match(/\/tickets\/qr\/([^/?#]+)/i) ??
    text.match(/\/api\/tickets\/qr\/([^/?#]+)/i)
  if (urlMatch?.[1]) return decodeURIComponent(urlMatch[1])
  return /^[A-Za-z0-9-]{4,64}$/.test(text) ? text : ''
}

function stopScanner(): void {
  scannerActive.value = false
  if (scannerTimer !== null) {
    clearTimeout(scannerTimer)
    scannerTimer = null
  }
  if (scannerStream) {
    for (const track of scannerStream.getTracks()) track.stop()
    scannerStream = null
  }
  if (scannerVideo.value) scannerVideo.value.srcObject = null
}

type JsQrDecoder = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
) => { data: string } | null

async function startScanner(): Promise<void> {
  scannerError.value = ''
  const Detector = (
    window as unknown as {
      BarcodeDetector?: new (o: { formats: string[] }) => {
        detect: (v: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>
      }
    }
  ).BarcodeDetector
  if (!navigator.mediaDevices?.getUserMedia) {
    scannerError.value = 'No camera is available. Type the ticket code below instead.'
    return
  }
  // Chrome/Edge/Android expose a native decoder; Safari and Firefox do not.
  // Fall back to the bundled jsQR decoder so a phone camera works everywhere,
  // not just on the browser that happens to implement BarcodeDetector.
  let jsQr: JsQrDecoder | null = null
  if (!Detector) {
    try {
      const module = await import('jsqr')
      jsQr = (module.default ?? module) as unknown as JsQrDecoder
    } catch {
      scannerError.value =
        'This browser cannot scan QR codes. Type the ticket code below instead.'
      return
    }
  }
  try {
    scannerStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
    })
    // The <video> only exists once `scannerActive` is true, so flip it and
    // wait for Vue to render before attaching the stream.
    scannerActive.value = true
    await nextTick()
    const video = scannerVideo.value
    if (!video) {
      stopScanner()
      return
    }
    video.srcObject = scannerStream
    await video.play()
    const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { willReadFrequently: true })
    const tick = async (): Promise<void> => {
      if (!scannerActive.value) return
      const frame = scannerVideo.value
      if (frame && frame.readyState >= 2 && frame.videoWidth > 0) {
        try {
          let raw = ''
          if (detector) {
            const codes = await detector.detect(frame)
            raw = codes.map((c) => c.rawValue).find((value) => value !== '') ?? ''
          } else if (jsQr && context) {
            canvas.width = frame.videoWidth
            canvas.height = frame.videoHeight
            context.drawImage(frame, 0, 0, canvas.width, canvas.height)
            const image = context.getImageData(0, 0, canvas.width, canvas.height)
            raw = jsQr(image.data, image.width, image.height)?.data ?? ''
          }
          const code = extractTicketCode(raw)
          if (code) {
            stopScanner()
            checkinTicket.value = code
            await checkIn()
            return
          }
        } catch {
          // A frame the decoder cannot read is normal; keep scanning.
        }
      }
      scannerTimer = setTimeout(tick, 250)
    }
    void tick()
  } catch {
    scannerError.value =
      'Camera access was blocked or unavailable. Type the ticket code below instead.'
    stopScanner()
  }
}

watch(checkinMode, (mode: 'scan' | 'type') => {
  if (mode !== 'scan') stopScanner()
})
onBeforeUnmount(stopScanner)

interface HandoutItem {
  id: string
  title: string
  kind: string
  source_type: string
  url: string | null
  file_id: string | null
  session_id: string | null
  session_name: string | null
}

const handouts = ref<HandoutItem[]>([])
const handoutsPending = ref(false)

async function loadHandouts(): Promise<void> {
  handoutsPending.value = true
  try {
    const res = await api.get<{ data: HandoutItem[] }>(`/api/events/${id}/resources`)
    handouts.value = (res.data ?? []).filter(
      (row) => row.session_id !== null && row.session_id !== '',
    )
  } catch {
    handouts.value = []
  } finally {
    handoutsPending.value = false
  }
}

function handoutHref(item: HandoutItem): string {
  if (item.source_type === 'link' && item.url) return item.url
  if (item.source_type === 'upload' && item.file_id)
    return `/api/events/${id}/resources/file?file=${item.file_id}`
  return '#'
}

const rollups = ref<RegistrationRollups | null>(null)
const reportSubtab = ref<(typeof REPORT_SUBTABS)[number]>('Dashboard')

/* Overview reach card (moved from Reports): invitations per channel and
 * flyer generations for this programme, both scope-filtered server-side. */
interface InviteStats {
  total: number
  whatsapp: number
  sms: number
  auto: number
  flyers: number
}
const inviteStats = ref<InviteStats>({
  total: 0,
  whatsapp: 0,
  sms: 0,
  auto: 0,
  flyers: 0,
})
async function loadInviteStats(): Promise<void> {
  try {
    const response = await api.get<{ data: InviteStats }>(
      `/api/events/${id}/invite-stats`,
    )
    inviteStats.value = response.data
  } catch {
    // Reach is a convenience panel; a failed read leaves the zeros.
  }
}

/* Registrations tab state (AFC-649 §C): filter bar + bulk select. */
const regSearch = ref('')
const regStatuses = ref<string[]>([])
const regCheckins = ref<string[]>([])
const regBranches = ref<string[]>([])
const regAgeGroups = ref<string[]>([])
const regCategories = ref<string[]>([])
const regSort = ref('newest')
const regSortKey = ref('created_at')
const regSortDir = ref<'asc' | 'desc'>('desc')

watch(regSort, (value: string) => {
  if (value === 'name') {
    regSortKey.value = 'person_name'
    regSortDir.value = 'asc'
  } else if (value === 'oldest') {
    regSortKey.value = 'created_at'
    regSortDir.value = 'asc'
  } else {
    regSortKey.value = 'created_at'
    regSortDir.value = 'desc'
  }
})

function toggleRegSort(key: string): void {
  if (regSortKey.value === key) {
    regSortDir.value = regSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    regSortKey.value = key
    regSortDir.value = 'asc'
  }
}

function registrationSortValue(row: RegistrationRow, key: string): string | number {
  switch (key) {
    case 'ticket_code':
      return row.ticket_code ?? ''
    case 'person_name':
      return row.person_name ?? ''
    case 'phone':
      return row.phone ?? ''
    case 'branch':
      return branchNameOf.value(row.branch) ?? ''
    case 'participant_category':
      return row.participant_category ?? 'participant'
    case 'registration_status':
      return row.registration_status ?? ''
    default:
      return row.created_at ?? ''
  }
}
const selectedRegs = ref<Set<string>>(new Set())

/* Expenses tab (AFC-801): hidden without the grant. */
/* AFC-924: gates stay above `tab` — the immediate watcher evaluates `tab`
 * during setup and `tab` reads `shownTabs`, so a gate declared below would
 * sit in TDZ and 500 the page (AFC-925). Deps here are top-level only. */
const canExpenses = computed(() => permissions.can(COLLECTIONS.eventExpenses, 'read'))
/* Speakers tab (AFC-843): bookings, hidden without the grant. */
const canSpeakers = computed(() => permissions.can(COLLECTIONS.eventSpeakers, 'read'))

/* Devices registry (AFC-985 Phase 2, merged into the Check-in tab on owner
 * request): the kiosk/scanner registry. Every self-service check-in names
 * its device; a volunteer sees the live devices but cannot enroll or retire
 * one. */
type DeviceKind = 'kiosk' | 'station' | 'scanner'
type DeviceScope = 'event' | 'branch'
interface EventDeviceRow {
  id: string
  event: string
  branch: string | null
  label: string
  kind: DeviceKind
  scope: DeviceScope
  status: 'pending' | 'active' | 'retired' | 'archived'
  /** False makes the tablet staff-only: the device credential alone cannot check in. */
  open_access: boolean
  credential_issued_at: string | null
  last_seen_at: string | null
  created_at: string
  retired_at: string | null
  pairing_expires_at: string | null
  paired_at: string | null
}
const canDevices = computed(() => permissions.can(COLLECTIONS.eventDevices, 'read'))
const canManageDevices = computed(() =>
  permissions.can(COLLECTIONS.eventDevices, 'create'),
)
const seriesOccurrences = ref<EventRow[]>([])
const seriesLoading = ref(false)

const devices = ref<EventDeviceRow[]>([])
const devicesLoading = ref(false)
const deviceError = ref('')
const deviceNotice = ref('')
const showDeviceForm = ref(false)
const showDeviceAdvanced = ref(false)
const deviceSaving = ref(false)
const deviceFieldError = ref('')
const deviceForm = reactive<{
  label: string
  kind: DeviceKind
  scope: DeviceScope
  openAccess: boolean
}>({
  label: '',
  kind: 'kiosk',
  scope: 'event',
  openAccess: true,
})
const deviceKindOptions = [
  { label: 'Kiosk — self check-in', value: 'kiosk' },
  { label: 'Scanner — self check-in', value: 'scanner' },
  { label: 'Station — staff sign-in', value: 'station' },
]
const deviceScopeOptions = [
  { label: 'This event only', value: 'event' },
  { label: 'Branch — any event', value: 'branch' },
]
const showDevicePairing = ref(false)
const devicePairing = ref<{
  label: string
  code: string
  path: string
  qrSvg: string
  expiresAt: string | null
} | null>(null)
const devicePairingCopied = ref(false)
const devicePairingCodeCopied = ref(false)
const deviceToRetire = ref<EventDeviceRow | null>(null)
const deviceRetiring = ref(false)
const deviceReenrolling = ref<string | null>(null)
const devicePairingFor = ref<string | null>(null)
const deviceArchiving = ref<string | null>(null)
const deviceAccessSaving = ref<string | null>(null)
const showArchivedDevices = ref(false)

/**
 * Archived rows are out of sight but not deleted: the check-in audit keeps
 * the device label, so no hard delete exists. Retire first, archive after.
 */
const visibleDevices = computed(() =>
  showArchivedDevices.value
    ? devices.value
    : devices.value.filter((row: EventDeviceRow) => row.status !== 'archived'),
)

/**
 * Devices enrolled one-tap carry a numbered placeholder until the portal user
 * names them after pairing. The banner below points at Rename on the row.
 */
const unnamedActiveDevices = computed(() =>
  devices.value.filter(
    (row: EventDeviceRow) => row.status === 'active' && /^unnamed kiosk/i.test(row.label),
  ),
)

const activeDeviceCount = computed(
  () => devices.value.filter((row: EventDeviceRow) => row.status === 'active').length,
)
const pendingDeviceCount = computed(
  () => devices.value.filter((row: EventDeviceRow) => row.status === 'pending').length,
)
const retiredDeviceCount = computed(
  () => devices.value.filter((row: EventDeviceRow) => row.status === 'retired').length,
)
const activeStations = computed(() =>
  devices.value.filter(
    (row: EventDeviceRow) => row.kind === 'station' && row.status === 'active',
  ),
)
const stationOptions = computed(() => [
  { label: 'No station', value: '' },
  ...activeStations.value.map((row: EventDeviceRow) => ({
    label: row.label,
    value: row.id,
  })),
])
const devicePairingUrl = computed(() => {
  if (!devicePairing.value) return ''
  const origin = typeof window === 'undefined' ? '' : window.location.origin
  return `${origin}${devicePairing.value.path}`
})
const devicePairingImage = computed(() =>
  devicePairing.value?.qrSvg
    ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(devicePairing.value.qrSvg)}`
    : '',
)

function formatDeviceWhen(value: string | null): string {
  if (!value) return '—'
  const when = new Date(value)
  if (Number.isNaN(when.getTime())) return '—'
  return when.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function deviceKindLabel(kind: DeviceKind): string {
  return kind === 'station' ? 'Station' : kind === 'scanner' ? 'Scanner' : 'Kiosk'
}

function deviceScopeLabel(row: EventDeviceRow): string {
  return row.scope === 'branch' ? 'Branch · any event' : 'This event only'
}

function deviceStatusLabel(row: EventDeviceRow): string {
  return row.status === 'active'
    ? 'Active'
    : row.status === 'pending'
      ? 'Awaiting pairing'
      : row.status === 'archived'
        ? 'Archived'
        : 'Retired'
}

async function loadSeriesOccurrences(): Promise<void> {
  if (!event.value?.is_series) {
    seriesOccurrences.value = []
    return
  }
  seriesLoading.value = true
  try {
    const response = await api.get<{ data: EventRow[] }>('/api/events', {
      query: { series_id: id, when: 'all', limit: 100 },
    })
    seriesOccurrences.value = (response.data ?? []).sort((a, b) =>
      String(a.start_at).localeCompare(String(b.start_at)),
    )
  } catch {
    seriesOccurrences.value = []
  } finally {
    seriesLoading.value = false
  }
}

async function loadDevices(): Promise<void> {
  if (!canDevices.value || devicesLoading.value) return
  devicesLoading.value = true
  deviceError.value = ''
  try {
    const before = new Map(
      devices.value.map((row: EventDeviceRow) => [row.id, row.status] as const),
    )
    const response = await api.get<{ data: EventDeviceRow[] }>(
      `/api/events/${id}/devices`,
    )
    devices.value = response.data
    // Pairing happens on the tablet: notice a pending device that just came
    // online so the portal names it without a manual reload.
    const paired = response.data.filter(
      (row: EventDeviceRow) =>
        row.status === 'active' && before.get(row.id) === 'pending',
    )
    if (paired.length > 0) {
      deviceNotice.value = `${paired.map((row: EventDeviceRow) => row.label).join(', ')} just paired — use Rename to name it.`
    }
  } catch (cause) {
    deviceError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not load the check-in devices'
  } finally {
    devicesLoading.value = false
  }
}

let devicePoller: ReturnType<typeof setInterval> | null = null

function stopDevicePolling(): void {
  if (devicePoller !== null) {
    clearInterval(devicePoller)
    devicePoller = null
  }
}

function maybeStartDevicePolling(): void {
  stopDevicePolling()
  // Light touch: only poll while the Check-in tab is open and something is
  // still awaiting pairing. Stops on tab switch and unmount.
  if (tab.value === 'checkin' && canDevices.value) {
    devicePoller = setInterval(() => {
      if (document.visibilityState !== 'visible') return
      if (!devices.value.some((row: EventDeviceRow) => row.status === 'pending')) {
        stopDevicePolling()
        return
      }
      void loadDevices()
    }, 15000)
  }
}

function openDeviceForm(): void {
  deviceForm.label = ''
  deviceForm.kind = 'kiosk'
  deviceForm.scope = 'event'
  deviceForm.openAccess = true
  showDeviceAdvanced.value = false
  deviceFieldError.value = ''
  deviceError.value = ''
  showDeviceForm.value = true
}

async function enrollDevice(): Promise<void> {
  deviceFieldError.value = ''
  deviceError.value = ''
  // One-tap enroll (alf.io learning): the name comes after pairing, so an
  // empty label is minted server-side as a numbered placeholder.
  const label = deviceForm.label.trim()
  deviceSaving.value = true
  try {
    const response = await api.post<{
      data: {
        device: EventDeviceRow
        pairingCode: string | null
        pairingPath: string | null
        pairingQrSvg: string | null
      }
    }>(`/api/events/${id}/devices`, {
      label,
      kind: deviceForm.kind,
      scope: deviceForm.scope,
      open_access: deviceForm.openAccess,
    })
    showDeviceForm.value = false
    await loadDevices()
    if (response.data.pairingPath && response.data.pairingCode) {
      devicePairing.value = {
        label: response.data.device.label,
        code: response.data.pairingCode,
        path: response.data.pairingPath,
        qrSvg: response.data.pairingQrSvg ?? '',
        expiresAt: response.data.device.pairing_expires_at,
      }
      devicePairingCopied.value = false
      devicePairingCodeCopied.value = false
      showDevicePairing.value = true
      deviceNotice.value = ''
    } else {
      deviceNotice.value =
        'Station enrolled. Staff sign in at the desk; no device credential is issued.'
    }
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    deviceFieldError.value =
      error.fields?.label ?? error.message ?? 'Could not enroll that device'
  } finally {
    deviceSaving.value = false
  }
}

async function copyDevicePairing(): Promise<void> {
  if (!devicePairingUrl.value) return
  try {
    await navigator.clipboard.writeText(devicePairingUrl.value)
    devicePairingCopied.value = true
  } catch {
    devicePairingCopied.value = false
    deviceError.value = 'Copy the link from the box below.'
  }
}

async function copyDevicePairingCode(): Promise<void> {
  const code = devicePairing.value?.code ?? ''
  if (!code) return
  try {
    await navigator.clipboard.writeText(code)
    devicePairingCodeCopied.value = true
  } catch {
    devicePairingCodeCopied.value = false
    deviceError.value = 'Copy the code from the box below.'
  }
}

const renamingDeviceId = ref<string | null>(null)
const renameLabel = ref('')
const renameSaving = ref(false)
const renameError = ref('')

function startRename(row: EventDeviceRow): void {
  renamingDeviceId.value = row.id
  renameLabel.value = row.label
  renameError.value = ''
}

function cancelRename(): void {
  renamingDeviceId.value = null
  renameLabel.value = ''
  renameError.value = ''
}

async function saveRename(row: EventDeviceRow): Promise<void> {
  const label = renameLabel.value.trim()
  if (!label) {
    renameError.value = 'Give the device a label the report will show'
    return
  }
  renameSaving.value = true
  renameError.value = ''
  try {
    await api.patch(`/api/events/${id}/devices/${row.id}`, { label })
    cancelRename()
    await loadDevices()
  } catch (cause) {
    renameError.value =
      (cause as { message?: string }).message ?? 'Could not rename that device'
  } finally {
    renameSaving.value = false
  }
}

async function onPairingSheet(open: boolean): Promise<void> {
  showDevicePairing.value = open
  if (!open) {
    await loadDevices()
    maybeStartDevicePolling()
  }
}

async function showPairingFor(row: EventDeviceRow): Promise<void> {
  devicePairingFor.value = row.id
  deviceError.value = ''
  deviceNotice.value = ''
  try {
    const response = await api.post<{
      data: {
        device: EventDeviceRow
        pairingCode: string | null
        pairingPath: string | null
        pairingQrSvg: string | null
      }
    }>(`/api/events/${id}/devices/${row.id}/pairing`, {})
    await loadDevices()
    if (response.data.pairingPath && response.data.pairingCode) {
      devicePairing.value = {
        label: response.data.device.label,
        code: response.data.pairingCode,
        path: response.data.pairingPath,
        qrSvg: response.data.pairingQrSvg ?? '',
        expiresAt: response.data.device.pairing_expires_at,
      }
      devicePairingCopied.value = false
      devicePairingCodeCopied.value = false
      showDevicePairing.value = true
    }
  } catch (cause) {
    deviceError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not issue a pairing code'
  } finally {
    devicePairingFor.value = null
  }
}

async function retireDevice(): Promise<void> {
  const row = deviceToRetire.value
  if (!row) return
  deviceRetiring.value = true
  deviceError.value = ''
  try {
    await api.post(`/api/events/${id}/devices/${row.id}/retire`, {})
    deviceToRetire.value = null
    deviceNotice.value = `${row.label} retired. It cannot check anyone in from now.`
    await loadDevices()
  } catch (cause) {
    deviceError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not retire that device'
  } finally {
    deviceRetiring.value = false
  }
}

async function reenrollDevice(row: EventDeviceRow): Promise<void> {
  deviceReenrolling.value = row.id
  deviceError.value = ''
  deviceNotice.value = ''
  try {
    const response = await api.post<{
      data: {
        device: EventDeviceRow
        pairingCode: string | null
        pairingPath: string | null
        pairingQrSvg: string | null
      }
    }>(`/api/events/${id}/devices/${row.id}/re-enroll`, {})
    await loadDevices()
    if (response.data.pairingPath && response.data.pairingCode) {
      devicePairing.value = {
        label: response.data.device.label,
        code: response.data.pairingCode,
        path: response.data.pairingPath,
        qrSvg: response.data.pairingQrSvg ?? '',
        expiresAt: response.data.device.pairing_expires_at,
      }
      devicePairingCopied.value = false
      showDevicePairing.value = true
    } else {
      deviceNotice.value = 'Station re-enrolled. No device credential is issued.'
    }
  } catch (cause) {
    deviceError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not re-enroll that device'
  } finally {
    deviceReenrolling.value = null
  }
}

async function archiveDevice(row: EventDeviceRow): Promise<void> {
  deviceArchiving.value = row.id
  deviceError.value = ''
  deviceNotice.value = ''
  try {
    await api.post(`/api/events/${id}/devices/${row.id}/archive`, {})
    deviceNotice.value = `${row.label} archived. Check-ins it recorded keep their device.`
    await loadDevices()
  } catch (cause) {
    deviceError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not archive that device'
  } finally {
    deviceArchiving.value = null
  }
}

async function toggleDeviceAccess(row: EventDeviceRow): Promise<void> {
  deviceAccessSaving.value = row.id
  deviceError.value = ''
  try {
    await api.patch(`/api/events/${id}/devices/${row.id}`, {
      open_access: !row.open_access,
    })
    deviceNotice.value = row.open_access
      ? `${row.label} is now staff-only: the kiosk needs a staff sign-in.`
      : `${row.label} is now an open kiosk.`
    await loadDevices()
  } catch (cause) {
    deviceError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not change that device\u2019s access'
  } finally {
    deviceAccessSaving.value = null
  }
}

/*
 * Attendance capture reads service_type_definitions. Roles without that
 * read (registration assistant is the live example) must not see the
 * Attendance tab or the Unit reports subtab, rather than opening the tab
 * and surfacing "Your role cannot read service_type_definitions".
 */
const canAttendance = computed(() =>
  permissions.can(COLLECTIONS.serviceTypeDefinitions, 'read'),
)
const reportSubtabs = computed(() =>
  REPORT_SUBTABS.filter((sub) => {
    if (sub === 'Attendance') return canAttendance.value
    if (sub === 'Feedback') {
      return permissions.can(COLLECTIONS.eventFeedback, 'read')
    }
    if (sub === 'Unit reports') {
      return permissions.can(COLLECTIONS.eventExpenses, 'read')
    }
    return true
  }),
)
watch(
  reportSubtabs,
  (tabs: Array<(typeof REPORT_SUBTABS)[number]>) => {
    if (!tabs.includes(reportSubtab.value)) {
      reportSubtab.value = tabs[0] ?? 'Dashboard'
    }
  },
  { immediate: true },
)

/* Flyer tab (AFC-1345): the per-event flyer template is admin-only. */
interface FlyerTemplateForm {
  design: 'night' | 'gold' | 'light' | 'custom'
  fontPreset: 'classic' | 'modern' | 'editorial'
  layout: 'classic' | 'mirror' | 'centred'
  backgroundUrl: string
  accentColor: string
  backgroundColor: string
  inkColor: string
  headerText: string
  logoUrl: string
  headline: string
  title: string
  subtitle: string
  footer1: string
  footer2: string
  footer3: string
  showDate: boolean
  showLocation: boolean
  showFreeEntry: boolean
  showInviteLine: boolean
  dateText: string
  locationText: string
  freeText: string
  inviteText: string
  nameWrap: boolean
  roleWrap: boolean
  rolePlaceholder: string
  showRoleField: boolean
  logoBackground: boolean
}
const canManageFlyer = computed(() => permissions.can(COLLECTIONS.events, 'update'))
const flyerDesigns = [
  { label: 'Night — navy and gold', value: 'night' },
  { label: 'Gold', value: 'gold' },
  { label: 'Light', value: 'light' },
  { label: 'Custom colours', value: 'custom' },
]
const flyerFonts = [
  { label: 'Classic — Fraunces display, Figtree text', value: 'classic' },
  { label: 'Modern — Figtree throughout', value: 'modern' },
  { label: 'Editorial — Fraunces throughout', value: 'editorial' },
]
const flyerLayouts = [
  { label: 'Classic — portrait left, details right', value: 'classic' },
  { label: 'Mirror — details left, portrait right', value: 'mirror' },
  { label: 'Centred — centred headline and details', value: 'centred' },
]
const flyer = reactive<FlyerTemplateForm>({
  design: 'night',
  fontPreset: 'classic',
  layout: 'classic',
  backgroundUrl: '',
  accentColor: '#F5BE00',
  backgroundColor: '#090B19',
  inkColor: '#FFFFFF',
  headerText: 'APOSTOLIC FAITH CHURCH · OKE ARO · PATHWAY',
  logoUrl: '',
  headline: 'I’m attending',
  title: 'PATHWAY',
  subtitle: '',
  footer1: 'Free entry · All are welcome',
  footer2: 'Register: afcokearo.org/ystc26',
  footer3: '#PATHWAY2026',
  showDate: true,
  showLocation: true,
  showFreeEntry: true,
  showInviteLine: true,
  dateText: '',
  locationText: '',
  freeText: '',
  inviteText: '',
  nameWrap: false,
  roleWrap: false,
  rolePlaceholder: 'Role or company',
  showRoleField: true,
  logoBackground: true,
})
const flyerSaving = ref(false)
const flyerLoading = ref(false)
const flyerError = ref('')
const flyerNotice = ref('')
const flyerLoaded = ref(false)

const flyerPreview = computed(() => {
  if (flyer.design === 'custom') {
    return {
      bg: flyer.backgroundColor || '#090B19',
      ink: flyer.inkColor || '#FFFFFF',
      accent: flyer.accentColor || '#F5BE00',
      muted: '#9CA3AF',
    }
  }
  if (flyer.design === 'gold') {
    return { bg: '#1A1200', ink: '#FFF8E1', accent: '#FFC928', muted: '#F3E3B0' }
  }
  if (flyer.design === 'light') {
    return { bg: '#F7F3E8', ink: '#14131A', accent: '#A97B00', muted: '#5B5666' }
  }
  return { bg: '#090B19', ink: '#FFFFFF', accent: '#F5BE00', muted: '#D4DDEE' }
})

async function loadFlyer(): Promise<void> {
  if (!canManageFlyer.value || flyerLoading.value) return
  flyerLoading.value = true
  flyerError.value = ''
  try {
    const response = await api.get<{ data: { flyer: FlyerTemplateForm } }>(
      `/api/events/${id}/flyer`,
    )
    Object.assign(flyer, response.data.flyer)
    flyerLoaded.value = true
  } catch (cause) {
    flyerError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not load the flyer template.'
  } finally {
    flyerLoading.value = false
  }
}

function pickFlyerBackground(input: EventTarget | null): void {
  const file = (input as HTMLInputElement | null)?.files?.[0]
  if (!file) return
  if (file.size > 10 * 1024 * 1024) {
    flyerError.value = 'Choose a background under 10 MB.'
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    const image = new Image()
    image.onload = () => {
      const canvas = document.createElement('canvas')
      canvas.width = 1080
      canvas.height = 1080
      const context = canvas.getContext('2d')
      if (!context) return
      const scale = Math.max(1080 / image.width, 1080 / image.height)
      const drawWidth = image.width * scale
      const drawHeight = image.height * scale
      context.drawImage(
        image,
        (1080 - drawWidth) / 2,
        (1080 - drawHeight) / 2,
        drawWidth,
        drawHeight,
      )
      flyer.backgroundUrl = canvas.toDataURL('image/jpeg', 0.82)
      flyerError.value = ''
    }
    image.src = String(reader.result)
  }
  reader.readAsDataURL(file)
}

function pickFlyerLogo(input: EventTarget | null): void {
  const file = (input as HTMLInputElement | null)?.files?.[0]
  if (!file) return
  if (file.size > 2 * 1024 * 1024) {
    flyerError.value = 'Choose a logo under 2 MB.'
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    const image = new Image()
    image.onload = () => {
      const max = 512
      const scale = Math.min(max / image.width, max / image.height, 1)
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(image.width * scale))
      canvas.height = Math.max(1, Math.round(image.height * scale))
      const context = canvas.getContext('2d')
      if (!context) return
      context.clearRect(0, 0, canvas.width, canvas.height)
      context.drawImage(image, 0, 0, canvas.width, canvas.height)
      flyer.logoUrl = canvas.toDataURL('image/png')
      flyerError.value = ''
    }
    image.src = String(reader.result)
  }
  reader.readAsDataURL(file)
}

async function saveFlyer(): Promise<void> {
  flyerSaving.value = true
  flyerError.value = ''
  flyerNotice.value = ''
  try {
    const response = await api.patch<{ data: { flyer: FlyerTemplateForm } }>(
      `/api/events/${id}/flyer`,
      { ...flyer },
    )
    Object.assign(flyer, response.data.flyer)
    flyerNotice.value = 'Flyer template saved.'
  } catch (cause) {
    flyerError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not save the flyer template.'
  } finally {
    flyerSaving.value = false
  }
}

const canRecordExpenses = computed(
  () =>
    canExpenses.value &&
    (permissions.can(COLLECTIONS.eventExpenses, 'create') ||
      permissions.can(COLLECTIONS.eventExpenses, 'update') ||
      permissions.can(COLLECTIONS.events, 'update')),
)
const expenseAmountVisible = computed(() =>
  permissions.isFieldVisible(COLLECTIONS.eventExpenses, 'amount'),
)
const {
  data: event,
  pending,
  error,
  refresh,
} = await useAsyncData(`event-${id}`, () => api.get<EventDetail>(`/api/events/${id}`))

/* Kiosk scope sync lives AFTER the `event` declaration on purpose: the
 * watch source runs eagerly during setup, so referencing `event` above
 * its declaration threw a TDZ ReferenceError that 500'd this page and
 * its kiosk/badge children (Dec 2026). */
watch(
  () =>
    (event.value as unknown as { kiosk_session_scope?: string } | null)
      ?.kiosk_session_scope,
  (value: string | undefined) => {
    if (value === 'today' || value === 'today_or_upcoming' || value === 'all_upcoming') {
      kioskScope.value = value
    }
  },
  { immediate: true },
)

watch(visibleCheckinSessions, (sessions: typeof checkinSessions.value) => {
  if (
    checkinSession.value !== 'arrival' &&
    !sessions.some(
      (session: (typeof checkinSessions.value)[number]) =>
        String(session.id) === checkinSession.value,
    )
  ) {
    checkinSession.value = 'arrival'
  }
})

interface EventDashboardTeam {
  id: string
  name: string
  color_name: string | null
  color_hex: string | null
  assigned: number
}

interface EventDashboardRoom {
  id: string
  name: string
  capacity: number
  allocated: number
  checked_in: number
}

interface EventDashboard {
  teams: EventDashboardTeam[] | null
  unassigned: number | null
  accommodation: {
    enabled: boolean
    rooms: EventDashboardRoom[] | null
    capacity: number | null
    allocated: number | null
    unallocated: number | null
  } | null
  comms: {
    total: number
    byChannel: Record<string, number>
    byStatus: Record<string, number>
  } | null
  registrations: {
    total: number
    byStatus: Record<string, number>
    attended: number
  }
  ageGroups: Record<string, number>
  genders: { male: number; female: number; unspecified: number; unknown: number }
  byBranch: Array<{
    branchId: string | null
    branchName: string
    zoneId?: string | null
    zoneName?: string | null
    teens: { male: number; female: number; unspecified: number; total: number }
    youth: { male: number; female: number; unspecified: number; total: number }
    adult: { male: number; female: number; unspecified: number; total: number }
    children: { male: number; female: number; unspecified: number; total: number }
    na: { male: number; female: number; unspecified: number; total: number }
    total: number
    attended: {
      teens: { male: number; female: number; unspecified: number; total: number }
      youth: { male: number; female: number; unspecified: number; total: number }
      adult: { male: number; female: number; unspecified: number; total: number }
      children: { male: number; female: number; unspecified: number; total: number }
      na: { male: number; female: number; unspecified: number; total: number }
      total: number
    }
  }> | null
  invites: { total: number; whatsapp: number; sms: number; auto: number } | null
  flyers: number | null
}

const {
  data: dashboard,
  pending: dashboardPending,
  error: dashboardError,
  refresh: refreshDashboard,
} = await useAsyncData(`event-dashboard-${id}`, () =>
  api.get<{ data: EventDashboard }>(`/api/events/${id}/dashboard`),
)

const dash = computed(() => dashboard.value?.data ?? null)

/* Registrations-by-branch columns with data only (Dec 2026): a segment
   column (Teens/Youth/Adult/Children/N-A) shows only when some branch has
   registrations in it — empty age bands never render as 0/0 columns. */
type ByBranchSegment = 'teens' | 'youth' | 'adult' | 'children' | 'na'
const BY_BRANCH_SEGMENTS: Array<{ key: ByBranchSegment; label: string }> = [
  { key: 'teens', label: 'Teens M/F' },
  { key: 'youth', label: 'Youth M/F' },
  { key: 'adult', label: 'Adult M/F' },
  { key: 'children', label: 'Children M/F' },
  { key: 'na', label: 'N/A M/F' },
]
const byBranchVisibleSegments = computed(() =>
  BY_BRANCH_SEGMENTS.filter((segment) =>
    (dash.value?.byBranch ?? []).some(
      (row: Record<ByBranchSegment, { total: number }>) => row[segment.key].total > 0,
    ),
  ),
)
/** Default report shows one total per age segment; the button switches to M/F. */
const branchRegShowMF = ref(false)
const branchRegColumns = computed(() =>
  byBranchVisibleSegments.value.map(
    (segment: { key: ByBranchSegment; label: string }) => ({
      key: segment.key,
      label: branchRegShowMF.value
        ? segment.label
        : segment.label.replace(/\s*M\/F$/i, ''),
    }),
  ),
)

type BranchSegmentTotals = {
  male: number
  female: number
  unspecified: number
  total: number
}
type BranchRowShape = NonNullable<EventDashboard['byBranch']>[number]
interface ZoneRegistrationGroup {
  key: string
  zoneId: string | null
  zoneName: string
  branches: BranchRowShape[]
  segments: Record<ByBranchSegment, BranchSegmentTotals>
  total: number
  attendedSegments: Record<ByBranchSegment, BranchSegmentTotals>
  attendedTotal: number
}
function emptyBranchTotals(): BranchSegmentTotals {
  return { male: 0, female: 0, unspecified: 0, total: 0 }
}
function emptySegmentRecord(): Record<ByBranchSegment, BranchSegmentTotals> {
  return {
    teens: emptyBranchTotals(),
    youth: emptyBranchTotals(),
    adult: emptyBranchTotals(),
    children: emptyBranchTotals(),
    na: emptyBranchTotals(),
  }
}
function addSegment(target: BranchSegmentTotals, source: BranchSegmentTotals): void {
  target.male += source.male
  target.female += source.female
  target.unspecified += source.unspecified
  target.total += source.total
}
const zoneRegistrationGroups = computed<ZoneRegistrationGroup[]>(() => {
  const groups = new Map<string, ZoneRegistrationGroup>()
  for (const row of dash.value?.byBranch ?? ([] as BranchRowShape[])) {
    const key = row.zoneId ?? '__no_branch__'
    let group = groups.get(key)
    if (!group) {
      group = {
        key,
        zoneId: row.zoneId ?? null,
        zoneName: row.zoneName || (row.zoneId ? 'Unknown zone' : 'No branch'),
        branches: [],
        segments: emptySegmentRecord(),
        total: 0,
        attendedSegments: emptySegmentRecord(),
        attendedTotal: 0,
      }
      groups.set(key, group)
    }
    group.branches.push(row)
    for (const segment of BY_BRANCH_SEGMENTS) {
      addSegment(group.segments[segment.key], row[segment.key])
      if (row.attended) {
        addSegment(group.attendedSegments[segment.key], row.attended[segment.key])
      }
    }
    group.total += row.total
    group.attendedTotal += row.attended?.total ?? 0
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      branches: [...group.branches].sort(
        (a, b) => b.total - a.total || a.branchName.localeCompare(b.branchName),
      ),
    }))
    .sort((a, b) => b.total - a.total || a.zoneName.localeCompare(b.zoneName))
})
const registrationGeneralTotal = computed(() => {
  const segments = emptySegmentRecord()
  const attendedSegments = emptySegmentRecord()
  let total = 0
  let attendedTotal = 0
  for (const group of zoneRegistrationGroups.value) {
    for (const segment of BY_BRANCH_SEGMENTS) {
      addSegment(segments[segment.key], group.segments[segment.key])
      addSegment(attendedSegments[segment.key], group.attendedSegments[segment.key])
    }
    total += group.total
    attendedTotal += group.attendedTotal
  }
  return { segments, attendedSegments, total, attendedTotal }
})
const collapsedZones = ref<string[]>([])
function isZoneCollapsed(key: string): boolean {
  return collapsedZones.value.includes(key)
}
function toggleZone(key: string): void {
  if (isZoneCollapsed(key)) {
    collapsedZones.value = collapsedZones.value.filter((entry: string) => entry !== key)
  } else {
    collapsedZones.value = [...collapsedZones.value, key]
  }
}

const AGE_GROUP_LABELS: Record<string, string> = {
  adult: 'Adult',
  youth: 'Youth (18+)',
  teen: 'Teen (13–17)',
  child: 'Child (under 13)',
  unknown: 'Unknown',
}
const AGE_GROUP_ORDER = ['adult', 'youth', 'teen', 'child', 'unknown']

function barPct(part: number, whole: number): number {
  if (!whole || whole <= 0) return 0
  return Math.min(100, Math.round((part / whole) * 100))
}

const shownTabs = computed<(typeof TABS)[number][]>(() =>
  TABS.filter(
    (entry) =>
      (entry.id !== 'expenses' || canExpenses.value) &&
      (entry.id !== 'speakers' || canSpeakers.value) &&
      (entry.id !== 'flyer' || canManageFlyer.value) &&
      (entry.id !== 'organisers' || canEdit.value) &&
      (entry.id !== 'announcements' || canEdit.value) &&
      (entry.id !== 'accommodation' ||
        (event.value?.is_residential && event.value?.event_mode !== 'virtual')) &&
      (entry.id !== 'registrations' || event.value?.registration_mode !== 'none'),
  ),
)

const tab = computed<TabId>(() => {
  const raw = route.query.tab
  const value = Array.isArray(raw) ? raw[0] : raw
  // Legacy ?tab=devices links land on Check-in, where enrolment now lives.
  if (value === 'devices') return 'checkin'
  // Teams merged into Registrations (Dec 2026).
  if (value === 'teams') return 'registrations'
  if (value === 'invites') return 'invitations'
  return shownTabs.value.some((entry: (typeof TABS)[number]) => entry.id === value)
    ? (value as TabId)
    : 'overview'
})

function goTab(next: TabId): void {
  void router.replace({ query: { ...route.query, tab: next } })
}

const branches = await useAsyncData('events-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)

const branchNameOf = computed(() => {
  const map = new Map(
    (branches.data.value ?? []).map((row) => [String(row.id), row.name]),
  )
  return (branch: unknown): string | null => {
    if (branch === null || branch === undefined || branch === '') return null
    return map.get(String(branch)) ?? null
  }
})

const canEdit = computed(() => permissions.can(COLLECTIONS.events, 'update'))
// Only the board/area roles hold delete on events. Branch and zone staff get
// create/read/update, so the delete control never appears for them.
const canDeleteEvent = computed(() => permissions.can(COLLECTIONS.events, 'delete'))
const showDeleteEvent = ref(false)
const deleteConfirmText = ref('')
const deleteEventError = ref('')
const deletingEvent = ref(false)
const { user: authUser } = useAuth()
const canManageCategories = computed(
  () =>
    authUser.value?.staffRole === 'area_admin' ||
    authUser.value?.staffRole === 'super_admin',
)
const canBlessings = computed(() => permissions.can(COLLECTIONS.blessings, 'read'))
const canRecordBlessings = computed(() =>
  permissions.can(COLLECTIONS.blessings, 'create'),
)
const canReadRegistrations = computed(() =>
  permissions.can(COLLECTIONS.eventRegistrations, 'read'),
)
const canUpdateRegistrations = computed(() =>
  permissions.can(COLLECTIONS.eventRegistrations, 'update'),
)
const canCreateRegistrations = computed(() =>
  permissions.can(COLLECTIONS.eventRegistrations, 'create'),
)
const canExport = computed(
  () =>
    canReadRegistrations.value &&
    permissions.can(COLLECTIONS.events, 'read') &&
    event.value !== null,
)
const medicalVisible = computed(() =>
  permissions.isFieldVisible(COLLECTIONS.eventRegistrations, 'medical_notes'),
)

const canManageSpeakers = computed(
  () =>
    canSpeakers.value &&
    (permissions.can(COLLECTIONS.eventSpeakers, 'create') ||
      permissions.can(COLLECTIONS.events, 'update')),
)
/* Resources tab (AFC-844): approved library for readers; the pending
 * queue and share form need the manage grant. */
const canResources = computed(() => permissions.can(COLLECTIONS.eventResources, 'read'))
const canManageResources = computed(
  () =>
    canResources.value &&
    (permissions.can(COLLECTIONS.eventResources, 'create') ||
      permissions.can(COLLECTIONS.events, 'update')),
)
const restrictedMessage = computed(() => {
  const hidden = permissions.hiddenFields(COLLECTIONS.eventRegistrations)
  if (hidden.length === 0) return ''
  return `Registration fields not shown on this account: ${hidden.join(', ')}.`
})

const isUpcoming = computed(() => {
  if (!event.value) return true
  const start = new Date(event.value.start_at).getTime()
  return Number.isNaN(start) || start >= Date.now()
})

/**
 * Active programme (AFC-867): started and not yet ended. Single-moment
 * programmes (no end date) are live on their calendar day only.
 */
const isActive = computed(() => {
  if (!event.value) return false
  const start = new Date(event.value.start_at).getTime()
  if (Number.isNaN(start) || start > Date.now()) return false
  if (event.value.end_at) {
    const end = new Date(event.value.end_at).getTime()
    if (Number.isNaN(end)) return true
    return end >= Date.now()
  }
  const begun = new Date(event.value.start_at)
  const today = new Date()
  return (
    begun.getFullYear() === today.getFullYear() &&
    begun.getMonth() === today.getMonth() &&
    begun.getDate() === today.getDate()
  )
})

/** Hero registration badge (AFC-867): mirrors the list card state. */
const heroRegistration = computed(() => {
  if (!event.value) return { label: 'No registration', open: false }
  if (event.value.status === 'cancelled') return { label: 'Cancelled', open: false }
  if (event.value.status === 'closed')
    return { label: 'Registration closed', open: false }
  if (event.value.registration_open) return { label: 'Registration open', open: true }
  return { label: 'No registration', open: false }
})

/** Scope pill wording matches the programmes list (review item 10). */
const scopePill = computed(() =>
  event.value?.branch_name
    ? `Showing ${event.value.branch_name}`
    : 'Showing all in your scope',
)

const publicLink = computed(() => `/register?event=${id}`)

function formatDay(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
}

const registrationColor: Record<string, 'success' | 'warning' | 'neutral' | 'error'> = {
  confirmed: 'success',
  attended: 'success',
  pending: 'warning',
  waitlisted: 'warning',
  cancelled: 'error',
  no_show: 'error',
}

/* ---------- Overview analytics: scoped rows only (AFC-649 §B) ---------- */

const activeRegs = computed(() =>
  (event.value?.registrations ?? []).filter(
    (row) => row.registration_status !== 'cancelled',
  ),
)

/** People already on this event, so the group tick-list can disable them. */
const registeredPersonIds = computed(() =>
  activeRegs.value
    .map((row: RegistrationRow) => row.person)
    .filter((person: string | null): person is string => Boolean(person)),
)

const overTime = computed<Array<[string, number]>>(() => {
  const buckets = new Map<string, number>()
  for (const row of activeRegs.value) {
    const created = (row as { created_at?: string }).created_at
    if (!created) continue
    const day = created.slice(0, 10)
    buckets.set(day, (buckets.get(day) ?? 0) + 1)
  }
  return [...buckets.entries()]
    .sort(([a]: [string, number], [b]: [string, number]) => (a < b ? -1 : 1))
    .slice(-14)
})
const overTimePeak = computed(() =>
  overTime.value.reduce(
    (peak: number, [, count]: [string, number]) => Math.max(peak, count),
    0,
  ),
)
/** Busiest registration day (script-side so the template stays typeless). */
const busiestDay = computed(() => {
  if (overTime.value.length === 0) return null
  return overTime.value.reduce<[string, number]>(
    (a: [string, number], b: [string, number]) => (b[1] > a[1] ? b : a),
  )
})
const overTimeLast7 = computed(() =>
  overTime.value.slice(-7).reduce((sum: number, [, c]: [string, number]) => sum + c, 0),
)

function breakdown(get: (row: RegistrationRow) => string): Array<[string, number]> {
  const buckets = new Map<string, number>()
  for (const row of activeRegs.value) {
    const key = get(row) || 'Not given'
    buckets.set(key, (buckets.get(key) ?? 0) + 1)
  }
  return [...buckets.entries()].sort(([, a], [, b]) => b - a)
}

const byStatus = computed(() =>
  breakdown((row) => row.registration_status.replace(/_/g, ' ')),
)
const byAgeGroup = computed(() =>
  breakdown((row) => String(row.age_group || 'Not given')),
)
const byPayment = computed(() =>
  breakdown((row) => String(row.payment_status || 'Not given')),
)
const bySource = computed(() => breakdown((row) => String(row.source || 'Not given')))
const byBranch = computed(() =>
  breakdown((row) => branchNameOf.value(row.branch) ?? 'Area-wide'),
)

const byBranchCheckin = computed(() => {
  const checked = new Map<string, number>()
  for (const row of activeRegs.value) {
    if (row.registration_status !== 'attended') continue
    const key = branchNameOf.value(row.branch) ?? 'Area-wide'
    checked.set(key, (checked.get(key) ?? 0) + 1)
  }
  return checked
})

const totalActive = computed(() => activeRegs.value.length)
function share(count: number): string {
  if (totalActive.value === 0) return '0%'
  return `${Math.round((count / totalActive.value) * 100)}%`
}

/* ---------- Registrations tab rows ---------- */

const filteredRegs = computed<RegistrationRow[]>(() => {
  const needle = regSearch.value.trim().toLowerCase()
  const rows = (event.value?.registrations ?? []).filter((row: RegistrationRow) => {
    if (
      regStatuses.value.length > 0 &&
      !regStatuses.value.includes(row.registration_status)
    )
      return false
    if (regCheckins.value.includes('in') && !regCheckins.value.includes('not')) {
      if (row.registration_status !== 'attended') return false
    } else if (regCheckins.value.includes('not') && !regCheckins.value.includes('in')) {
      if (row.registration_status === 'attended') return false
    }
    /* AFC-867: branch + age-group narrow the same scoped rows (existing
     * fields only — gender/marital/membership/mode/education are not
     * collected on registrations and stay out rather than guessed). */
    if (
      regBranches.value.length > 0 &&
      !regBranches.value.includes(String(row.branch ?? ''))
    )
      return false
    if (
      regAgeGroups.value.length > 0 &&
      !regAgeGroups.value.includes(row.age_group ?? '')
    )
      return false
    if (regCategories.value.length > 0) {
      // Multi-tag (0129): a volunteer who also speaks matches both filters.
      const tags: string[] = [
        row.participant_category ?? 'participant',
        ...(row.extra_categories ?? []),
      ]
      if (!regCategories.value.some((category: string) => tags.includes(category)))
        return false
    }
    if (!needle) return true
    const haystack = [
      row.ticket_code,
      row.person_name,
      row.email,
      row.phone,
      branchNameOf.value(row.branch),
      PARTICIPANT_CATEGORY_LABELS[row.participant_category ?? 'participant'],
      ...(row.extra_categories ?? []).map(
        (tag) => PARTICIPANT_CATEGORY_LABELS[tag] ?? tag,
      ),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
    return haystack.includes(needle)
  })
  const dir = regSortDir.value === 'asc' ? 1 : -1
  return [...rows].sort((a: RegistrationRow, b: RegistrationRow) => {
    const left = registrationSortValue(a, regSortKey.value)
    const right = registrationSortValue(b, regSortKey.value)
    if (typeof left === 'number' && typeof right === 'number') {
      return (left - right) * dir
    }
    return String(left).localeCompare(String(right)) * dir
  })
})

const selectedRegistrationIds = computed<string[]>(() => [...selectedRegs.value])

const allSelected = computed(
  () =>
    filteredRegs.value.length > 0 &&
    filteredRegs.value.every((row: RegistrationRow) => selectedRegs.value.has(row.id)),
)
function toggleAll(): void {
  if (allSelected.value) selectedRegs.value = new Set()
  else
    selectedRegs.value = new Set(filteredRegs.value.map((row: RegistrationRow) => row.id))
}
function toggleOne(rowId: string): void {
  const next = new Set(selectedRegs.value)
  if (next.has(rowId)) next.delete(rowId)
  else next.add(rowId)
  selectedRegs.value = next
}

/* Mass ticket-status change for the selected registrations. Each row goes
 * through the single-registration route so the legal-transition rules and the
 * audit trail stay in one place; rows that cannot move are counted, not
 * silently skipped. */
const bulkStatus = ref<
  'pending' | 'confirmed' | 'attended' | 'waitlisted' | 'cancelled' | 'no_show'
>('confirmed')
const bulkStatusOptions = [
  { label: 'Confirmed', value: 'confirmed' },
  { label: 'Attended', value: 'attended' },
  { label: 'Waitlisted', value: 'waitlisted' },
  { label: 'Cancelled', value: 'cancelled' },
  { label: 'No show', value: 'no_show' },
  { label: 'Pending', value: 'pending' },
]
const bulkUpdating = ref(false)
const bulkMessage = ref('')
/* Mass participant-type change (AFC-1354 follow-up). The category is the
 * roster's type (participant, speaker, senior friend, volunteer), distinct
 * from the ticket status above. */
type ParticipantCategory = (typeof PARTICIPANT_CATEGORIES)[number]
const bulkCategory = ref<ParticipantCategory>('participant')
const bulkCategoryOptions = computed(() =>
  PARTICIPANT_CATEGORIES.map((value) => ({
    label: PARTICIPANT_CATEGORY_LABELS[value],
    value,
  })),
)
const registrationStatusLabel: Record<string, string> = {
  pending: 'Pending',
  confirmed: 'Confirmed',
  attended: 'Attended',
  waitlisted: 'Waitlisted',
  cancelled: 'Cancelled',
  no_show: 'No show',
}

function registrationEmailSent(registration: RegistrationRow): boolean {
  return Boolean(
    (registration as unknown as Record<string, unknown>).ticket_email_sent_at,
  )
}
function registrationWhatsappSent(registration: RegistrationRow): boolean {
  return Boolean(
    (registration as unknown as Record<string, unknown>).ticket_whatsapp_sent_at,
  )
}
const checkingInRegistrationId = ref<string | null>(null)
const queueingRegistrationId = ref<string | null>(null)
const registrationActionMessage = ref('')
const registrationActionError = ref('')

function registrationMenuItems(registration: RegistrationRow) {
  return [
    [
      ...(registration.registration_status === 'attended'
        ? [
            {
              label: 'Print badge',
              icon: 'i-lucide-printer',
              onSelect: () => {
                void printRegistrationBadge(registration)
              },
            },
            {
              label: 'Undo check-in',
              icon: 'i-lucide-undo-2',
              onSelect: () => {
                void undoCheckIn(registration)
              },
            },
            ...(registration.accommodation_needed === true
              ? [
                  {
                    label: 'No room needed',
                    icon: 'i-lucide-bed-single',
                    onSelect: () => {
                      void clearAccommodationNeeded(registration)
                    },
                  },
                ]
              : []),
          ]
        : []),
      {
        label: 'Send ticket',
        icon: 'i-lucide-send',
        onSelect: () => {
          sendingRegistration.value = registration
        },
      },
      {
        label: 'Manage registration',
        icon: 'i-lucide-settings',
        onSelect: () => {
          managingRegistration.value = registration
        },
      },
    ],
  ]
}

interface BadgeQueueResult {
  message: string
  status?: string
  duplicate?: boolean
}

async function queueBadgeForRegistration(
  registrationId: string,
  options: { reprint?: boolean; confirmReprint?: boolean } = {},
): Promise<BadgeQueueResult> {
  const queue = async (reprint: boolean) =>
    api.post<{
      data: { status: string }
      meta?: { duplicate?: boolean }
    }>(`/api/events/${id}/print-jobs`, {
      registration_id: registrationId,
      ...(reprint ? { reprint: true } : {}),
    })
  let result = await queue(options.reprint === true)
  if (
    result.meta?.duplicate &&
    result.data.status === 'printed' &&
    options.reprint !== true &&
    options.confirmReprint === true
  ) {
    if (
      typeof window !== 'undefined' &&
      window.confirm('This badge was already printed. Queue a reprint?')
    ) {
      result = await queue(true)
      return {
        message: 'Badge queued for reprint — the agent will print it automatically.',
        status: result.data.status,
        duplicate: result.meta?.duplicate,
      }
    }
    return { message: 'Badge already printed — reprint not queued.', status: 'printed' }
  }
  if (result.meta?.duplicate) {
    return {
      message:
        result.data.status === 'printed'
          ? 'Badge already printed for this participant.'
          : `Badge already ${result.data.status} in the print queue.`,
      status: result.data.status,
      duplicate: true,
    }
  }
  return {
    message: 'Badge queued — the agent will print it automatically.',
    status: result.data.status,
    duplicate: false,
  }
}

async function printRegistrationBadge(registration: RegistrationRow): Promise<void> {
  if (!canUpdateRegistrations.value || queueingRegistrationId.value) return
  queueingRegistrationId.value = registration.id
  registrationActionMessage.value = ''
  registrationActionError.value = ''
  const displayName =
    registration.person_name ??
    `${registration.registrant_first_name ?? ''} ${registration.registrant_last_name ?? ''}`.trim()
  try {
    const badge = await queueBadgeForRegistration(registration.id, {
      confirmReprint: true,
    })
    registrationActionMessage.value = `${displayName || 'Registrant'}: ${badge.message}`
  } catch (cause) {
    registrationActionError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not queue badge print.'
  } finally {
    queueingRegistrationId.value = null
  }
}

async function clearAccommodationNeeded(registration: RegistrationRow): Promise<void> {
  if (!canUpdateRegistrations.value || checkingInRegistrationId.value) return
  const displayName =
    registration.person_name ??
    `${registration.registrant_first_name ?? ''} ${registration.registrant_last_name ?? ''}`.trim()
  if (
    typeof window !== 'undefined' &&
    !window.confirm(
      `Mark ${displayName || 'this registrant'} as not needing a room? Their queued badge will no longer wait for a room allocation.`,
    )
  ) {
    return
  }
  checkingInRegistrationId.value = registration.id
  registrationActionMessage.value = ''
  registrationActionError.value = ''
  try {
    await api.post(`/api/events/${id}/check-in`, {
      registration_id: registration.id,
      accommodation_needed: false,
      accommodation_override: true,
    })
    registrationActionMessage.value = `${displayName || 'Registrant'} marked as not needing a room. Any queued badge print can now go through.`
    await Promise.all([refresh(), loadRollups()])
  } catch (cause) {
    registrationActionError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not update accommodation preference.'
  } finally {
    checkingInRegistrationId.value = null
  }
}

async function manualCheckIn(registration: RegistrationRow): Promise<void> {
  if (!canUpdateRegistrations.value || checkingInRegistrationId.value) return
  registrationActionMessage.value = ''
  registrationActionError.value = ''
  checkingInRegistrationId.value = registration.id
  try {
    const result = await api.post<{
      data: Record<string, unknown>
      meta: { already?: boolean; room_allocation_message?: string | null }
    }>(`/api/events/${id}/check-in`, {
      registration_id: registration.id,
    })
    const displayName =
      registration.person_name ??
      `${registration.registrant_first_name ?? ''} ${registration.registrant_last_name ?? ''}`.trim()
    let badgeNote = ''
    try {
      const badge = await queueBadgeForRegistration(registration.id)
      badgeNote = ` ${badge.message}`
    } catch (badgeCause) {
      badgeNote = ` Badge not queued: ${
        badgeCause instanceof ApiRequestError
          ? badgeCause.message
          : 'could not queue badge print'
      }.`
    }
    const roomNote = result.meta?.room_allocation_message
      ? ` Room: ${result.meta.room_allocation_message}`
      : ''
    registrationActionMessage.value = `${
      result.meta?.already
        ? `${displayName || 'Registrant'} is already checked in.`
        : `${displayName || 'Registrant'} checked in manually.`
    }${roomNote}${badgeNote}`
    await Promise.all([refresh(), loadRollups()])
  } catch (cause) {
    registrationActionError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not check in that person.'
  } finally {
    checkingInRegistrationId.value = null
  }
}

async function undoCheckIn(registration: RegistrationRow): Promise<void> {
  if (!canUpdateRegistrations.value || checkingInRegistrationId.value) return
  const displayName =
    registration.person_name ??
    `${registration.registrant_first_name ?? ''} ${registration.registrant_last_name ?? ''}`.trim()
  if (
    typeof window !== 'undefined' &&
    !window.confirm(
      `Undo check-in for ${displayName || 'this registrant'}? They will return to Confirmed and their check-in details will be cleared.`,
    )
  ) {
    return
  }
  checkingInRegistrationId.value = registration.id
  registrationActionMessage.value = ''
  registrationActionError.value = ''
  try {
    await api.post(`/api/events/${id}/check-in/undo`, {
      registration_id: registration.id,
    })
    registrationActionMessage.value = `Check-in undone for ${displayName || 'Registrant'} — status restored to Confirmed.`
    await Promise.all([refresh(), loadRollups()])
  } catch (cause) {
    registrationActionError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not undo that check-in.'
  } finally {
    checkingInRegistrationId.value = null
  }
}

async function undoDeskCheckIn(): Promise<void> {
  const badge = checkinBadge.value
  if (!badge?.registrationId || undoingDeskCheckin.value) return
  if (
    typeof window !== 'undefined' &&
    !window.confirm(
      `Undo check-in for ${badge.name || 'this registrant'}? They will return to Confirmed and their check-in details will be cleared.`,
    )
  ) {
    return
  }
  undoingDeskCheckin.value = true
  checkinMessage.value = ''
  checkinIsError.value = false
  queueBadgeMessage.value = ''
  queueBadgeError.value = false
  try {
    await api.post(`/api/events/${id}/check-in/undo`, {
      registration_id: badge.registrationId,
    })
    checkinBadge.value = null
    checkinMessage.value = `Check-in undone for ${badge.name || 'Registrant'} — status restored to Confirmed.`
    await Promise.all([refresh(), loadRollups()])
  } catch (cause) {
    checkinIsError.value = true
    checkinMessage.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not undo that check-in.'
  } finally {
    undoingDeskCheckin.value = false
  }
}

async function updateSelectedStatus(): Promise<void> {
  const ids = [...selectedRegs.value]
  if (ids.length === 0) return
  bulkUpdating.value = true
  bulkMessage.value = ''
  let updated = 0
  let skipped = 0
  try {
    for (const rowId of ids) {
      try {
        await api.patch(`/api/events/registrations/${rowId}`, {
          registration_status: bulkStatus.value,
        })
        updated += 1
      } catch (cause) {
        if (cause instanceof ApiRequestError) skipped += 1
        else throw cause
      }
    }
    bulkMessage.value = `${updated} updated${skipped ? `, ${skipped} skipped` : ''}.`
    selectedRegs.value = new Set()
    await refresh()
  } finally {
    bulkUpdating.value = false
  }
}

async function updateSelectedCategory(): Promise<void> {
  const ids = [...selectedRegs.value]
  if (ids.length === 0) return
  bulkUpdating.value = true
  bulkMessage.value = ''
  let updated = 0
  let skipped = 0
  try {
    for (const rowId of ids) {
      try {
        await api.patch(`/api/events/registrations/${rowId}`, {
          participant_category: bulkCategory.value,
        })
        updated += 1
      } catch (cause) {
        if (cause instanceof ApiRequestError) skipped += 1
        else throw cause
      }
    }
    bulkMessage.value = `${updated} updated${skipped ? `, ${skipped} skipped` : ''}.`
    selectedRegs.value = new Set()
    await refresh()
  } finally {
    bulkUpdating.value = false
  }
}

/* Mass tag add/remove (0129 multi-tag). The primary category stays on its own
 * control above; tags layer on top so a volunteer can also be a speaker.
 * Each row goes through the single-registration route, which drops the
 * primary value from the tag set so the two can never disagree. */
const bulkTag = ref<ParticipantCategory>('speaker')
async function updateSelectedTags(mode: 'add' | 'remove'): Promise<void> {
  const ids = [...selectedRegs.value]
  if (ids.length === 0) return
  const byId = new Map(
    (event.value?.registrations ?? []).map((row: RegistrationRow) => [row.id, row]),
  )
  bulkUpdating.value = true
  bulkMessage.value = ''
  let updated = 0
  let skipped = 0
  try {
    for (const rowId of ids) {
      try {
        const row = byId.get(rowId)
        const current = new Set(row?.extra_categories ?? [])
        if (mode === 'add') current.add(bulkTag.value)
        else current.delete(bulkTag.value)
        await api.patch(`/api/events/registrations/${rowId}`, {
          extra_categories: [...current],
        })
        updated += 1
      } catch (cause) {
        if (cause instanceof ApiRequestError) skipped += 1
        else throw cause
      }
    }
    bulkMessage.value = `${updated} updated${skipped ? `, ${skipped} skipped` : ''}.`
    selectedRegs.value = new Set()
    await refresh()
  } finally {
    bulkUpdating.value = false
  }
}

const regStatusOptions = [
  { label: 'Pending', value: 'pending' },
  { label: 'Confirmed', value: 'confirmed' },
  { label: 'Attended', value: 'attended' },
  { label: 'Waitlisted', value: 'waitlisted' },
  { label: 'Cancelled', value: 'cancelled' },
  { label: 'No show', value: 'no_show' },
]

/* Review item 8: checked-in filter + sort stay to 2–3 options. */
const regCheckinOptions = [
  { label: 'Checked in', value: 'in' },
  { label: 'Not yet', value: 'not' },
]

/* AFC-867: branch + age-group narrow existing fields (scoped branches
 * already loaded for the hero; no new endpoint). */
const regBranchOptions = computed(() => [
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const regCategoryOptions = computed(() => [
  ...PARTICIPANT_CATEGORIES.map((value) => ({
    label: PARTICIPANT_CATEGORY_LABELS[value],
    value,
  })),
])

const regAgeGroupOptions = [
  { label: 'Adult', value: 'adult' },
  { label: 'Youth', value: 'youth' },
  { label: 'Teen', value: 'teen' },
  { label: 'Child', value: 'child' },
  { label: 'Unknown', value: 'unknown' },
]

const regSortOptions = [
  { label: 'Newest first', value: 'newest' },
  { label: 'Oldest first', value: 'oldest' },
  { label: 'Name A–Z', value: 'name' },
]

/* ---------- Actions (unchanged paths) ---------- */

async function setStatus(status: 'published' | 'closed' | 'cancelled'): Promise<void> {
  savingStatus.value = true
  actionError.value = ''
  try {
    await api.patch(`/api/events/${id}`, { status })
    await refresh()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not update event'
  } finally {
    savingStatus.value = false
  }
}

async function copyPublicLink(): Promise<void> {
  try {
    await navigator.clipboard.writeText(
      new URL(publicLink.value, window.location.origin).toString(),
    )
  } catch {
    /* Clipboard unavailable — the visible link text is still copyable. */
  }
}

async function loadRollups(): Promise<void> {
  if (!canReadRegistrations.value) {
    rollups.value = null
    return
  }
  try {
    const result = await api.get<{ data: RegistrationRollups }>(
      `/api/events/${id}/rollups`,
    )
    rollups.value = result.data
  } catch {
    rollups.value = null
  }
}

async function checkIn(): Promise<void> {
  const ticket = checkinTicket.value.trim()
  const name = checkinName.value.trim()
  checkinMessage.value = ''
  checkinBadge.value = null
  queueBadgeMessage.value = ''
  queueBadgeError.value = false
  if ((ticket === '') === (name === '')) {
    checkinIsError.value = true
    checkinMessage.value = 'Enter either a ticket code or a name — not both.'
    return
  }
  checkingIn.value = true
  try {
    const sessionPayload =
      checkinSession.value !== 'arrival' ? { session_id: checkinSession.value } : {}
    const result = await api.post<{
      data: Record<string, unknown>
      meta: {
        already: boolean
        room?: {
          name: string
          room_code?: string | null
          building: string | null
          notes: string | null
        } | null
        auto_allocated?: boolean
        room_allocation_message?: string | null
        session?: {
          id: string
          name: string | null
          recorded?: boolean
          already?: boolean
          recordedAt?: string | null
          returned?: boolean
          returnedAt?: string | null
          afterCheckout?: boolean
          checkoutAt?: string | null
        } | null
      }
    }>(
      `/api/events/${id}/check-in`,
      ticket !== ''
        ? {
            ticket_code: ticket,
            accommodation_needed: checkinAccommodation.value,
            ...(checkinAccommodationOverride.value
              ? { accommodation_override: true }
              : {}),
            ...sessionPayload,
            ...(checkinStation.value ? { station: checkinStation.value } : {}),
          }
        : {
            name,
            accommodation_needed: checkinAccommodation.value,
            ...(checkinAccommodationOverride.value
              ? { accommodation_override: true }
              : {}),
            ...sessionPayload,
            ...(checkinStation.value ? { station: checkinStation.value } : {}),
          },
    )
    checkinIsError.value = false
    const display =
      ((result.data.person_name as string | undefined) ??
        (result.data.registrant_first_name as string | undefined) ??
        ticket) ||
      name
    if (!result.meta.already) {
      deviceCheckins.value = [
        { name: String(display), at: new Date().toLocaleTimeString() },
        ...deviceCheckins.value,
      ].slice(0, 50)
    }
    const room = result.meta.room
    const roomText = room
      ? ` Room: ${room.name}${room.room_code ? ` (${room.room_code})` : ''}${room.building ? ` · ${room.building}` : ''}.`
      : result.meta.room_allocation_message
        ? ` Room not allocated: ${result.meta.room_allocation_message}`
        : ''
    const sessionInfo = result.meta.session
    let checkinSummary = result.meta.already
      ? 'Already checked in — no change made.'
      : 'Checked in and marked attended.'
    if (sessionInfo?.returned) {
      checkinSummary = `Return recorded — ${String(display)} marked back from ${sessionInfo.name ?? 'session'} at ${formatCheckTime(sessionInfo.returnedAt)}.`
    } else if (sessionInfo?.afterCheckout) {
      checkinSummary = `Already returned from ${sessionInfo.name ?? 'session'} — repeat scan logged for the audit trail.`
    } else if (sessionInfo?.recorded && sessionInfo?.already) {
      checkinSummary = `Already in ${sessionInfo.name ?? 'session'} — no duplicate attendance recorded.`
    } else if (sessionInfo?.recorded) {
      checkinSummary = `${result.meta.already ? 'Already checked in — added to ' : 'Checked in — added to '}${sessionInfo.name ?? 'session'}${sessionInfo.recordedAt ? ` at ${formatCheckTime(sessionInfo.recordedAt)}` : ''}.`
    }
    checkinMessage.value = checkinSummary + roomText
    checkinBadge.value = {
      registrationId: String(result.data.id ?? ''),
      ticket: String(result.data.ticket_code ?? ticket),
      name: String(display),
      category: String(result.data.participant_category ?? ''),
      branch: String(result.data.branch_name ?? ''),
      team: String(result.data.team_name ?? ''),
      roomCode: room?.room_code ?? '',
      roomName: room?.name ?? '',
      at: new Date().toISOString(),
    }
    if (!result.meta.already && checkinBadge.value.registrationId) {
      queueingBadge.value = true
      try {
        const badge = await queueBadgeForRegistration(checkinBadge.value.registrationId)
        queueBadgeMessage.value = badge.message
        queueBadgeError.value = false
      } catch (badgeCause) {
        queueBadgeError.value = true
        queueBadgeMessage.value =
          badgeCause instanceof ApiRequestError
            ? badgeCause.message
            : 'Could not queue badge print.'
      } finally {
        queueingBadge.value = false
      }
    }
    checkinTicket.value = ''
    checkinName.value = ''
    checkinAccommodationOverride.value = false
    checkinRefreshTick.value += 1
    await Promise.all([refresh(), loadRollups()])
  } catch (cause) {
    checkinIsError.value = true
    checkinMessage.value =
      cause instanceof ApiRequestError ? cause.message : 'Check-in failed.'
  } finally {
    checkingIn.value = false
  }
}

async function queueBadgePrint(): Promise<void> {
  if (!checkinBadge.value?.registrationId) return
  queueingBadge.value = true
  queueBadgeMessage.value = ''
  queueBadgeError.value = false
  try {
    const result = await api.post<{
      data: { status: string }
      meta?: { duplicate?: boolean }
    }>(`/api/events/${id}/print-jobs`, {
      registration_id: checkinBadge.value.registrationId,
      source: 'staff',
    })
    queueBadgeMessage.value = result.meta?.duplicate
      ? result.data.status === 'printed'
        ? 'Badge already printed for this participant.'
        : `Badge already ${result.data.status} in the print queue.`
      : 'Badge queued — the agent will print it automatically.'
  } catch (cause) {
    queueBadgeError.value = true
    queueBadgeMessage.value =
      cause instanceof Error ? cause.message : 'Could not queue badge print.'
  } finally {
    queueingBadge.value = false
  }
}

/* Unit reports headcount capture (AFC-757): aggregate session headcounts
   recorded through the existing capture endpoint — no new backend. Totals
   below are display totals (AFC-859): the split-aggregate SUM where at
   least one attendance_counts row exists, else the stored headcount_total.
   attendance-flows.md S2 owns the canonical rule; the Flow attendance.total
   owns the derived total_headcount. */
interface UnitSessionRow {
  id: string
  session_date: string
  session_type: string
  session_name: string
  headcount_total: number | null
  split_total: number | null
}
interface UnitServiceType {
  key: string
  label: string
  categories: string[] | string
  supports_sex_split?: boolean
}
const unitSessions = ref<UnitSessionRow[]>([])
const unitTypes = ref<UnitServiceType[]>([])
const unitLoading = ref(false)
const unitLoaded = ref(false)
const unitDate = ref('')
const unitType = ref('')
const unitName = ref('')
/**
 * Picked session (AFC-827). Empty means a brand-new session typed below;
 * otherwise the date/type/name auto-fill from the programme's session list
 * and the save targets that session (no twin is created).
 */
const unitSessionId = ref('')
const unitCats = ref<string[]>([])
const unitSplit = ref(true)
const unitCounts = ref<Record<string, { male: number | null; female: number | null }>>({})
const unitOtherLabel = ref('')
const unitSaving = ref(false)
const showHeadcountForm = ref(false)
const unitMessage = ref('')
const unitIsError = ref(false)
/**
 * Display total (AFC-859): split-aggregate SUM where at least one split
 * row exists, else the legacy stored headcount_total. Null when both are
 * absent — the table renders an em dash and the grand total treats it as 0.
 */
function unitDisplayTotal(row: UnitSessionRow): number | null {
  if (typeof row.split_total === 'number') return row.split_total
  return row.headcount_total
}
const unitTotal = computed(() =>
  unitSessions.value.reduce(
    (sum: number, row: UnitSessionRow) => sum + (unitDisplayTotal(row) ?? 0),
    0,
  ),
)

/**
 * Event attendance breakdown by sex and age band (owner feedback 2026-12-02).
 * Ticket check-in is the event-level truth; Unit reports owns the session
 * headcount captures. Facilitators are identified by participant type before
 * the age band so a speaker is not double-counted as Youth/Adult.
 */
interface AttendanceBreakdownRow {
  label: string
  male: number
  female: number
  total: number
}

const attendanceBreakdown = computed<AttendanceBreakdownRow[]>(() => {
  const rows: AttendanceBreakdownRow[] = [
    { label: 'Children', male: 0, female: 0, total: 0 },
    { label: 'Teenagers', male: 0, female: 0, total: 0 },
    { label: 'Youth', male: 0, female: 0, total: 0 },
    { label: 'Adult (Senior Friends)', male: 0, female: 0, total: 0 },
    { label: 'Facilitator', male: 0, female: 0, total: 0 },
    { label: 'Unspecified', male: 0, female: 0, total: 0 },
  ]
  const byLabel = new Map(rows.map((row) => [row.label, row]))
  for (const registration of event.value?.registrations ?? []) {
    if (registration.registration_status !== 'attended') continue
    const category = registration.participant_category ?? 'participant'
    let label = 'Unspecified'
    if (category === 'speaker' || category === 'volunteer' || category === 'guest') {
      label = 'Facilitator'
    } else if (category === 'senior_friend' || registration.age_group === 'adult') {
      label = 'Adult (Senior Friends)'
    } else if (registration.age_group === 'child') {
      label = 'Children'
    } else if (registration.age_group === 'teen') {
      label = 'Teenagers'
    } else if (registration.age_group === 'youth') {
      label = 'Youth'
    }
    const row = byLabel.get(label)
    if (!row) continue
    if (registration.gender === 'male') row.male += 1
    else if (registration.gender === 'female') row.female += 1
    row.total += 1
  }
  return rows
})

const sessionAttendanceStats = computed(() =>
  unitSessions.value
    .map((row: UnitSessionRow) => ({
      id: String(row.id),
      name: row.session_name,
      date: row.session_date,
      total: unitDisplayTotal(row),
    }))
    .filter(
      (row: {
        total: number | null
      }): row is {
        id: string
        name: string
        date: string
        total: number
      } => typeof row.total === 'number',
    ),
)

const averageSessionAttendance = computed(() => {
  if (sessionAttendanceStats.value.length === 0) return 0
  const sum = sessionAttendanceStats.value.reduce(
    (total: number, row: { total: number }) => total + row.total,
    0,
  )
  return Math.round((sum / sessionAttendanceStats.value.length) * 10) / 10
})

const attendanceBreakdownTotals = computed(() =>
  attendanceBreakdown.value.reduce(
    (
      totals: { male: number; female: number; total: number },
      row: AttendanceBreakdownRow,
    ) => ({
      male: totals.male + row.male,
      female: totals.female + row.female,
      total: totals.total + row.total,
    }),
    { male: 0, female: 0, total: 0 },
  ),
)
const unitSessionItems = computed(() =>
  unitSessions.value.map((row: UnitSessionRow) => ({
    label: `${row.session_date} · ${row.session_name}${
      unitDisplayTotal(row) !== null ? ' · recorded' : ''
    }`,
    value: String(row.id),
  })),
)

/** Display label for a category key (AFC-835). */
function unitCatLabel(key: string): string {
  if (key === 'avs') return 'AVS'
  if (key === 'other') return 'Other (describe below)'
  return key
    .split('_')
    .map((part) => (part.length > 0 ? part[0]!.toUpperCase() + part.slice(1) : part))
    .join(' ')
}

/** Default rows (AFC-835): Adult, Youth, Children, Visitors where offered. */
const UNIT_DEFAULT_CATS = ['adults', 'youth', 'children', 'visitors']

function unitPickSession(id: string): void {
  unitSessionId.value = id
  if (id === '') return
  const picked = unitSessions.value.find((row: UnitSessionRow) => String(row.id) === id)
  if (!picked) return
  unitDate.value = picked.session_date
  unitName.value = picked.session_name
  if (unitTypes.value.some((row: UnitServiceType) => row.key === picked.session_type)) {
    unitPickType(picked.session_type)
  } else {
    // A programme format (panel, talk, Q&A) has no church-service split
    // definition. Capture its headcount under the event defaults instead of
    // rendering an empty category list.
    unitPickType('event')
  }
}
function unitCategoriesOf(entry: UnitServiceType): string[] {
  if (Array.isArray(entry.categories)) return entry.categories.map(String)
  try {
    const parsed: unknown = JSON.parse(entry.categories)
    return Array.isArray(parsed) ? parsed.map(String) : []
  } catch {
    return []
  }
}
async function loadUnitData(): Promise<void> {
  if (unitLoading.value) return
  unitLoading.value = true
  try {
    const [sessions, types] = await Promise.all([
      api.get<{ data: UnitSessionRow[] }>('/api/attendance', {
        query: { event: id, limit: -1 },
      }),
      api.get<{ data: UnitServiceType[] }>('/api/attendance/service-types'),
    ])
    unitSessions.value = sessions.data ?? []
    unitTypes.value = types.data ?? []
    if (unitSessionId.value === '' && unitSessions.value.length > 0) {
      unitPickSession(String(unitSessions.value[0].id))
    }
    unitLoaded.value = true
  } catch (cause) {
    unitMessage.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not load sessions.'
    unitIsError.value = true
  } finally {
    unitLoading.value = false
  }
}
function unitPickType(key: string): void {
  unitType.value = key
  const entry = unitTypes.value.find((row: UnitServiceType) => row.key === key)
  const cats = entry ? unitCategoriesOf(entry) : []
  // AFC-806 staging feedback: the event Attendance tab must offer the
  // children category even if a stale service-type definition omits it.
  const offered =
    key === 'event' && !cats.includes('children') ? ['children', ...cats] : cats
  // AFC-835: default rows are Adult/Youth/Children/Visitors where offered;
  // the rest wait in the add-row picker. Fall back to the full offered set
  // when none of the defaults is present.
  const defaults = UNIT_DEFAULT_CATS.filter((cat) => offered.includes(cat))
  unitCats.value = defaults.length > 0 ? defaults : [...offered]
  unitSplit.value = entry?.supports_sex_split !== false
  unitCounts.value = {}
}

const unitAddableCats = computed(() => {
  const entry = unitTypes.value.find((row: UnitServiceType) => row.key === unitType.value)
  const cats = entry ? unitCategoriesOf(entry) : []
  return cats.filter((cat: string) => !unitCats.value.includes(cat))
})

const unitAddableItems = computed(() =>
  unitAddableCats.value.map((cat: string) => ({ label: unitCatLabel(cat), value: cat })),
)

function unitAddCategory(key: string): void {
  if (key !== '' && !unitCats.value.includes(key))
    unitCats.value = [...unitCats.value, key]
}

function unitRemoveCategory(key: string): void {
  unitCats.value = unitCats.value.filter((cat: string) => cat !== key)
  const counts = { ...unitCounts.value }
  Reflect.deleteProperty(counts, key)
  unitCounts.value = counts
}
async function submitUnitCapture(): Promise<void> {
  unitMessage.value = ''
  if (unitSessionId.value === '') {
    unitIsError.value = true
    unitMessage.value =
      'Choose a session created in the Schedule tab. Attendance does not create sessions.'
    return
  }
  if (unitDate.value === '' || unitType.value === '' || unitName.value.trim() === '') {
    unitIsError.value = true
    unitMessage.value = 'Pick a scheduled session before recording the headcount.'
    return
  }
  if (unitCats.value.includes('other') && unitOtherLabel.value.trim() === '') {
    unitIsError.value = true
    unitMessage.value = 'Name the Other category before saving.'
    return
  }
  const rows: Array<{
    category: string
    sex: string
    count: number
    category_other_label?: string
  }> = []
  for (const category of unitCats.value) {
    const entry = unitCounts.value[category] ?? { male: null, female: null }
    const label = category === 'other' ? unitOtherLabel.value.trim() : undefined
    if (unitSplit.value) {
      if (typeof entry.male === 'number' && entry.male > 0)
        rows.push({
          category,
          sex: 'male',
          count: entry.male,
          ...(label ? { category_other_label: label } : {}),
        })
      if (typeof entry.female === 'number' && entry.female > 0)
        rows.push({
          category,
          sex: 'female',
          count: entry.female,
          ...(label ? { category_other_label: label } : {}),
        })
    } else if (typeof entry.male === 'number' && entry.male > 0) {
      rows.push({
        category,
        sex: 'unspecified',
        count: entry.male,
        ...(label ? { category_other_label: label } : {}),
      })
    }
  }
  if (rows.length === 0) {
    unitIsError.value = true
    unitMessage.value = 'Enter at least one headcount above zero.'
    return
  }
  unitSaving.value = true
  try {
    await api.post('/api/attendance/capture', {
      event: id,
      branch: event.value?.branch ?? null,
      session_date: unitDate.value,
      session_type: unitType.value,
      session_name: unitName.value.trim(),
      ...(unitSessionId.value !== '' ? { session_id: unitSessionId.value } : {}),
      idempotency_key: crypto.randomUUID(),
      rows,
    })
    unitIsError.value = false
    unitMessage.value = 'Headcount recorded.'
    showHeadcountForm.value = false
    unitCounts.value = {}
    await loadUnitData()
  } catch (cause) {
    unitIsError.value = true
    unitMessage.value =
      cause instanceof ApiRequestError && cause.status === 409
        ? 'Already recorded — no change made.'
        : cause instanceof ApiRequestError
          ? cause.message
          : 'Could not record the headcount.'
  } finally {
    unitSaving.value = false
  }
}
watch(
  [tab, reportSubtab],
  ([nextTab, nextSub]: [TabId, (typeof REPORT_SUBTABS)[number]]) => {
    if (
      canAttendance.value &&
      nextTab === 'reports' &&
      nextSub === 'Attendance' &&
      !unitLoaded.value
    )
      void loadUnitData()
    if (nextTab === 'reports' && nextSub === 'Unit reports') {
      void loadUnitReports()
      if (canReadEventFeedback.value && !eventFeedbackLoaded.value) {
        void loadEventFeedbackRows()
      }
    }
    if (nextTab === 'reports' && nextSub === 'Single report') {
      void loadCombinedReport()
    }
    if (nextTab === 'reports' && nextSub === 'Summary') {
      void loadCheckinSessions()
      if (event.value?.is_series) void loadSeriesReport()
    }
  },
)

function escapeReportHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    const map: Record<string, string> = {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }
    return map[character] ?? character
  })
}

function printSummary(): void {
  const rows = summarySessions.value
    .map((session: (typeof checkinSessions.value)[number]) => {
      const title = escapeReportHtml(
        `${session.session_name || 'Session'} · ${formatDay(session.session_date)}`,
      )
      const attendance =
        session.headcount_total === null || session.headcount_total === undefined
          ? ''
          : `<p class="meta">Attendance: ${session.headcount_total}</p>`
      return `<section><h2>${title}</h2>${attendance}<p>${escapeReportHtml(
        session.summary?.trim() || 'No summary recorded yet.',
      ).replace(/\n/g, '<br>')}</p></section>`
    })
    .join('')
  const win = window.open('', '_blank', 'width=900,height=700')
  if (!win) return
  win.document.write(
    `<!doctype html><html><head><title>${escapeReportHtml(
      String(event.value?.title ?? 'Event'),
    )} — summary</title><style>body{font-family:Arial,sans-serif;color:#111;margin:36px;line-height:1.55}h1{font-size:22px}h2{font-size:16px;margin:0 0 4px}.meta{color:#555;font-size:12px;margin:0 0 6px}section{margin:0 0 18px;page-break-inside:avoid}p{margin:0}</style></head><body><h1>${escapeReportHtml(
      String(event.value?.title ?? 'Event'),
    )}</h1>${rows}</body></html>`,
  )
  win.document.close()
  win.focus()
  win.print()
}

async function copyGeneralSummary(): Promise<void> {
  try {
    await navigator.clipboard.writeText(generalSummary.value)
  } catch {
    /* The report is visible; the user can select it. */
  }
}

/* ---------- Event feedback rows, branch coverage and single report ---------- */
interface EventFeedbackRow {
  id: string
  branch: string | null
  zone: string | null
  branch_name: string | null
  zone_name: string | null
  name: string | null
  message: string | null
  rating: number | null
  answers: Record<string, unknown> | null
  created_at: string
}
interface BranchFeedbackCheck {
  branch: BranchSummary
  count: number
  average: number | null
  last_at: string | null
}
const canReadEventFeedback = computed(() =>
  permissions.can(COLLECTIONS.eventFeedback, 'read'),
)
const eventFeedbackRows = ref<EventFeedbackRow[]>([])
const eventFeedbackLoading = ref(false)
const eventFeedbackError = ref('')
const eventFeedbackLoaded = ref(false)

function openEventFeedbackTab(): void {
  reportSubtab.value = 'Feedback'
  goTab('reports')
}

async function loadEventFeedbackRows(): Promise<void> {
  if (!canReadEventFeedback.value) return
  if (eventFeedbackLoading.value) return
  eventFeedbackLoading.value = true
  eventFeedbackError.value = ''
  try {
    const response = await api.get<{ data: EventFeedbackRow[] }>(
      `/api/events/${id}/feedback`,
    )
    eventFeedbackRows.value = response.data ?? []
    eventFeedbackLoaded.value = true
  } catch (cause) {
    eventFeedbackError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not load feedback.'
  } finally {
    eventFeedbackLoading.value = false
  }
}

const isAreaWideEvent = computed(() => !event.value?.branch)
/** Single-location events are held once, not in every branch (batch 171). */
const isSingleLocationEvent = computed(() => event.value?.single_location === true)
watch(
  isSingleLocationEvent,
  (single: boolean) => {
    if (single && unitReportLevel.value === 'branch') {
      unitReportLevel.value = 'department'
    }
  },
  { immediate: true },
)
const branchFeedbackChecks = computed<BranchFeedbackCheck[]>(() => {
  if (isSingleLocationEvent.value) return []
  const list = (branches.data.value ?? []).filter(
    (branch: BranchSummary) =>
      !event.value?.branch || String(branch.id) === String(event.value.branch),
  )
  return list
    .map((branch: BranchSummary) => {
      const rows = eventFeedbackRows.value.filter(
        (row: EventFeedbackRow) => String(row.branch ?? '') === String(branch.id),
      )
      const rated = rows
        .map((row: EventFeedbackRow) => Number(row.rating ?? 0))
        .filter((rating: number) => rating > 0)
      const average =
        rated.length > 0
          ? Number(
              (
                rated.reduce((sum: number, value: number) => sum + value, 0) /
                rated.length
              ).toFixed(1),
            )
          : null
      const last = rows
        .map((row: EventFeedbackRow) => row.created_at)
        .filter(Boolean)
        .sort()
        .at(-1)
      return {
        branch,
        count: rows.length,
        average,
        last_at: last ?? null,
      }
    })
    .sort((a: BranchFeedbackCheck, b: BranchFeedbackCheck) =>
      a.branch.name.localeCompare(b.branch.name),
    )
})
const branchFeedbackSubmitted = computed(() =>
  branchFeedbackChecks.value.filter((check: BranchFeedbackCheck) => check.count > 0),
)
const branchFeedbackMissing = computed(() =>
  branchFeedbackChecks.value.filter((check: BranchFeedbackCheck) => check.count === 0),
)
const branchFeedbackByBranch = computed(() => {
  const map = new Map<string, BranchFeedbackCheck>()
  for (const check of branchFeedbackChecks.value) {
    map.set(String(check.branch.id), check)
  }
  return map
})
const unassignedFeedbackCount = computed(
  () => eventFeedbackRows.value.filter((row: EventFeedbackRow) => !row.branch).length,
)

const combinedUnitReports = ref<UnitReportRow[]>([])
const combinedLoading = ref(false)
const combinedError = ref('')
const combinedLoaded = ref(false)
const combinedUnitFields = computed<UnitFieldDef[]>(() => {
  const defs = (event.value as { report_fields?: unknown } | null)?.report_fields
  return Array.isArray(defs) && defs.length > 0
    ? (defs as UnitFieldDef[])
    : DEFAULT_UNIT_REPORT_FIELDS.map((field) => ({ ...field }))
})
const combinedTotals = computed(() => {
  const unitRows = combinedUnitReports.value
  const feedback = eventFeedbackRows.value
  const rated = feedback
    .map((row: EventFeedbackRow) => Number(row.rating ?? 0))
    .filter((rating: number) => rating > 0)
  const visitorsRegistered = (event.value?.registrations ?? []).filter(
    (registration: RegistrationRow) =>
      registration.visitor === true && registration.registration_status !== 'cancelled',
  ).length
  const sessionAttendance = sessionAttendanceStats.value.reduce(
    (sum: number, row: { total: number }) => sum + row.total,
    0,
  )
  return {
    unitReports: unitRows.length,
    unitAttendance: unitRows.reduce(
      (sum: number, row: UnitReportRow) => sum + Number(row.attendance ?? 0),
      0,
    ),
    unitBlessings: unitRows.reduce(
      (sum: number, row: UnitReportRow) => sum + Number(row.blessings ?? 0),
      0,
    ),
    unitNewcomers: unitRows.reduce(
      (sum: number, row: UnitReportRow) => sum + Number(row.newcomers ?? 0),
      0,
    ),
    feedbackCount: feedback.length,
    feedbackAverage:
      rated.length > 0
        ? (
            rated.reduce((sum: number, value: number) => sum + value, 0) / rated.length
          ).toFixed(1)
        : null,
    branchCoverage: branchFeedbackChecks.value.length,
    branchSubmitted: branchFeedbackSubmitted.value.length,
    sessionAttendance,
    visitorsRegistered,
  }
})

function combinedAnswerText(value: unknown): string {
  if (Array.isArray(value)) return value.map(String).join(', ')
  if (value === true) return 'Yes'
  if (value === false) return 'No'
  return value === null || value === undefined ? '' : String(value)
}

const combinedReportText = computed(() => {
  const lines: string[] = []
  lines.push(String(event.value?.title ?? 'Event'))
  lines.push(
    `Registered: ${event.value?.registered_count ?? 0} · Checked in: ${event.value?.attended_count ?? 0}`,
  )
  lines.push(
    `Unit/department reports: ${combinedTotals.value.unitReports} · attendance ${combinedTotals.value.unitAttendance} · blessings ${combinedTotals.value.unitBlessings} · newcomers ${combinedTotals.value.unitNewcomers}`,
  )
  lines.push(
    isSingleLocationEvent.value
      ? `Feedback: ${combinedTotals.value.feedbackCount} response(s) · single-location event (branch coverage not tracked)`
      : `Feedback: ${combinedTotals.value.feedbackCount} response(s) · branch coverage ${combinedTotals.value.branchSubmitted}/${combinedTotals.value.branchCoverage}`,
  )
  lines.push(
    `Session attendance: ${combinedTotals.value.sessionAttendance} · visitors registered: ${combinedTotals.value.visitorsRegistered}`,
  )
  if (canExpenses.value) {
    lines.push(
      `Finance: income ${formatMoney(incomeTotal.value)} · gross spent ${formatMoney(spentTotal.value)} · departmental returns ${formatMoney(departmentalReturnTotal.value)} · net actual ${formatMoney(netActualTotal.value)} · balance ${formatMoney(financeBalance.value)} · budget planned ${formatMoney(budgetTotals.value.planned)}`,
    )
  }
  lines.push('')
  lines.push('UNIT / DEPARTMENT REPORTS')
  if (combinedUnitReports.value.length === 0) lines.push('No unit reports recorded.')
  for (const row of combinedUnitReports.value) {
    lines.push(
      `${formatDay(row.day)} · ${row.level} · ${row.unit_label} — attendance ${row.attendance}, blessings ${row.blessings}, newcomers ${row.newcomers}`,
    )
    for (const field of combinedUnitFields.value) {
      const answer = combinedAnswerText(row.answers?.[field.key])
      if (answer) lines.push(`  ${field.label}: ${answer}`)
    }
  }
  lines.push('')
  lines.push('BRANCH FEEDBACK SUBMISSIONS')
  if (isSingleLocationEvent.value) {
    lines.push('Single-location event — branch-by-branch completeness is not tracked.')
  } else if (branchFeedbackChecks.value.length === 0) {
    lines.push('No branch list available.')
  }
  for (const check of branchFeedbackChecks.value) {
    lines.push(
      `${check.branch.name}: ${check.count} response(s)${check.average ? ` · average ${check.average}/5` : ''}`,
    )
  }
  if (branchFeedbackMissing.value.length > 0) {
    lines.push(
      `Yet to submit: ${branchFeedbackMissing.value.map((check: BranchFeedbackCheck) => check.branch.name).join(', ')}`,
    )
  }
  if (eventFeedbackRows.value.length > 0) {
    lines.push('')
    lines.push('FEEDBACK RESPONSES')
    for (const row of eventFeedbackRows.value) {
      lines.push(
        `${row.branch_name ?? 'No branch'} · ${row.name ?? 'Anonymous'}${row.rating ? ` · ${row.rating}/5` : ''} · ${row.created_at.slice(0, 10)}`,
      )
      if (row.message) lines.push(`  ${row.message}`)
      for (const [key, value] of Object.entries(row.answers ?? {})) {
        const answer = combinedAnswerText(value)
        if (answer) lines.push(`  ${key}: ${answer}`)
      }
    }
  }
  return lines.join('\n')
})

async function loadCombinedReport(): Promise<void> {
  if (combinedLoading.value) return
  combinedLoading.value = true
  combinedError.value = ''
  try {
    const tasks: Array<Promise<unknown>> = [
      api
        .get<{ data: UnitReportRow[] }>(`/api/events/${id}/unit-reports`)
        .then((response) => {
          combinedUnitReports.value = response.data ?? []
        }),
      loadEventFeedbackRows(),
      loadCheckinSessions(),
    ]
    if (canAttendance.value) tasks.push(loadUnitData())
    if (canExpenses.value) {
      tasks.push(loadExpenses(), loadFinances(), loadBudgets())
    }
    await Promise.all(tasks.map((task) => task.catch(() => null)))
    combinedLoaded.value = true
  } catch (cause) {
    combinedError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not load the single report.'
  } finally {
    combinedLoading.value = false
  }
}

async function copyCombinedReport(): Promise<void> {
  try {
    await navigator.clipboard.writeText(combinedReportText.value)
  } catch {
    /* visible on screen for manual copy */
  }
}

function printCombinedReport(): void {
  const win = window.open('', '_blank', 'width=900,height=700')
  if (!win) return
  win.document.write(
    `<!doctype html><html><head><title>${escapeReportHtml(String(event.value?.title ?? 'Event'))} — single report</title><style>body{font-family:Arial,sans-serif;color:#111;margin:36px;line-height:1.5}pre{white-space:pre-wrap;font-family:Arial,sans-serif;font-size:13px}</style></head><body><pre>${escapeReportHtml(combinedReportText.value)}</pre></body></html>`,
  )
  win.document.close()
  win.focus()
  win.print()
}

onMounted(() => {
  if (canReadEventFeedback.value) void loadEventFeedbackRows()
  void loadSeriesOccurrences()
  void loadRollups()
  void loadInviteStats()
  void loadCheckinSessions()
  if (canAttendance.value) void loadUnitData()
  if (canExpenses.value) void loadExpenses()
  if (canExpenses.value) void loadFinances()
  maybeStartDevicePolling()
})

onBeforeUnmount(() => {
  stopDevicePolling()
})

async function duplicateEvent(): Promise<void> {
  if (duplicating.value) return
  duplicating.value = true
  actionError.value = ''
  try {
    const response = await api.post<{
      data: { id: string }
      meta: { sessions_copied: number; sessions_error: string | null }
    }>(`/api/events/${id}/duplicate`, {})
    await router.push(`/events/${response.data.id}`)
  } catch (cause) {
    actionError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not copy that programme.'
  } finally {
    duplicating.value = false
  }
}

function openDeleteEvent(): void {
  deleteConfirmText.value = ''
  deleteEventError.value = ''
  showDeleteEvent.value = true
}

async function deleteEvent(): Promise<void> {
  if (deletingEvent.value) return
  const title = String(event.value?.title ?? '').trim()
  if (deleteConfirmText.value.trim() !== title) {
    deleteEventError.value = 'Type the event title exactly to confirm.'
    return
  }
  deletingEvent.value = true
  deleteEventError.value = ''
  try {
    await api.remove(`/api/events/${id}`)
    showDeleteEvent.value = false
    await router.push('/events')
  } catch (cause) {
    deleteEventError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not delete that programme.'
  } finally {
    deletingEvent.value = false
  }
}

async function afterRegistrationSaved(message?: string): Promise<void> {
  selectedRegs.value = new Set()
  if (message) registrationActionMessage.value = message
  await Promise.all([refresh(), loadRollups()])
}

/* ---------- Planning tab: minutes (Markdown) and generated tasks ---------- */
interface EventMinute {
  id: string
  title: string
  meeting_date: string
  body_markdown: string
  status: string
  created_at: string
}
const planningSubtab = ref<'minutes' | 'tasks'>('minutes')
const minutes = ref<EventMinute[]>([])
const minutesLoading = ref(false)
const minutesError = ref('')
const minutesSaving = ref(false)
const minutesNotice = ref('')
const editingMinute = ref<string | null>(null)
const minuteForm = reactive({
  title: '',
  meeting_date: new Date().toISOString().slice(0, 10),
  body_markdown: '',
})

const generatedPreview = computed(
  () =>
    minuteForm.body_markdown
      .split('\n')
      .filter((line: string) => /^[-*]\s*\[ \]/.test(line.trim())).length,
)

async function loadMinutes(): Promise<void> {
  minutesLoading.value = true
  minutesError.value = ''
  try {
    const response = await api.get<{ data: EventMinute[] }>(`/api/events/${id}/minutes`)
    minutes.value = response.data
  } catch (cause) {
    minutesError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not load the minutes.'
  } finally {
    minutesLoading.value = false
  }
}

const showMinuteForm = ref(false)
const viewingMinute = ref<EventMinute | null>(null)
const viewingMinuteHtml = computed(() =>
  viewingMinute.value ? renderMarkdownSafe(viewingMinute.value.body_markdown ?? '') : '',
)
function openNewMinute(): void {
  newMinute()
  showMinuteForm.value = true
}
function viewMinute(minute: EventMinute): void {
  viewingMinute.value = minute
}

function editViewingMinute(): void {
  if (!viewingMinute.value) return
  const minute = viewingMinute.value
  viewingMinute.value = null
  editMinute(minute)
}

function newMinute(): void {
  editingMinute.value = null
  minuteForm.title = ''
  minuteForm.meeting_date = new Date().toISOString().slice(0, 10)
  minuteForm.body_markdown = ''
  minutesNotice.value = ''
}

function editMinute(minute: EventMinute): void {
  showMinuteForm.value = true
  editingMinute.value = minute.id
  minuteForm.title = minute.title
  minuteForm.meeting_date = minute.meeting_date
  minuteForm.body_markdown = minute.body_markdown
  minutesNotice.value = ''
}

async function saveMinute(): Promise<void> {
  if (minutesSaving.value) return
  if (!minuteForm.title.trim()) {
    minutesError.value = 'Give the minutes a title.'
    return
  }
  minutesSaving.value = true
  minutesError.value = ''
  try {
    if (editingMinute.value) {
      await api.patch(`/api/events/${id}/minutes/${editingMinute.value}`, {
        title: minuteForm.title.trim(),
        body_markdown: minuteForm.body_markdown,
      })
    } else {
      const response = await api.post<{ data: EventMinute }>(
        `/api/events/${id}/minutes`,
        {
          title: minuteForm.title.trim(),
          meeting_date: minuteForm.meeting_date,
          body_markdown: minuteForm.body_markdown,
        },
      )
      editingMinute.value = response.data.id
    }
    showMinuteForm.value = false
    minutesNotice.value = 'Minutes saved.'
    await loadMinutes()
  } catch (cause) {
    minutesError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not save the minutes.'
  } finally {
    minutesSaving.value = false
  }
}

async function generateTasksFromMinute(minute: EventMinute): Promise<void> {
  minutesSaving.value = true
  minutesError.value = ''
  minutesNotice.value = ''
  try {
    const response = await api.post<{ data: { created: number } }>(
      `/api/events/${id}/minutes/${minute.id}/generate-tasks`,
      {},
    )
    minutesNotice.value = `${response.data.created} pending task${
      response.data.created === 1 ? '' : 's'
    } created from the minutes.`
  } catch (cause) {
    minutesError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not generate tasks from the minutes.'
  } finally {
    minutesSaving.value = false
  }
}

/* ---------- Teams tab (2026-12-04 board batch) ---------- */
interface EventTeamRow {
  id: string
  name: string
  color_name: string | null
  color_hex: string | null
  gender_scope: 'mixed' | 'male' | 'female'
  sort: number
  member_count: number
}
interface TeamParticipant {
  id: string
  name: string
  person: string | null
  gender: string
  registration_status: string
  team: string | null
  team_role: 'member' | 'leader' | 'assistant'
}
const TEAM_SUGGESTIONS = [
  { name: 'Jasper', color_name: 'Red', color_hex: '#C0392B' },
  { name: 'Topaz', color_name: 'Gold', color_hex: '#D4A017' },
  { name: 'Emerald', color_name: 'Green', color_hex: '#1E8449' },
  { name: 'Sapphire', color_name: 'Blue', color_hex: '#1F4E9C' },
  { name: 'Amethyst', color_name: 'Purple', color_hex: '#7D3C98' },
  { name: 'Onyx', color_name: 'Black', color_hex: '#1C1C1C' },
  { name: 'Ruby', color_name: 'Crimson', color_hex: '#9B111E' },
  { name: 'Pearl', color_name: 'White', color_hex: '#F5F5F5' },
]
const teams = ref<EventTeamRow[]>([])
const teamParticipants = ref<TeamParticipant[]>([])
const teamsLoading = ref(false)
const teamsError = ref('')
const teamNotice = ref('')
const teamSaving = ref(false)
const teamAssigning = ref(false)
const teamNotifying = ref(false)
const teamForm = reactive({
  name: '',
  color_name: '',
  color_hex: '#C0392B',
  gender_scope: 'mixed' as 'mixed' | 'male' | 'female',
})
const editingTeam = ref<EventTeamRow | null>(null)
const teamEditSaving = ref(false)
const teamEditError = ref('')
const teamEditForm = reactive({
  name: '',
  color_name: '',
  color_hex: '#C0392B',
  gender_scope: 'mixed' as 'mixed' | 'male' | 'female',
})

function openTeamEdit(team: EventTeamRow): void {
  editingTeam.value = team
  teamEditError.value = ''
  teamEditForm.name = team.name
  teamEditForm.color_name = team.color_name ?? ''
  teamEditForm.color_hex = team.color_hex ?? '#C0392B'
  teamEditForm.gender_scope = team.gender_scope
}

async function saveTeamEdit(): Promise<void> {
  if (!editingTeam.value) return
  teamEditSaving.value = true
  teamEditError.value = ''
  try {
    await api.patch(`/api/events/${id}/teams/${editingTeam.value.id}`, {
      name: teamEditForm.name.trim(),
      color_name: teamEditForm.color_name.trim(),
      color_hex: teamEditForm.color_hex,
      gender_scope: teamEditForm.gender_scope,
    })
    editingTeam.value = null
    await loadTeams()
  } catch (cause) {
    teamEditError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not save the team.'
  } finally {
    teamEditSaving.value = false
  }
}

async function setParticipantRole(
  participant: TeamParticipant,
  role: string,
): Promise<void> {
  try {
    await api.post(`/api/events/${id}/teams/role`, {
      registration: participant.id,
      role,
    })
    await loadTeams()
  } catch (cause) {
    teamsError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not set that team role.'
  }
}

const teamOptions = computed(() => [
  { label: 'No team', value: '' },
  ...teams.value.map((team: EventTeamRow) => ({
    label: `${team.name}${team.color_name ? ` — ${team.color_name}` : ''}`,
    value: team.id,
  })),
])

async function loadTeams(): Promise<void> {
  teamsLoading.value = true
  teamsError.value = ''
  try {
    const response = await api.get<{
      data: { teams: EventTeamRow[]; participants: TeamParticipant[] }
    }>(`/api/events/${id}/teams`)
    teams.value = response.data.teams
    teamParticipants.value = response.data.participants
  } catch (cause) {
    teamsError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not load the teams.'
  } finally {
    teamsLoading.value = false
  }
}

watch(
  tab,
  (next: TabId) => {
    if (next === 'materials') void loadHandouts()
    if (next === 'checkin' && canDevices.value) {
      void loadDevices()
    }
    maybeStartDevicePolling()
    if (next === 'flyer' && !flyerLoaded.value) void loadFlyer()
    if (next === 'registrations') void loadTeams()
    if (next === 'planning') void loadMinutes()
  },
  { immediate: true },
)

async function createTeam(): Promise<void> {
  if (teamSaving.value) return
  if (!teamForm.name.trim()) {
    teamsError.value = 'Give the team a name.'
    return
  }
  teamSaving.value = true
  teamsError.value = ''
  try {
    await api.post(`/api/events/${id}/teams`, {
      name: teamForm.name.trim(),
      color_name: teamForm.color_name.trim(),
      color_hex: teamForm.color_hex,
      gender_scope: teamForm.gender_scope,
    })
    teamForm.name = ''
    teamForm.color_name = ''
    await loadTeams()
  } catch (cause) {
    teamsError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not create that team.'
  } finally {
    teamSaving.value = false
  }
}

async function addSuggestedTeams(): Promise<void> {
  if (teamSaving.value) return
  teamSaving.value = true
  teamsError.value = ''
  const existing = new Set(
    teams.value.map((team: EventTeamRow) => team.name.toLowerCase()),
  )
  try {
    for (const suggestion of TEAM_SUGGESTIONS) {
      if (existing.has(suggestion.name.toLowerCase())) continue
      await api.post(`/api/events/${id}/teams`, {
        ...suggestion,
        gender_scope: teamForm.gender_scope,
      })
    }
    await loadTeams()
    teamNotice.value = 'Suggested precious-stone teams added.'
  } catch (cause) {
    teamsError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not add suggested teams.'
  } finally {
    teamSaving.value = false
  }
}

async function deleteTeam(team: EventTeamRow): Promise<void> {
  if (teamSaving.value) return
  teamSaving.value = true
  teamsError.value = ''
  try {
    await api.remove(`/api/events/${id}/teams/${team.id}`)
    await loadTeams()
  } catch (cause) {
    teamsError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not delete that team.'
  } finally {
    teamSaving.value = false
  }
}

async function autoAssignTeams(): Promise<void> {
  if (teamAssigning.value) return
  teamAssigning.value = true
  teamsError.value = ''
  teamNotice.value = ''
  try {
    const response = await api.post<{ data: { assigned: number; teams: number } }>(
      `/api/events/${id}/teams/assign`,
      { auto: true },
    )
    teamNotice.value = `${response.data.assigned} participants assigned across ${response.data.teams} teams.`
    await loadTeams()
  } catch (cause) {
    teamsError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not assign teams.'
  } finally {
    teamAssigning.value = false
  }
}

async function emailTeams(): Promise<void> {
  if (teamNotifying.value) return
  teamNotifying.value = true
  teamsError.value = ''
  teamNotice.value = ''
  try {
    const response = await api.post<{
      data: {
        sent: number
        skipped: number
        failed_names: string[]
        whatsapp_sent?: number
        whatsapp_skipped?: number
      }
    }>(`/api/events/${id}/teams/notify`, {})
    teamNotice.value =
      `${response.data.sent} team email${response.data.sent === 1 ? '' : 's'} sent` +
      (response.data.whatsapp_sent ? ` · ${response.data.whatsapp_sent} WhatsApp` : '') +
      (response.data.skipped > 0
        ? `, ${response.data.skipped} skipped (no team or email)`
        : '') +
      '.'
  } catch (cause) {
    teamsError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not send the team emails.'
  } finally {
    teamNotifying.value = false
  }
}

async function setParticipantTeam(
  participant: TeamParticipant,
  teamId: string,
): Promise<void> {
  try {
    await api.post(`/api/events/${id}/teams/assign`, {
      assignments: [{ registration: participant.id, team: teamId || null }],
    })
    await loadTeams()
  } catch (cause) {
    teamsError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not move that participant.'
  }
}

/* ---------- Expenses tab (AFC-801): scoped list + client-side total ---------- */

const expenses = ref<ExpenseRow[]>([])
const expensesPending = ref(false)
const expensesError = ref('')
const showExpenseForm = ref(false)
const savingExpense = ref(false)
const expenseError = ref('')
const expenseFieldErrors = ref<Record<string, string>>({})
const expenseForm = ref({
  category: 'venue',
  category_other_label: '',
  amount: '',
  currency: 'NGN',
  funding_source: 'parent_church',
  allocation_id: '',
  spent_on: new Date().toISOString().slice(0, 10),
  notes: '',
  transaction_by_name: '',
})
const showExpenseEditForm = ref(false)
const editingExpenseId = ref('')
const savingExpenseEdit = ref(false)
const expenseEditError = ref('')
const expenseEditFieldErrors = ref<Record<string, string>>({})
const expenseEditForm = ref({
  category: 'venue',
  category_other_label: '',
  amount: '',
  currency: 'NGN',
  funding_source: 'parent_church',
  allocation_id: '',
  spent_on: '',
  notes: '',
  transaction_by_name: '',
})

const expenseFundingOptions = Object.entries(EXPENSE_FUNDING_SOURCE_LABELS).map(
  ([value, label]) => ({ label, value }),
)

function expenseFundingLabel(row: ExpenseRow): string {
  const key = String(row.funding_source ?? 'parent_church')
  return (
    EXPENSE_FUNDING_SOURCE_LABELS[key as keyof typeof EXPENSE_FUNDING_SOURCE_LABELS] ??
    key.replace(/_/g, ' ')
  )
}

/** Funding-source filter for the ledger; 'all' disables it. */
const expenseFundingFilter = ref('all')
const expenseFundingFilterOptions = [
  { label: 'All sources', value: 'all' },
  ...expenseFundingOptions,
]
const filteredExpenses = computed(() =>
  expenseFundingFilter.value === 'all'
    ? expenses.value
    : expenses.value.filter(
        (row: ExpenseRow) =>
          String(row.funding_source ?? 'parent_church') === expenseFundingFilter.value,
      ),
)

const expenseReceiptFile = ref<File | null>(null)
const expenseReceiptName = ref('')

function dropExpenseReceipt(event: DragEvent): void {
  const file = event.dataTransfer?.files?.[0]
  if (!file) return
  expenseReceiptFile.value = file
  expenseReceiptName.value = file.name
}

function pickExpenseReceipt(target: EventTarget | null): void {
  const files = (target as HTMLInputElement | null)?.files
  const first = files && files.length > 0 ? files[0] : null
  expenseReceiptFile.value = first
  expenseReceiptName.value = first?.name ?? ''
}

const expenseCats = ref<Array<{ key: string; label: string }>>([])

async function loadExpenseCategories(): Promise<void> {
  try {
    const result = await api.get<{ data: Array<{ key: string; label: string }> }>(
      '/api/expense-categories',
    )
    if (result.data.length > 0) expenseCats.value = result.data
  } catch {
    expenseCats.value = []
  }
}

const expenseCategoryOptions = computed(() =>
  (expenseCats.value.length > 0
    ? expenseCats.value
    : EXPENSE_CATEGORIES.map((value) => ({
        key: value,
        label: value.charAt(0).toUpperCase() + value.slice(1),
      }))
  ).map((row: { key: string; label: string }) => ({ label: row.label, value: row.key })),
)

/**
 * Displayed total. It IS the sum of the listed rows (AFC-801 totals parity:
 * no separate endpoint, the contract pins sum(amounts) === total).
 */
const expenseBreakdown = computed(() => {
  const buckets = new Map<string, number>()
  for (const row of expenses.value) {
    const key = expenseCategoryLabel(row)
    buckets.set(key, (buckets.get(key) ?? 0) + Number(row.amount ?? 0))
  }
  return [...buckets.entries()].sort(
    (a: [string, number], b: [string, number]) => b[1] - a[1],
  )
})

const expenseBreakdownPeak = computed(() =>
  expenseBreakdown.value.reduce(
    (peak: number, [, amount]: [string, number]) => Math.max(peak, amount),
    0,
  ),
)

const expenseTotal = computed(() =>
  filteredExpenses.value.reduce(
    (sum: number, row: ExpenseRow) => sum + Number(row.amount ?? 0),
    0,
  ),
)

/* ---------- Income + excess retirement (0169) ---------- */
const showIncomeForm = ref(false)
const showSettlementForm = ref(false)
const showBudgetForm = ref(false)
const showCategoryForm = ref(false)
const showAllocationForm = ref(false)
const allocations = ref<EventAllocationRow[]>([])
const allocationForm = ref({
  holder_label: '',
  amount: '',
  currency: 'NGN',
  purpose: '',
  allocated_on: new Date().toISOString().slice(0, 10),
  reference: '',
  notes: '',
  transaction_by_name: '',
})
const allocationEvidenceFile = ref<File | null>(null)
const allocationEvidenceName = ref('')
function pickAllocationEvidence(target: EventTarget | null): void {
  const files = (target as HTMLInputElement | null)?.files
  const first = files && files.length > 0 ? files[0] : null
  allocationEvidenceFile.value = first
  allocationEvidenceName.value = first?.name ?? ''
}
const allocationFieldErrors = ref<Record<string, string>>({})
const savingAllocation = ref(false)
const allocationError = ref('')
const showAllocationEditForm = ref(false)
const editingAllocationId = ref('')
const allocationEditForm = ref({
  holder_label: '',
  amount: '',
  currency: 'NGN',
  purpose: '',
  allocated_on: '',
  reference: '',
  notes: '',
  transaction_by_name: '',
})
const allocationEditEvidenceFile = ref<File | null>(null)
const allocationEditEvidenceName = ref('')
const removeAllocationEvidence = ref(false)
const existingAllocationEvidence = ref(false)
const allocationEditFieldErrors = ref<Record<string, string>>({})
const savingAllocationEdit = ref(false)
const allocationEditError = ref('')
const incomes = ref<EventIncomeRow[]>([])
const settlements = ref<EventSettlementRow[]>([])
const departmentalReturns = ref<DepartmentalReturnRow[]>([])
const showDepartmentalReturnForm = ref(false)
const departmentalReturnForm = ref({
  department_label: '',
  category_key: '',
  amount: '',
  currency: 'NGN',
  returned_on: new Date().toISOString().slice(0, 10),
  reference: '',
  notes: '',
  transaction_by_name: '',
})
const departmentalReturnFieldErrors = ref<Record<string, string>>({})
const savingDepartmentalReturn = ref(false)
const departmentalReturnError = ref('')
const showDepartmentalReturnEditForm = ref(false)
const editingDepartmentalReturnId = ref('')
const departmentalReturnEditForm = ref({
  department_label: '',
  category_key: '',
  amount: '',
  currency: 'NGN',
  returned_on: '',
  reference: '',
  notes: '',
  transaction_by_name: '',
})
const departmentalReturnEditFieldErrors = ref<Record<string, string>>({})
const savingDepartmentalReturnEdit = ref(false)
const departmentalReturnEditError = ref('')
const showDepartmentalReturnDeleteForm = ref(false)
const deletingDepartmentalReturn = ref<DepartmentalReturnRow | null>(null)
const departmentalReturnDeleteReason = ref('')
const departmentalReturnDeleteError = ref('')
const savingDepartmentalReturnDelete = ref(false)
const departmentalReturnReceiptFile = ref<File | null>(null)
const departmentalReturnReceiptName = ref('')
function pickDepartmentalReturnReceipt(target: EventTarget | null): void {
  const input = target as HTMLInputElement | null
  const first = input?.files && input.files.length > 0 ? input.files[0] : null
  if (first && first.size > 10 * 1024 * 1024) {
    departmentalReturnError.value = 'That receipt is larger than 10 MB'
    if (input) input.value = ''
    return
  }
  departmentalReturnReceiptFile.value = first
  departmentalReturnReceiptName.value = first?.name ?? ''
}
const departmentalReturnEditReceiptFile = ref<File | null>(null)
const departmentalReturnEditReceiptName = ref('')
function pickDepartmentalReturnEditReceipt(target: EventTarget | null): void {
  const input = target as HTMLInputElement | null
  const first = input?.files && input.files.length > 0 ? input.files[0] : null
  if (first && first.size > 10 * 1024 * 1024) {
    departmentalReturnEditError.value = 'That receipt is larger than 10 MB'
    if (input) input.value = ''
    return
  }
  departmentalReturnEditReceiptFile.value = first
  departmentalReturnEditReceiptName.value = first?.name ?? ''
}
function clearDepartmentalReturnReceipt(): void {
  departmentalReturnReceiptFile.value = null
  departmentalReturnReceiptName.value = ''
}
const financePending = ref(false)
const financeError = ref('')
const incomeForm = ref({
  source: 'parent_church',
  source_other_label: '',
  amount: '',
  currency: 'NGN',
  received_on: new Date().toISOString().slice(0, 10),
  reference: '',
  notes: '',
  transaction_by_name: '',
})
const incomeFieldErrors = ref<Record<string, string>>({})
const savingIncome = ref(false)
const incomeError = ref('')
const incomeReceiptFile = ref<File | null>(null)
const incomeReceiptName = ref('')
function pickIncomeReceipt(target: EventTarget | null): void {
  const input = target as HTMLInputElement | null
  const first = input?.files && input.files.length > 0 ? input.files[0] : null
  if (first && first.size > 10 * 1024 * 1024) {
    incomeError.value = 'That receipt is larger than 10 MB'
    if (input) input.value = ''
    return
  }
  incomeReceiptFile.value = first
  incomeReceiptName.value = first?.name ?? ''
}
function clearIncomeReceipt(): void {
  incomeReceiptFile.value = null
  incomeReceiptName.value = ''
}
function openIncomeForm(): void {
  clearIncomeReceipt()
  incomeError.value = ''
  showIncomeForm.value = true
}
const incomeEditReceiptFile = ref<File | null>(null)
const incomeEditReceiptName = ref('')
function pickIncomeEditReceipt(target: EventTarget | null): void {
  const input = target as HTMLInputElement | null
  const first = input?.files && input.files.length > 0 ? input.files[0] : null
  if (first && first.size > 10 * 1024 * 1024) {
    incomeEditError.value = 'That receipt is larger than 10 MB'
    if (input) input.value = ''
    return
  }
  incomeEditReceiptFile.value = first
  incomeEditReceiptName.value = first?.name ?? ''
}
const showIncomeEditForm = ref(false)
const editingIncomeId = ref('')
const incomeEditForm = ref({
  source: 'parent_church',
  source_other_label: '',
  amount: '',
  currency: 'NGN',
  received_on: '',
  reference: '',
  notes: '',
  transaction_by_name: '',
})
const incomeEditFieldErrors = ref<Record<string, string>>({})
const savingIncomeEdit = ref(false)
const incomeEditError = ref('')
const showIncomeVoidForm = ref(false)
const voidingIncome = ref<EventIncomeRow | null>(null)
const incomeVoidReason = ref('')
const incomeVoidError = ref('')
const savingIncomeVoid = ref(false)
const settlementForm = ref({
  retired_to: 'parent_church',
  retired_to_label: '',
  category_key: '',
  amount: '',
  currency: 'NGN',
  retired_on: new Date().toISOString().slice(0, 10),
  reference: '',
  notes: '',
  transaction_by_name: '',
})
const settlementFieldErrors = ref<Record<string, string>>({})
const savingSettlement = ref(false)
const settlementError = ref('')
const showSettlementEditForm = ref(false)
const editingSettlementId = ref('')
const settlementEditForm = ref({
  retired_to: 'parent_church',
  retired_to_label: '',
  category_key: '',
  amount: '',
  currency: 'NGN',
  retired_on: '',
  reference: '',
  notes: '',
  transaction_by_name: '',
})
const settlementEditFieldErrors = ref<Record<string, string>>({})
const savingSettlementEdit = ref(false)
const settlementEditError = ref('')
const showSettlementDeleteForm = ref(false)
const deletingSettlement = ref<EventSettlementRow | null>(null)
const settlementDeleteReason = ref('')
const settlementDeleteError = ref('')
const savingSettlementDelete = ref(false)
const currencyOptions = [
  { label: 'NGN', value: 'NGN' },
  { label: 'USD', value: 'USD' },
  { label: 'GBP', value: 'GBP' },
]
const settlementDestinationOptions = [
  { label: 'Parent church', value: 'parent_church' },
  { label: 'Youth Department', value: 'youth_group' },
  { label: 'Individual', value: 'individual' },
  { label: 'Other', value: 'other' },
]
const settlementCategoryOptions = computed(() => [
  { label: 'No specific category', value: '' },
  ...expenseCategoryOptions.value,
])

function moneyOf(row: { amount?: string | number | null }): number {
  return Number(row.amount ?? 0)
}

const incomeTotal = computed(() =>
  incomes.value.reduce((sum: number, row: EventIncomeRow) => sum + moneyOf(row), 0),
)
const spentTotal = computed(() =>
  expenses.value.reduce((sum: number, row: ExpenseRow) => sum + moneyOf(row), 0),
)
const settledTotal = computed(() =>
  settlements.value.reduce(
    (sum: number, row: EventSettlementRow) => sum + moneyOf(row),
    0,
  ),
)
const financeBalance = computed(() => incomeTotal.value - spentTotal.value)
const outstandingExcess = computed(() => financeBalance.value - settledTotal.value)

function sourceLabelOf(key: string, otherLabel?: string | null): string {
  if (key === 'other' && otherLabel) return otherLabel
  return (
    EXPENSE_FUNDING_SOURCE_LABELS[key as keyof typeof EXPENSE_FUNDING_SOURCE_LABELS] ??
    key.replace(/_/g, ' ')
  )
}

function settlementCategoryLabel(row: EventSettlementRow): string {
  const key = row.category_key ? String(row.category_key) : ''
  if (!key) return '—'
  return (
    expenseCats.value.find((entry: { key: string }) => entry.key === key)?.label ??
    key.replace(/_/g, ' ')
  )
}

function departmentalReturnCategoryLabel(row: DepartmentalReturnRow): string {
  const key = String(row.category_key ?? '')
  return (
    expenseCats.value.find((entry: { key: string }) => entry.key === key)?.label ??
    key.replace(/_/g, ' ')
  )
}

const departmentalReturnTotal = computed(() =>
  departmentalReturns.value.reduce(
    (sum: number, row: DepartmentalReturnRow) => sum + moneyOf(row),
    0,
  ),
)
/** Net actual = recorded gross expenses less departmental returns. */
const netActualTotal = computed(() => spentTotal.value - departmentalReturnTotal.value)

const departmentalReturnByCategory = computed(() => {
  const totals = new Map<string, number>()
  for (const row of departmentalReturns.value) {
    const key = String(row.category_key ?? '')
    totals.set(key, (totals.get(key) ?? 0) + moneyOf(row))
  }
  return totals
})

const incomeBySource = computed(() => {
  const buckets = new Map<string, { label: string; amount: number; count: number }>()
  for (const row of incomes.value) {
    const label =
      row.source === 'other'
        ? sourceLabelOf('other', row.source_other_label)
        : sourceLabelOf(String(row.source))
    const entry = buckets.get(label) ?? { label, amount: 0, count: 0 }
    entry.amount += moneyOf(row)
    entry.count += 1
    buckets.set(label, entry)
  }
  return [...buckets.values()].sort((a, b) => b.amount - a.amount)
})

const expenseBySource = computed(() => {
  const buckets = new Map<string, { label: string; amount: number; count: number }>()
  for (const row of expenses.value) {
    const label = expenseFundingLabel(row)
    const entry = buckets.get(label) ?? { label, amount: 0, count: 0 }
    entry.amount += moneyOf(row)
    entry.count += 1
    buckets.set(label, entry)
  }
  return [...buckets.values()].sort((a, b) => b.amount - a.amount)
})

const sourceBalances = computed(() => {
  const received = new Map<string, number>()
  for (const row of incomes.value) {
    received.set(
      String(row.source),
      (received.get(String(row.source)) ?? 0) + moneyOf(row),
    )
  }
  const spent = new Map<string, number>()
  for (const row of expenses.value) {
    const key = String(row.funding_source ?? 'parent_church')
    spent.set(key, (spent.get(key) ?? 0) + moneyOf(row))
  }
  const keys = new Set([...received.keys(), ...spent.keys()])
  return [...keys]
    .map((key) => ({
      key,
      label: sourceLabelOf(key),
      received: received.get(key) ?? 0,
      spent: spent.get(key) ?? 0,
      balance: (received.get(key) ?? 0) - (spent.get(key) ?? 0),
    }))
    .sort((a, b) => b.balance - a.balance)
})

const incomeChartPeak = computed(() =>
  Math.max(1, ...incomeBySource.value.map((row: { amount: number }) => row.amount)),
)
const expenseSourcePeak = computed(() =>
  Math.max(1, ...expenseBySource.value.map((row: { amount: number }) => row.amount)),
)

async function loadFinances(): Promise<void> {
  if (!canExpenses.value) {
    incomes.value = []
    settlements.value = []
    departmentalReturns.value = []
    return
  }
  financePending.value = true
  financeError.value = ''
  try {
    const [incomeResult, settlementResult, allocationResult, returnResult] =
      await Promise.all([
        api.get<{ data: EventIncomeRow[] }>(`/api/events/${id}/income`),
        api.get<{ data: EventSettlementRow[] }>(`/api/events/${id}/settlements`),
        api.get<{ data: EventAllocationRow[] }>(`/api/events/${id}/allocations`),
        api.get<{ data: DepartmentalReturnRow[] }>(
          `/api/events/${id}/departmental-returns`,
        ),
      ])
    allocations.value = (allocationResult.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
    }))
    incomes.value = (incomeResult.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
    }))
    settlements.value = (settlementResult.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
    }))
    departmentalReturns.value = (returnResult.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
    }))
  } catch (cause) {
    incomes.value = []
    settlements.value = []
    allocations.value = []
    departmentalReturns.value = []
    financeError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not load income.'
  } finally {
    financePending.value = false
  }
}

async function submitIncome(): Promise<void> {
  incomeError.value = ''
  incomeFieldErrors.value = {}
  if (incomeForm.value.amount === '') {
    incomeError.value = 'Enter the amount received'
    return
  }
  savingIncome.value = true
  const todayISO = new Date().toISOString().slice(0, 10)
  try {
    let receipt: string | undefined
    if (incomeReceiptFile.value) {
      const uploadBody = new FormData()
      uploadBody.append('file', incomeReceiptFile.value)
      try {
        const uploaded = await api.post<{ data: { id: string } }>(
          `/api/events/${id}/expenses/upload`,
          uploadBody,
        )
        receipt = uploaded.data.id
      } catch (uploadError) {
        incomeError.value =
          (uploadError as { message?: string }).message ?? 'Could not upload that receipt'
        incomeFieldErrors.value = { file: 'Could not upload that receipt' }
        return
      }
    }
    await api.post(`/api/events/${id}/income`, {
      source: incomeForm.value.source,
      ...(incomeForm.value.source === 'other'
        ? { source_other_label: incomeForm.value.source_other_label }
        : {}),
      amount: incomeForm.value.amount,
      currency: incomeForm.value.currency,
      received_on: incomeForm.value.received_on || todayISO,
      ...(incomeForm.value.reference ? { reference: incomeForm.value.reference } : {}),
      ...(incomeForm.value.notes ? { notes: incomeForm.value.notes } : {}),
      ...(incomeForm.value.transaction_by_name
        ? { transaction_by_name: incomeForm.value.transaction_by_name }
        : {}),
      ...(receipt ? { receipt } : {}),
    })
    showIncomeForm.value = false
    incomeReceiptFile.value = null
    incomeReceiptName.value = ''
    incomeForm.value = {
      source: incomeForm.value.source,
      source_other_label: '',
      amount: '',
      currency: incomeForm.value.currency,
      received_on: todayISO,
      reference: '',
      notes: '',
      transaction_by_name: '',
    }
    await loadFinances()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    incomeError.value = error.message ?? 'Could not record that income'
    incomeFieldErrors.value = error.fields ?? {}
  } finally {
    savingIncome.value = false
  }
}

async function replaceIncomeReceipt(
  row: EventIncomeRow,
  target: EventTarget | null,
): Promise<void> {
  const file = (target as HTMLInputElement | null)?.files?.[0]
  if (!file) return
  incomeError.value = ''
  try {
    const body = new FormData()
    body.append('file', file)
    const uploaded = await api.post<{ data: { id: string } }>(
      `/api/events/${id}/expenses/upload`,
      body,
    )
    await api.patch(`/api/events/${id}/income/${row.id}`, {
      receipt: uploaded.data.id,
    })
    await loadFinances()
  } catch (cause) {
    incomeError.value =
      (cause as { message?: string }).message ?? 'Could not attach that receipt'
  }
}

function openIncomeEdit(row: EventIncomeRow): void {
  editingIncomeId.value = row.id
  incomeEditForm.value = {
    source: row.source,
    source_other_label: row.source_other_label ?? '',
    amount: row.amount === null || row.amount === undefined ? '' : String(row.amount),
    currency: row.currency || 'NGN',
    received_on: row.received_on ? String(row.received_on).slice(0, 10) : '',
    reference: row.reference ?? '',
    notes: row.notes ?? '',
    transaction_by_name: row.transaction_by_name || row.recorded_by_name || '',
  }
  incomeEditReceiptFile.value = null
  incomeEditReceiptName.value = ''
  incomeEditError.value = ''
  incomeEditFieldErrors.value = {}
  showIncomeEditForm.value = true
}

async function submitIncomeEdit(): Promise<void> {
  incomeEditError.value = ''
  incomeEditFieldErrors.value = {}
  if (
    incomeEditForm.value.amount === '' ||
    (incomeEditForm.value.source === 'other' &&
      incomeEditForm.value.source_other_label.trim() === '')
  ) {
    incomeEditError.value = 'Enter the amount and describe Other when selected'
    return
  }
  savingIncomeEdit.value = true
  try {
    let receipt: string | undefined
    if (incomeEditReceiptFile.value) {
      const uploadBody = new FormData()
      uploadBody.append('file', incomeEditReceiptFile.value)
      try {
        const uploaded = await api.post<{ data: { id: string } }>(
          `/api/events/${id}/expenses/upload`,
          uploadBody,
        )
        receipt = uploaded.data.id
      } catch (uploadError) {
        incomeEditError.value =
          (uploadError as { message?: string }).message ?? 'Could not upload that receipt'
        return
      }
    }
    await api.patch(`/api/events/${id}/income/${editingIncomeId.value}`, {
      source: incomeEditForm.value.source,
      ...(incomeEditForm.value.source === 'other'
        ? { source_other_label: incomeEditForm.value.source_other_label.trim() }
        : {}),
      amount: incomeEditForm.value.amount,
      currency: incomeEditForm.value.currency,
      received_on: incomeEditForm.value.received_on,
      reference: incomeEditForm.value.reference.trim() || null,
      notes: incomeEditForm.value.notes.trim() || null,
      transaction_by_name: incomeEditForm.value.transaction_by_name.trim() || null,
      ...(receipt ? { receipt } : {}),
    })
    showIncomeEditForm.value = false
    editingIncomeId.value = ''
    incomeEditReceiptFile.value = null
    incomeEditReceiptName.value = ''
    await loadFinances()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    incomeEditError.value = error.message ?? 'Could not update that income'
    incomeEditFieldErrors.value = error.fields ?? {}
  } finally {
    savingIncomeEdit.value = false
  }
}

function openSettlementDelete(row: EventSettlementRow): void {
  deletingSettlement.value = row
  settlementDeleteReason.value = ''
  settlementDeleteError.value = ''
  showSettlementDeleteForm.value = true
}

async function submitSettlementDelete(): Promise<void> {
  const row = deletingSettlement.value
  if (!row) return
  settlementDeleteError.value = ''
  if (settlementDeleteReason.value.trim() === '') {
    settlementDeleteError.value = 'Give a reason for deleting this retirement'
    return
  }
  savingSettlementDelete.value = true
  try {
    await api.remove(`/api/events/${id}/settlements/${row.id}`, {
      body: { reason: settlementDeleteReason.value.trim() },
    })
    showSettlementDeleteForm.value = false
    deletingSettlement.value = null
    settlementDeleteReason.value = ''
    await loadFinances()
  } catch (cause) {
    settlementDeleteError.value =
      (cause as { message?: string }).message ?? 'Could not delete that retirement'
  } finally {
    savingSettlementDelete.value = false
  }
}

function openIncomeVoid(row: EventIncomeRow): void {
  voidingIncome.value = row
  incomeVoidReason.value = ''
  incomeVoidError.value = ''
  showIncomeVoidForm.value = true
}

async function submitIncomeVoid(): Promise<void> {
  const row = voidingIncome.value
  if (!row) return
  incomeVoidError.value = ''
  if (incomeVoidReason.value.trim() === '') {
    incomeVoidError.value = 'Give a reason for voiding this income'
    return
  }
  savingIncomeVoid.value = true
  try {
    await api.remove(`/api/events/${id}/income/${row.id}`, {
      body: { reason: incomeVoidReason.value.trim() },
    })
    showIncomeVoidForm.value = false
    voidingIncome.value = null
    incomeVoidReason.value = ''
    await loadFinances()
  } catch (cause) {
    incomeVoidError.value =
      (cause as { message?: string }).message ?? 'Could not void that income'
  } finally {
    savingIncomeVoid.value = false
  }
}

function departmentalReturnInput(form: {
  department_label: string
  category_key: string
  amount: string
  currency: string
  returned_on: string
  reference: string
  notes: string
  transaction_by_name: string
}) {
  return {
    department_label: form.department_label,
    category_key: form.category_key,
    amount: form.amount,
    currency: form.currency,
    returned_on: form.returned_on,
    reference: form.reference || undefined,
    notes: form.notes || undefined,
    transaction_by_name: form.transaction_by_name || undefined,
  }
}

function openDepartmentalReturnForm(): void {
  departmentalReturnForm.value = {
    department_label: '',
    category_key: expenseCategoryOptions.value[0]?.value ?? '',
    amount: '',
    currency: 'NGN',
    returned_on: new Date().toISOString().slice(0, 10),
    reference: '',
    notes: '',
    transaction_by_name: '',
  }
  clearDepartmentalReturnReceipt()
  departmentalReturnError.value = ''
  departmentalReturnFieldErrors.value = {}
  showDepartmentalReturnForm.value = true
}

async function submitDepartmentalReturn(): Promise<void> {
  departmentalReturnError.value = ''
  departmentalReturnFieldErrors.value = {}
  const parsed = departmentalReturnFormSchema.safeParse(
    departmentalReturnInput(departmentalReturnForm.value),
  )
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path.map(String).join('.')
      if (key && !errors[key]) errors[key] = issue.message
    }
    departmentalReturnFieldErrors.value = errors
    departmentalReturnError.value = 'Some fields need attention'
    return
  }
  savingDepartmentalReturn.value = true
  try {
    let receipt: string | undefined
    if (departmentalReturnReceiptFile.value) {
      const uploadBody = new FormData()
      uploadBody.append('file', departmentalReturnReceiptFile.value)
      try {
        const uploaded = await api.post<{ data: { id: string } }>(
          `/api/events/${id}/expenses/upload`,
          uploadBody,
        )
        receipt = uploaded.data.id
      } catch (uploadError) {
        departmentalReturnError.value =
          (uploadError as { message?: string }).message ?? 'Could not upload that receipt'
        departmentalReturnFieldErrors.value = { file: 'Could not upload that receipt' }
        return
      }
    }
    await api.post(`/api/events/${id}/departmental-returns`, {
      ...parsed.data,
      ...(receipt ? { receipt } : {}),
    })
    showDepartmentalReturnForm.value = false
    clearDepartmentalReturnReceipt()
    await loadFinances()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    departmentalReturnError.value =
      error.message ?? 'Could not record that departmental return'
    departmentalReturnFieldErrors.value = error.fields ?? {}
  } finally {
    savingDepartmentalReturn.value = false
  }
}

async function replaceDepartmentalReturnReceipt(
  row: DepartmentalReturnRow,
  target: EventTarget | null,
): Promise<void> {
  const file = (target as HTMLInputElement | null)?.files?.[0]
  if (!file) return
  departmentalReturnError.value = ''
  try {
    const body = new FormData()
    body.append('file', file)
    const uploaded = await api.post<{ data: { id: string } }>(
      `/api/events/${id}/expenses/upload`,
      body,
    )
    await api.patch(`/api/events/${id}/departmental-returns/${row.id}`, {
      receipt: uploaded.data.id,
    })
    await loadFinances()
  } catch (cause) {
    departmentalReturnError.value =
      (cause as { message?: string }).message ?? 'Could not attach that receipt'
  }
}

function openDepartmentalReturnEdit(row: DepartmentalReturnRow): void {
  editingDepartmentalReturnId.value = row.id
  departmentalReturnEditForm.value = {
    department_label: row.department_label ?? '',
    category_key: String(row.category_key ?? ''),
    amount: row.amount === null || row.amount === undefined ? '' : String(row.amount),
    currency: row.currency || 'NGN',
    returned_on: row.returned_on ? String(row.returned_on).slice(0, 10) : '',
    reference: row.reference ?? '',
    notes: row.notes ?? '',
    transaction_by_name: row.transaction_by_name || row.recorded_by_name || '',
  }
  departmentalReturnEditReceiptFile.value = null
  departmentalReturnEditReceiptName.value = ''
  departmentalReturnEditError.value = ''
  departmentalReturnEditFieldErrors.value = {}
  showDepartmentalReturnEditForm.value = true
}

async function submitDepartmentalReturnEdit(): Promise<void> {
  departmentalReturnEditError.value = ''
  departmentalReturnEditFieldErrors.value = {}
  const parsed = departmentalReturnFormSchema.safeParse(
    departmentalReturnInput(departmentalReturnEditForm.value),
  )
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path.map(String).join('.')
      if (key && !errors[key]) errors[key] = issue.message
    }
    departmentalReturnEditFieldErrors.value = errors
    departmentalReturnEditError.value = 'Some fields need attention'
    return
  }
  savingDepartmentalReturnEdit.value = true
  try {
    let receipt: string | undefined
    if (departmentalReturnEditReceiptFile.value) {
      const uploadBody = new FormData()
      uploadBody.append('file', departmentalReturnEditReceiptFile.value)
      try {
        const uploaded = await api.post<{ data: { id: string } }>(
          `/api/events/${id}/expenses/upload`,
          uploadBody,
        )
        receipt = uploaded.data.id
      } catch (uploadError) {
        departmentalReturnEditError.value =
          (uploadError as { message?: string }).message ?? 'Could not upload that receipt'
        return
      }
    }
    await api.patch(
      `/api/events/${id}/departmental-returns/${editingDepartmentalReturnId.value}`,
      { ...parsed.data, ...(receipt ? { receipt } : {}) },
    )
    showDepartmentalReturnEditForm.value = false
    editingDepartmentalReturnId.value = ''
    departmentalReturnEditReceiptFile.value = null
    departmentalReturnEditReceiptName.value = ''
    await loadFinances()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    departmentalReturnEditError.value =
      error.message ?? 'Could not update that departmental return'
    departmentalReturnEditFieldErrors.value = error.fields ?? {}
  } finally {
    savingDepartmentalReturnEdit.value = false
  }
}

function openDepartmentalReturnDelete(row: DepartmentalReturnRow): void {
  deletingDepartmentalReturn.value = row
  departmentalReturnDeleteReason.value = ''
  departmentalReturnDeleteError.value = ''
  showDepartmentalReturnDeleteForm.value = true
}

async function submitDepartmentalReturnDelete(): Promise<void> {
  const row = deletingDepartmentalReturn.value
  if (!row) return
  departmentalReturnDeleteError.value = ''
  if (departmentalReturnDeleteReason.value.trim() === '') {
    departmentalReturnDeleteError.value =
      'Give a reason for deleting this departmental return'
    return
  }
  savingDepartmentalReturnDelete.value = true
  try {
    await api.remove(`/api/events/${id}/departmental-returns/${row.id}`, {
      body: { reason: departmentalReturnDeleteReason.value.trim() },
    })
    showDepartmentalReturnDeleteForm.value = false
    deletingDepartmentalReturn.value = null
    departmentalReturnDeleteReason.value = ''
    await loadFinances()
  } catch (cause) {
    departmentalReturnDeleteError.value =
      (cause as { message?: string }).message ??
      'Could not delete that departmental return'
  } finally {
    savingDepartmentalReturnDelete.value = false
  }
}

const allocationSpentById = computed(() => {
  const spent = new Map<string, number>()
  for (const row of expenses.value) {
    if (!row.allocation_id) continue
    spent.set(
      String(row.allocation_id),
      (spent.get(String(row.allocation_id)) ?? 0) + moneyOf(row),
    )
  }
  return spent
})

const allocationRows = computed(() =>
  allocations.value.map((row: EventAllocationRow) => {
    const allocated = moneyOf(row)
    const spent = allocationSpentById.value.get(String(row.id)) ?? 0
    return {
      ...row,
      allocated,
      spent,
      remaining: allocated - spent,
      pct: allocated > 0 ? Math.min(100, Math.round((spent / allocated) * 100)) : 0,
    }
  }),
)

const allocationOptions = computed(() => [
  { label: 'General spend (no allocation)', value: '' },
  ...allocationRows.value.map((row: (typeof allocationRows.value)[number]) => ({
    label: `${row.holder_label} — ${row.purpose} (${formatMoney(row.remaining)} left)`,
    value: String(row.id),
  })),
])

async function submitAllocation(): Promise<void> {
  allocationError.value = ''
  allocationFieldErrors.value = {}
  if (
    allocationForm.value.amount === '' ||
    allocationForm.value.holder_label.trim() === ''
  ) {
    allocationError.value = 'Name the leader and enter the amount released'
    return
  }
  savingAllocation.value = true
  const todayISO = new Date().toISOString().slice(0, 10)
  try {
    let attachmentId: string | undefined
    if (allocationEvidenceFile.value) {
      const uploadBody = new FormData()
      uploadBody.append('file', allocationEvidenceFile.value)
      const uploaded = await api.post<{ data: { id: string } }>(
        `/api/events/${id}/expenses/upload`,
        uploadBody,
      )
      attachmentId = uploaded.data.id
    }
    await api.post(`/api/events/${id}/allocations`, {
      holder_label: allocationForm.value.holder_label,
      ...(attachmentId ? { attachment_id: attachmentId } : {}),
      amount: allocationForm.value.amount,
      currency: allocationForm.value.currency,
      purpose: allocationForm.value.purpose,
      allocated_on: allocationForm.value.allocated_on || todayISO,
      ...(allocationForm.value.reference
        ? { reference: allocationForm.value.reference }
        : {}),
      ...(allocationForm.value.notes ? { notes: allocationForm.value.notes } : {}),
      ...(allocationForm.value.transaction_by_name
        ? { transaction_by_name: allocationForm.value.transaction_by_name }
        : {}),
    })
    allocationEvidenceFile.value = null
    allocationEvidenceName.value = ''
    allocationForm.value = {
      holder_label: '',
      amount: '',
      currency: allocationForm.value.currency,
      purpose: '',
      allocated_on: todayISO,
      reference: '',
      notes: '',
      transaction_by_name: '',
    }
    showAllocationForm.value = false
    await loadFinances()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    allocationError.value = error.message ?? 'Could not release those funds'
    allocationFieldErrors.value = error.fields ?? {}
  } finally {
    savingAllocation.value = false
  }
}

function pickAllocationEditEvidence(target: EventTarget | null): void {
  const files = (target as HTMLInputElement | null)?.files
  const first = files && files.length > 0 ? files[0] : null
  allocationEditEvidenceFile.value = first
  allocationEditEvidenceName.value = first?.name ?? ''
}

function openAllocationEdit(row: EventAllocationRow): void {
  editingAllocationId.value = row.id
  allocationEditForm.value = {
    holder_label: row.holder_label,
    amount: row.amount === null || row.amount === undefined ? '' : String(row.amount),
    currency: row.currency || 'NGN',
    purpose: row.purpose,
    allocated_on: row.allocated_on ? String(row.allocated_on).slice(0, 10) : '',
    reference: row.reference ?? '',
    notes: row.notes ?? '',
    transaction_by_name: row.transaction_by_name || row.recorded_by_name || '',
  }
  allocationEditEvidenceFile.value = null
  allocationEditEvidenceName.value = ''
  removeAllocationEvidence.value = false
  existingAllocationEvidence.value = Boolean(row.attachment_id)
  allocationEditError.value = ''
  allocationEditFieldErrors.value = {}
  showAllocationEditForm.value = true
}

async function submitAllocationEdit(): Promise<void> {
  allocationEditError.value = ''
  allocationEditFieldErrors.value = {}
  if (
    allocationEditForm.value.amount === '' ||
    allocationEditForm.value.holder_label.trim() === '' ||
    allocationEditForm.value.purpose.trim() === ''
  ) {
    allocationEditError.value = 'Name the leader, purpose and amount released'
    return
  }
  savingAllocationEdit.value = true
  try {
    let attachmentId: string | null | undefined
    if (allocationEditEvidenceFile.value) {
      const uploadBody = new FormData()
      uploadBody.append('file', allocationEditEvidenceFile.value)
      const uploaded = await api.post<{ data: { id: string } }>(
        `/api/events/${id}/expenses/upload`,
        uploadBody,
      )
      attachmentId = uploaded.data.id
    } else if (removeAllocationEvidence.value) {
      attachmentId = null
    }
    await api.patch(`/api/events/${id}/fund-allocations/${editingAllocationId.value}`, {
      holder_label: allocationEditForm.value.holder_label,
      amount: allocationEditForm.value.amount,
      currency: allocationEditForm.value.currency,
      purpose: allocationEditForm.value.purpose,
      allocated_on: allocationEditForm.value.allocated_on,
      reference: allocationEditForm.value.reference.trim() || null,
      notes: allocationEditForm.value.notes.trim() || null,
      transaction_by_name: allocationEditForm.value.transaction_by_name.trim() || null,
      ...(attachmentId !== undefined ? { attachment_id: attachmentId } : {}),
    })
    showAllocationEditForm.value = false
    editingAllocationId.value = ''
    await loadFinances()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    allocationEditError.value = error.message ?? 'Could not update those funds'
    allocationEditFieldErrors.value = error.fields ?? {}
  } finally {
    savingAllocationEdit.value = false
  }
}

async function submitSettlement(): Promise<void> {
  settlementError.value = ''
  settlementFieldErrors.value = {}
  if (settlementForm.value.amount === '') {
    settlementError.value = 'Enter the amount being retired'
    return
  }
  savingSettlement.value = true
  const todayISO = new Date().toISOString().slice(0, 10)
  try {
    await api.post(`/api/events/${id}/settlements`, {
      retired_to: settlementForm.value.retired_to,
      retired_to_label: settlementForm.value.retired_to_label,
      category_key: settlementForm.value.category_key || null,
      amount: settlementForm.value.amount,
      currency: settlementForm.value.currency,
      retired_on: settlementForm.value.retired_on || todayISO,
      ...(settlementForm.value.reference
        ? { reference: settlementForm.value.reference }
        : {}),
      ...(settlementForm.value.notes ? { notes: settlementForm.value.notes } : {}),
      ...(settlementForm.value.transaction_by_name
        ? { transaction_by_name: settlementForm.value.transaction_by_name }
        : {}),
    })
    showSettlementForm.value = false
    settlementForm.value = {
      retired_to: settlementForm.value.retired_to,
      retired_to_label: '',
      category_key: '',
      amount: '',
      currency: settlementForm.value.currency,
      retired_on: todayISO,
      reference: '',
      notes: '',
      transaction_by_name: '',
    }
    await loadFinances()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    settlementError.value = error.message ?? 'Could not record that retirement'
    settlementFieldErrors.value = error.fields ?? {}
  } finally {
    savingSettlement.value = false
  }
}

function openSettlementEdit(row: EventSettlementRow): void {
  editingSettlementId.value = row.id
  settlementEditForm.value = {
    retired_to: row.retired_to,
    retired_to_label: row.retired_to_label ?? '',
    category_key: row.category_key ? String(row.category_key) : '',
    amount: row.amount === null || row.amount === undefined ? '' : String(row.amount),
    currency: row.currency || 'NGN',
    retired_on: row.retired_on ? String(row.retired_on).slice(0, 10) : '',
    reference: row.reference ?? '',
    notes: row.notes ?? '',
    transaction_by_name: row.transaction_by_name || row.recorded_by_name || '',
  }
  settlementEditError.value = ''
  settlementEditFieldErrors.value = {}
  showSettlementEditForm.value = true
}

async function submitSettlementEdit(): Promise<void> {
  settlementEditError.value = ''
  settlementEditFieldErrors.value = {}
  if (
    settlementEditForm.value.amount === '' ||
    settlementEditForm.value.retired_to_label.trim() === ''
  ) {
    settlementEditError.value = 'Enter the amount and where the excess was retired'
    return
  }
  savingSettlementEdit.value = true
  try {
    await api.patch(`/api/events/${id}/settlements/${editingSettlementId.value}`, {
      retired_to: settlementEditForm.value.retired_to,
      retired_to_label: settlementEditForm.value.retired_to_label,
      category_key: settlementEditForm.value.category_key || null,
      amount: settlementEditForm.value.amount,
      currency: settlementEditForm.value.currency,
      retired_on: settlementEditForm.value.retired_on,
      reference: settlementEditForm.value.reference.trim() || null,
      notes: settlementEditForm.value.notes.trim() || null,
      transaction_by_name: settlementEditForm.value.transaction_by_name.trim() || null,
    })
    showSettlementEditForm.value = false
    editingSettlementId.value = ''
    await loadFinances()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    settlementEditError.value = error.message ?? 'Could not update that retirement'
    settlementEditFieldErrors.value = error.fields ?? {}
  } finally {
    savingSettlementEdit.value = false
  }
}

/* Budgets vs actual (AFC-825): latest planned line per category against
 * summed spend. Revision = new row; the route resolves latest-wins. */
const budgets = ref<BudgetRow[]>([])
const budgetsPending = ref(false)
const budgetError = ref('')
const budgetFieldErrors = ref<Record<string, string>>({})
const budgetSaving = ref(false)
const budgetForm = ref({ category_key: 'feeding', amount: '', notes: '' })
const showBudgetEditForm = ref(false)
const editingBudgetLineId = ref('')
const budgetEditForm = ref({ category_key: 'feeding', amount: '', notes: '' })
const budgetEditFieldErrors = ref<Record<string, string>>({})
const budgetEditSaving = ref(false)
const budgetEditError = ref('')
const newCategory = ref({ key: '', label: '' })
const categorySaving = ref(false)
const categoryError = ref('')
const categoryAdminRows = ref<
  Array<{ key: string; label: string; sort: number; active: boolean }>
>([])
const categoryAdminPending = ref(false)
const categoryRowSaving = ref<string | null>(null)
const categoryRowError = ref('')
const categoryRowEdits = ref<
  Record<string, { label: string; sort: number | string; active: boolean }>
>({})

async function loadBudgets(): Promise<void> {
  if (!canExpenses.value) {
    budgets.value = []
    return
  }
  budgetsPending.value = true
  try {
    const result = await api.get<{ data: BudgetRow[] }>(`/api/events/${id}/budgets`)
    budgets.value = result.data.map((row: BudgetRow) => ({ ...row, id: String(row.id) }))
  } catch (cause) {
    budgets.value = []
    budgetError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not load budgets.'
  } finally {
    budgetsPending.value = false
  }
}

const budgetTotals = computed(() => {
  let planned = 0
  let grossActual = 0
  let returned = 0
  let actual = 0
  for (const line of budgetVariance.value) {
    planned += Number(line.budget ?? 0)
    grossActual += Number(line.grossActual ?? 0)
    returned += Number(line.returned ?? 0)
    actual += Number(line.actual ?? 0)
  }
  return {
    planned,
    grossActual,
    returned,
    actual,
    left: planned - actual,
    pct: planned > 0 ? Math.round((actual / planned) * 100) : actual > 0 ? 100 : 0,
  }
})

const budgetChartMax = computed(() =>
  Math.max(
    1,
    ...budgetVariance.value.map((line: { budget: number | null; actual: number }) =>
      Math.max(Number(line.budget ?? 0), Number(line.actual ?? 0)),
    ),
  ),
)

const budgetVariance = computed(() => {
  const actualByCat = new Map<string, number>()
  for (const row of expenses.value as ExpenseRow[]) {
    const key = String(row.category ?? '')
    actualByCat.set(key, (actualByCat.get(key) ?? 0) + Number(row.amount ?? 0))
  }
  const cats =
    expenseCats.value.length > 0
      ? expenseCats.value
      : EXPENSE_CATEGORIES.map((value) => ({
          key: value,
          label: value.charAt(0).toUpperCase() + value.slice(1),
        }))
  return cats
    .map((cat: { key: string; label: string }) => {
      const planned = budgets.value.find(
        (row: BudgetRow) => String(row.category_key) === cat.key,
      )
      const budget = planned ? Number(planned.amount ?? 0) : null
      const grossActual = actualByCat.get(cat.key) ?? 0
      const returned = departmentalReturnByCategory.value.get(cat.key) ?? 0
      const actual = grossActual - returned
      return {
        key: cat.key,
        label: cat.label,
        lineId: planned ? String(planned.id) : null,
        budget,
        grossActual,
        actual,
        returned,
        left: budget === null ? null : budget - actual,
        pct:
          budget === null || budget <= 0
            ? actual > 0
              ? 100
              : 0
            : Math.min(100, Math.round((actual / budget) * 100)),
      }
    })
    .filter(
      (line: {
        key: string
        budget: number | null
        grossActual: number
        actual: number
        returned: number
      }) =>
        ['feeding', 'publicity', 'transport'].includes(line.key) ||
        line.budget !== null ||
        line.grossActual > 0 ||
        line.actual > 0 ||
        line.returned > 0,
    )
})

const budgetDeleting = ref<string | null>(null)
/** Remove the latest budget line for a category (Dec 2026): the category
 *  leaves the budget entirely; recorded spend against it stays. */
async function removeBudgetLine(lineId: string): Promise<void> {
  budgetDeleting.value = lineId
  budgetError.value = ''
  try {
    await api.remove(`/api/events/${id}/budgets/${lineId}`)
    await loadBudgets()
  } catch (cause) {
    budgetError.value =
      cause instanceof ApiRequestError
        ? cause.message
        : 'Could not remove that budget line.'
  } finally {
    budgetDeleting.value = null
  }
}

async function submitBudget(): Promise<void> {
  budgetError.value = ''
  budgetFieldErrors.value = {}
  if (budgetForm.value.category_key.trim() === '' || budgetForm.value.amount === '') {
    budgetError.value = 'Pick a category and enter a planned amount'
    return
  }
  budgetSaving.value = true
  try {
    await api.post(`/api/events/${id}/budgets`, {
      category_key: budgetForm.value.category_key,
      amount: budgetForm.value.amount,
      ...(budgetForm.value.notes ? { notes: budgetForm.value.notes } : {}),
    })
    showBudgetForm.value = false
    budgetForm.value = {
      category_key: budgetForm.value.category_key,
      amount: '',
      notes: '',
    }
    await loadBudgets()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    budgetError.value = error.message ?? 'Could not record that budget'
    budgetFieldErrors.value = error.fields ?? {}
  } finally {
    budgetSaving.value = false
  }
}

function openBudgetEdit(lineId: string | null): void {
  if (!lineId) return
  const row = budgets.value.find((entry: BudgetRow) => String(entry.id) === lineId)
  if (!row) return
  editingBudgetLineId.value = lineId
  budgetEditForm.value = {
    category_key: String(row.category_key),
    amount: row.amount === null || row.amount === undefined ? '' : String(row.amount),
    notes: row.notes ?? '',
  }
  budgetEditError.value = ''
  budgetEditFieldErrors.value = {}
  showBudgetEditForm.value = true
}

async function submitBudgetEdit(): Promise<void> {
  budgetEditError.value = ''
  budgetEditFieldErrors.value = {}
  if (
    budgetEditForm.value.category_key.trim() === '' ||
    budgetEditForm.value.amount === ''
  ) {
    budgetEditError.value = 'Pick a category and enter a planned amount'
    return
  }
  budgetEditSaving.value = true
  try {
    await api.patch(`/api/events/${id}/budgets/${editingBudgetLineId.value}`, {
      category_key: budgetEditForm.value.category_key,
      amount: budgetEditForm.value.amount,
      notes: budgetEditForm.value.notes,
    })
    showBudgetEditForm.value = false
    editingBudgetLineId.value = ''
    await loadBudgets()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    budgetEditError.value = error.message ?? 'Could not update that budget line'
    budgetEditFieldErrors.value = error.fields ?? {}
  } finally {
    budgetEditSaving.value = false
  }
}

async function submitCategory(): Promise<void> {
  categoryError.value = ''
  if (newCategory.value.key.trim() === '' || newCategory.value.label.trim() === '') {
    categoryError.value = 'Give the category a key and a label'
    return
  }
  categorySaving.value = true
  try {
    await api.post('/api/expense-categories', {
      key: newCategory.value.key.trim().toLowerCase(),
      label: newCategory.value.label.trim(),
    })
    showCategoryForm.value = false
    newCategory.value = { key: '', label: '' }
    await loadExpenseCategories()
    await loadBudgets()
  } catch (cause) {
    categoryError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not add that category'
  } finally {
    categorySaving.value = false
  }
}

async function loadCategoryAdmin(): Promise<void> {
  categoryAdminPending.value = true
  categoryRowError.value = ''
  try {
    const result = await api.get<{
      data: Array<{ key: string; label: string; sort: number; active: boolean }>
    }>('/api/expense-categories?includeInactive=1')
    categoryAdminRows.value = result.data
    const edits: Record<
      string,
      { label: string; sort: number | string; active: boolean }
    > = {}
    for (const row of result.data) {
      edits[row.key] = { label: row.label, sort: row.sort, active: row.active }
    }
    categoryRowEdits.value = edits
  } catch (cause) {
    categoryAdminRows.value = []
    categoryRowError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not load the categories.'
  } finally {
    categoryAdminPending.value = false
  }
}

function openCategoryModal(): void {
  categoryError.value = ''
  categoryRowError.value = ''
  showCategoryForm.value = true
  void loadCategoryAdmin()
}

async function saveCategoryRow(key: string): Promise<void> {
  const edit = categoryRowEdits.value[key]
  if (!edit) return
  categoryRowError.value = ''
  if (edit.label.trim() === '') {
    categoryRowError.value = 'Give every category a label'
    return
  }
  categoryRowSaving.value = key
  try {
    await api.patch(`/api/expense-categories/${encodeURIComponent(key)}`, {
      label: edit.label.trim(),
      sort: Number(edit.sort) || 0,
      active: edit.active,
    })
    await loadExpenseCategories()
    await loadBudgets()
    await loadCategoryAdmin()
  } catch (cause) {
    categoryRowError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not update that category.'
  } finally {
    categoryRowSaving.value = null
  }
}

const expenseRestrictedMessage = computed(() => {
  const hidden = permissions.hiddenFields(COLLECTIONS.eventExpenses)
  if (hidden.length === 0) return ''
  return `Expense fields not shown on this account: ${hidden.join(', ')}.`
})

function formatMoney(value: number): string {
  return new Intl.NumberFormat('en-NG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  }).format(value)
}

async function replaceExpenseReceipt(
  row: ExpenseRow,
  target: EventTarget | null,
): Promise<void> {
  const file = (target as HTMLInputElement | null)?.files?.[0]
  if (!file) return
  expenseError.value = ''
  try {
    const body = new FormData()
    body.append('file', file)
    const uploaded = await api.post<{ data: { id: string } }>(
      `/api/events/${id}/expenses/upload`,
      body,
    )
    await api.patch(`/api/events/${id}/expenses/${row.id}`, {
      receipt: uploaded.data.id,
    })
    await loadExpenses()
  } catch (cause) {
    expenseError.value =
      (cause as { message?: string }).message ?? 'Could not attach that receipt'
  }
}

function openExpenseEdit(row: ExpenseRow): void {
  editingExpenseId.value = row.id
  expenseEditForm.value = {
    category: row.category,
    category_other_label: row.category_other_label ?? '',
    amount: row.amount === null || row.amount === undefined ? '' : String(row.amount),
    currency: row.currency || 'NGN',
    funding_source: row.funding_source || 'parent_church',
    allocation_id: row.allocation_id ? String(row.allocation_id) : '',
    spent_on: row.spent_on ? String(row.spent_on).slice(0, 10) : '',
    notes: row.notes ?? '',
    transaction_by_name: row.transaction_by_name || row.recorded_by_name || '',
  }
  expenseEditError.value = ''
  expenseEditFieldErrors.value = {}
  showExpenseEditForm.value = true
}

async function submitExpenseEdit(): Promise<void> {
  const parsed = expenseEditSchema.safeParse({
    category: expenseEditForm.value.category,
    category_other_label:
      expenseEditForm.value.category === 'other'
        ? expenseEditForm.value.category_other_label
        : null,
    amount: expenseEditForm.value.amount,
    currency: expenseEditForm.value.currency,
    funding_source: expenseEditForm.value.funding_source,
    allocation_id: expenseEditForm.value.allocation_id || null,
    spent_on: expenseEditForm.value.spent_on,
    notes: expenseEditForm.value.notes,
    transaction_by_name: expenseEditForm.value.transaction_by_name,
  })
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path.map(String).join('.')
      if (key && !errors[key]) errors[key] = issue.message
    }
    expenseEditFieldErrors.value = errors
    expenseEditError.value = 'Some fields need attention'
    return
  }
  savingExpenseEdit.value = true
  expenseEditError.value = ''
  expenseEditFieldErrors.value = {}
  try {
    await api.patch(`/api/events/${id}/expenses/${editingExpenseId.value}`, {
      category: parsed.data.category,
      ...(parsed.data.category === 'other'
        ? { category_other_label: parsed.data.category_other_label ?? '' }
        : {}),
      amount: parsed.data.amount,
      currency: parsed.data.currency,
      funding_source: parsed.data.funding_source,
      allocation_id: parsed.data.allocation_id ?? null,
      spent_on: parsed.data.spent_on,
      notes: parsed.data.notes ?? null,
      transaction_by_name: parsed.data.transaction_by_name ?? null,
    })
    showExpenseEditForm.value = false
    editingExpenseId.value = ''
    await loadExpenses()
    void loadFinances()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    expenseEditError.value = error.message ?? 'Could not update that expense'
    expenseEditFieldErrors.value = error.fields ?? {}
  } finally {
    savingExpenseEdit.value = false
  }
}

function formatExpenseAmount(row: {
  amount?: string | number | null
  currency?: string | null
}): string {
  if (!expenseAmountVisible.value) return '—'
  const numeric = Number(row.amount ?? 0)
  const formatted = Number.isNaN(numeric) ? String(row.amount ?? 0) : formatMoney(numeric)
  return `${formatted} ${row.currency ?? ''}`.trim()
}

function expenseCategoryLabel(row: ExpenseRow): string {
  if (row.category === 'other' && row.category_other_label)
    return row.category_other_label
  return row.category.replace(/_/g, ' ')
}

async function loadExpenses(): Promise<void> {
  if (!canExpenses.value) {
    expenses.value = []
    return
  }
  expensesPending.value = true
  expensesError.value = ''
  try {
    const result = await api.get<{ data: ExpenseRow[] }>(`/api/events/${id}/expenses`)
    expenses.value = result.data.map((row) => ({
      ...row,
      id: String(row.id),
    }))
  } catch (cause) {
    expenses.value = []
    expensesError.value =
      cause instanceof ApiRequestError ? cause.message : 'Could not load expenses.'
  } finally {
    expensesPending.value = false
  }
}

async function submitExpense(): Promise<void> {
  const parsed = expenseFormSchema.safeParse({
    category: expenseForm.value.category,
    category_other_label: expenseForm.value.category_other_label || undefined,
    amount: expenseForm.value.amount,
    currency: expenseForm.value.currency,
    funding_source: expenseForm.value.funding_source,
    allocation_id: expenseForm.value.allocation_id || undefined,
    spent_on: expenseForm.value.spent_on,
    notes: expenseForm.value.notes || undefined,
    transaction_by_name: expenseForm.value.transaction_by_name || undefined,
  })
  if (!parsed.success) {
    const errors: Record<string, string> = {}
    for (const issue of parsed.error.issues) {
      const key = issue.path.map(String).join('.')
      if (key && !errors[key]) errors[key] = issue.message
    }
    expenseFieldErrors.value = errors
    expenseError.value = 'Some fields need attention'
    return
  }

  savingExpense.value = true
  expenseError.value = ''
  expenseFieldErrors.value = {}
  try {
    let receipt: string | undefined
    if (expenseReceiptFile.value) {
      const uploadBody = new FormData()
      uploadBody.append('file', expenseReceiptFile.value)
      try {
        const uploaded = await api.post<{ data: { id: string } }>(
          `/api/events/${id}/expenses/upload`,
          uploadBody,
        )
        receipt = uploaded.data.id
      } catch {
        expenseError.value =
          'Could not upload that receipt — check the file and try again'
        expenseFieldErrors.value = { file: 'Could not upload that receipt' }
        return
      }
    }
    await api.post(`/api/events/${id}/expenses`, {
      category: parsed.data.category,
      ...(parsed.data.category_other_label
        ? { category_other_label: parsed.data.category_other_label }
        : {}),
      amount: parsed.data.amount,
      currency: parsed.data.currency,
      funding_source: parsed.data.funding_source,
      ...(parsed.data.allocation_id ? { allocation_id: parsed.data.allocation_id } : {}),
      spent_on: parsed.data.spent_on,
      ...(parsed.data.notes ? { notes: parsed.data.notes } : {}),
      ...(parsed.data.transaction_by_name
        ? { transaction_by_name: parsed.data.transaction_by_name }
        : {}),
      ...(receipt ? { receipt } : {}),
    })
    showExpenseForm.value = false
    expenseForm.value = {
      category: 'venue',
      category_other_label: '',
      amount: '',
      currency: 'NGN',
      funding_source: 'parent_church',
      allocation_id: '',
      spent_on: new Date().toISOString().slice(0, 10),
      notes: '',
      transaction_by_name: '',
    }
    expenseReceiptFile.value = null
    expenseReceiptName.value = ''
    await loadExpenses()
    void loadFinances()
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    expenseError.value = error.message ?? 'Could not record that expense'
    expenseFieldErrors.value = error.fields ?? {}
  } finally {
    savingExpense.value = false
  }
}

watch(
  () => [tab.value, canExpenses.value] as const,
  ([next, allowed]: readonly [TabId, boolean]) => {
    if (next === 'expenses' && allowed) {
      void loadExpenses()
      void loadBudgets()
      void loadExpenseCategories()
      void loadFinances()
    }
  },
  { immediate: true },
)
</script>

<template>
  <NuxtPage v-if="isChildRoute" />
  <div v-else>
    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-16"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      title="Could not load this programme"
      :description="error.message"
    />

    <template v-else-if="event">
      <!-- Hero (reference: back link, status pill, title, dates, public link) -->
      <div
        class="rounded-2xl bg-gradient-to-br from-primary-950 via-primary-900 to-primary-950 p-6 text-white"
      >
        <NuxtLink to="/events" class="text-xs text-primary-200 hover:text-white">
          ← All programmes
        </NuxtLink>
        <div class="mt-2 flex flex-wrap items-center gap-2">
          <UBadge :color="isActive ? 'error' : 'neutral'" variant="solid" size="xs">
            {{ isActive ? 'Live now' : isUpcoming ? 'Upcoming' : 'Past' }}
          </UBadge>
          <UBadge
            :color="heroRegistration.open ? 'success' : 'neutral'"
            variant="subtle"
            size="xs"
          >
            {{ heroRegistration.label }}
          </UBadge>
        </div>
        <h1 class="mt-2 text-2xl font-bold">{{ event.title }}</h1>
        <p class="mt-1 text-sm text-primary-200">
          {{
            event.event_type
              ? event.event_type.charAt(0).toUpperCase() + event.event_type.slice(1)
              : 'Event'
          }}{{ event.summary ? ` · ${event.summary}` : '' }}
        </p>
        <div
          class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-primary-100"
        >
          <span>
            <UIcon name="i-lucide-calendar" class="mr-1 inline size-3" />
            {{ formatDay(event.start_at)
            }}{{ event.end_at ? ` – ${formatDay(event.end_at)}` : '' }}
          </span>
          <span>
            <UIcon name="i-lucide-map-pin" class="mr-1 inline size-3" />
            {{ event.branch_name || 'Area-wide' }}
          </span>
          <span
            class="ml-auto inline-flex items-center gap-1 rounded-lg bg-white px-2 py-1 font-mono text-[11px] text-gray-700"
          >
            <UIcon name="i-lucide-globe" class="size-3" />{{ publicLink }}
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-copy"
              aria-label="Copy public registration link"
              @click="copyPublicLink()"
            />
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-external-link"
              aria-label="Open public registration form"
              :to="publicLink"
            />
          </span>
        </div>
        <div
          v-if="canEdit"
          class="mt-4 flex flex-wrap gap-2 border-t border-white/15 pt-3"
        >
          <UButton
            v-if="event.status !== 'published'"
            size="xs"
            label="Publish"
            :loading="savingStatus"
            @click="setStatus('published')"
          />
          <UButton
            v-if="event.status === 'published'"
            size="xs"
            color="neutral"
            variant="outline"
            label="Close registration"
            :loading="savingStatus"
            @click="setStatus('closed')"
          />
          <UButton
            v-if="event.status !== 'cancelled'"
            size="xs"
            color="error"
            variant="outline"
            label="Cancel event"
            :loading="savingStatus"
            @click="setStatus('cancelled')"
          />
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            label="Edit programme"
            icon="i-lucide-pencil"
            @click="showEdit = true"
          />
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            label="Duplicate"
            icon="i-lucide-copy"
            :loading="duplicating"
            @click="duplicateEvent()"
          />
          <UButton
            v-if="canDeleteEvent"
            size="xs"
            color="error"
            variant="outline"
            label="Delete"
            icon="i-lucide-trash-2"
            @click="openDeleteEvent()"
          />
        </div>
      </div>

      <UAlert
        v-if="actionError"
        class="mt-4"
        color="error"
        variant="subtle"
        :description="actionError"
      />
      <UAlert
        v-if="restrictedMessage"
        class="mt-4"
        color="warning"
        variant="subtle"
        icon="i-lucide-shield-alert"
        title="Restricted on this account"
        :description="restrictedMessage"
      />
      <UAlert
        v-if="event.visibility === 'public' && event.status !== 'published'"
        class="mt-4"
        color="warning"
        variant="subtle"
        icon="i-lucide-eye-off"
        title="Not on the public page yet"
        description="This programme is marked public but not published — it will not appear on the public page, calendar or registration picker until published. Change the status above."
      />
      <UAlert
        v-if="event.is_series"
        class="mt-4"
        color="info"
        variant="subtle"
        icon="i-lucide-repeat"
        title="Recurring series"
        description="This is the staff-only series container. Open an occurrence to manage its attendance, minutes, feedback and reports."
      />
      <UAlert
        v-else-if="event.registration_mode === 'none'"
        class="mt-4"
        color="info"
        variant="subtle"
        icon="i-lucide-user-x"
        title="No registration list"
        description="This occurrence collects public feedback, attendance and minutes, but no registrations."
      />

      <!-- 7 tabs -->
      <nav aria-label="Programme sections" class="mt-4">
        <div
          class="flex gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
        >
          <button
            v-for="entry in shownTabs"
            :key="entry.id"
            type="button"
            :aria-current="tab === entry.id ? 'page' : undefined"
            :class="[
              'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2.5 text-sm',
              tab === entry.id
                ? 'bg-primary-950 font-medium text-white'
                : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
            ]"
            @click="goTab(entry.id)"
          >
            <UIcon :name="entry.icon" class="size-4" />{{ entry.label }}
          </button>
        </div>
      </nav>

      <!-- OVERVIEW -->
      <section v-if="tab === 'overview'" aria-label="Programme overview" class="mt-4">
        <UCard v-if="event.is_series" class="mb-4">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-sm font-semibold">Series occurrences</h2>
                <p class="text-xs text-gray-500">
                  Each occurrence has its own attendance, minutes, feedback and reports.
                </p>
              </div>
              <UBadge color="info" variant="subtle">
                {{ seriesOccurrences.length }} occurrence{{
                  seriesOccurrences.length === 1 ? '' : 's'
                }}
              </UBadge>
            </div>
          </template>
          <p
            v-if="seriesLoading"
            role="status"
            aria-live="polite"
            class="py-4 text-sm text-gray-500"
          >
            Loading occurrences…
          </p>
          <p
            v-else-if="seriesOccurrences.length === 0"
            class="py-4 text-sm text-gray-500"
          >
            No occurrences were generated for this series.
          </p>
          <ul v-else class="divide-y divide-gray-100 text-sm dark:divide-gray-800">
            <li
              v-for="occurrence in seriesOccurrences"
              :key="occurrence.id"
              class="flex flex-wrap items-center gap-2 py-2"
            >
              <NuxtLink
                :to="`/events/${occurrence.id}`"
                class="min-w-0 flex-1 truncate font-medium text-primary-600 hover:underline"
              >
                {{ occurrence.title }}
              </NuxtLink>
              <span class="text-xs text-gray-500">{{
                formatDay(occurrence.start_at)
              }}</span>
              <UBadge color="neutral" variant="subtle">{{ occurrence.status }}</UBadge>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                label="Reports"
                :to="`/events/${occurrence.id}?tab=reports`"
              />
            </li>
          </ul>
        </UCard>
        <p class="mb-3 text-xs text-gray-500 dark:text-gray-400">
          At a glance
          <span class="float-right">
            <UIcon name="i-lucide-map-pin" class="mr-1 inline size-3" />{{ scopePill }}
          </span>
        </p>
        <div class="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          <StatCard label="Registered" :value="event.registered_count" hint="All time" />
          <StatCard
            label="Checked in"
            :value="event.attended_count"
            :hint="`${share(event.attended_count)} of registered`"
          />
          <StatCard
            label="Confirmed"
            :value="event.confirmed_count"
            hint="Confirmed registrations"
          />
          <StatCard
            label="Blessings linked"
            :value="`${event.blessings.length}`"
            hint="Blessing records on this event"
          />
        </div>

        <div class="mt-4 grid gap-4 xl:grid-cols-2">
          <UCard>
            <template #header
              ><h2 class="text-sm font-semibold">Registrations over time</h2>
              <p class="text-xs text-gray-500">New registrations per day</p></template
            >
            <EmptyState
              v-if="overTime.length === 0"
              title="No registrations yet"
              description="Share the public registration link to start collecting sign-ups."
            />
            <template v-else>
              <div
                class="flex h-28 items-end gap-1"
                role="img"
                aria-label="Registrations per day"
              >
                <div
                  v-for="[day, count] in overTime"
                  :key="day"
                  class="flex-1 rounded-t bg-primary-900"
                  :style="{
                    height: `${Math.max(4, (count / Math.max(1, overTimePeak)) * 100)}%`,
                  }"
                  :title="`${day}: ${count}`"
                />
              </div>
              <!-- Review item 5: axis endpoints readable without hover/touch. -->
              <div
                class="mt-1 flex justify-between text-xs text-gray-500"
                aria-hidden="true"
              >
                <span>{{ overTime[0][0] }}</span>
                <span>{{ overTime[overTime.length - 1][0] }}</span>
              </div>
              <table v-table-standard class="sr-only">
                <caption>
                  Registrations per day
                </caption>
                <tbody>
                  <tr v-for="[day, count] in overTime" :key="day">
                    <th scope="row">{{ day }}</th>
                    <td>{{ count }}</td>
                  </tr>
                </tbody>
              </table>
              <div class="mt-2 flex justify-between text-xs text-gray-500">
                <span
                  >Last 7 days:
                  <strong class="tabular-nums">{{ overTimeLast7 }}</strong></span
                >
                <span v-if="busiestDay"
                  >Busiest day:
                  <strong>{{ busiestDay[0] }}</strong>
                  ·
                  <strong class="tabular-nums">{{ overTimePeak }}</strong></span
                >
              </div>
            </template>
          </UCard>

          <UCard>
            <template #header
              ><h2 class="text-sm font-semibold">Who's coming</h2></template
            >
            <EmptyState
              v-if="totalActive === 0"
              title="Nobody registered yet"
              description="Age-group and status breakdowns appear here."
            />
            <div v-else class="space-y-4">
              <div>
                <p class="mb-1 text-xs uppercase tracking-wide text-gray-500">
                  Age group
                </p>
                <div v-for="[label, count] in byAgeGroup" :key="label" class="mb-1.5">
                  <div class="flex justify-between text-xs">
                    <span>{{ label }}</span>
                    <span class="tabular-nums">{{ count }} · {{ share(count) }}</span>
                  </div>
                  <div class="h-1.5 rounded bg-gray-100 dark:bg-gray-800">
                    <div
                      class="h-1.5 rounded bg-primary-900"
                      :style="{ width: share(count) }"
                    />
                  </div>
                </div>
              </div>
              <div>
                <p class="mb-1 text-xs uppercase tracking-wide text-gray-500">Status</p>
                <div v-for="[label, count] in byStatus" :key="label" class="mb-1.5">
                  <div class="flex justify-between text-xs">
                    <span class="capitalize">{{ label }}</span>
                    <span class="tabular-nums">{{ count }} · {{ share(count) }}</span>
                  </div>
                  <div class="h-1.5 rounded bg-gray-100 dark:bg-gray-800">
                    <div
                      class="h-1.5 rounded bg-primary-900"
                      :style="{ width: share(count) }"
                    />
                  </div>
                </div>
              </div>
            </div>
          </UCard>
        </div>

        <UCard v-if="canAttendance && sessionAttendanceStats.length > 0" class="mt-4">
          <template #header>
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 class="text-sm font-semibold">Attendance by session</h2>
                <p class="text-xs text-gray-500">
                  Recorded session headcounts and the average across recorded sessions.
                </p>
              </div>
              <UBadge color="neutral" variant="subtle">
                Average {{ averageSessionAttendance }}
              </UBadge>
            </div>
          </template>
          <ul class="grid gap-2 sm:grid-cols-2">
            <li
              v-for="session in sessionAttendanceStats"
              :key="session.id"
              class="flex items-center justify-between rounded-lg border border-gray-100 px-3 py-2 text-sm dark:border-gray-800"
            >
              <span class="min-w-0">
                <span class="block truncate font-medium">{{ session.name }}</span>
                <span class="text-xs text-gray-500">{{ session.date }}</span>
              </span>
              <span class="tabular-nums font-semibold">{{ session.total }}</span>
            </li>
          </ul>
        </UCard>

        <div v-if="canExpenses" class="mt-4 grid gap-4 xl:grid-cols-2">
          <UCard id="expenses-by-category">
            <template #header>
              <div class="flex items-start justify-between gap-2">
                <div>
                  <h2 class="text-sm font-semibold">Expenses by category</h2>
                  <p class="text-xs text-gray-500">Recorded spend for this programme.</p>
                </div>
                <div class="flex items-center gap-2">
                  <CopyImageButton
                    target-id="expenses-by-category"
                    file-name="expenses-by-category.png"
                  />
                  <UBadge color="neutral" variant="subtle">
                    {{ formatMoney(expenseTotal) }} {{ event.currency ?? '' }}
                  </UBadge>
                </div>
              </div>
            </template>
            <EmptyState
              v-if="expenseBreakdown.length === 0"
              title="No expenses yet"
              description="Recorded expenses will appear here by category."
            />
            <div v-else class="space-y-2">
              <div
                v-for="[label, amount] in expenseBreakdown"
                :key="label"
                class="text-xs"
              >
                <div class="flex justify-between gap-2">
                  <span class="truncate">{{ label }}</span>
                  <span class="tabular-nums">{{ formatMoney(amount) }}</span>
                </div>
                <div class="mt-1 h-1.5 rounded bg-gray-100 dark:bg-gray-800">
                  <div
                    class="h-1.5 rounded bg-primary-900"
                    :style="{
                      width: `${Math.max(
                        4,
                        (amount / Math.max(1, expenseBreakdownPeak)) * 100,
                      )}%`,
                    }"
                  />
                </div>
              </div>
            </div>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="text-sm font-semibold">Downloads and shares</h2>
              <p class="text-xs text-gray-500">
                Flyer downloads/shares and resources published for this programme.
              </p>
            </template>
            <div class="grid grid-cols-2 gap-3">
              <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                <p class="text-2xl font-bold tabular-nums">{{ inviteStats.flyers }}</p>
                <p class="text-xs text-gray-500">Flyer downloads / shares</p>
              </div>
              <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                <p class="text-2xl font-bold tabular-nums">
                  {{ event.resources?.length ?? 0 }}
                </p>
                <p class="text-xs text-gray-500">Resources published</p>
              </div>
            </div>
          </UCard>
        </div>

        <UCard class="mt-4">
          <template #header>
            <div class="flex items-center justify-between">
              <div>
                <h2 class="text-sm font-semibold">By branch</h2>
                <p class="text-xs text-gray-500">
                  Select scope on the list to narrow this table
                </p>
              </div>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                label="All"
                to="/events"
              />
            </div>
          </template>
          <EmptyState
            v-if="byBranch.length === 0"
            title="No data yet"
            description="Branch breakdowns appear once registrations arrive."
          />
          <div v-else class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-sm">
              <thead>
                <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-3 py-2 font-medium">Branch</th>
                  <th class="px-3 py-2 font-medium">Registered</th>
                  <th class="px-3 py-2 font-medium">Checked in</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr
                  v-for="([label, count], rowIndex) in byBranch"
                  :key="label"
                  :class="rowIndex % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
                >
                  <td class="px-3 py-2 font-medium">{{ label }}</td>
                  <td class="px-3 py-2 tabular-nums">{{ count }}</td>
                  <td class="px-3 py-2 tabular-nums">
                    {{ byBranchCheckin.get(label) ?? 0 }}
                  </td>
                </tr>
                <tr class="border-t-2 border-gray-200 font-medium dark:border-gray-700">
                  <td class="px-3 py-2">Total</td>
                  <td class="px-3 py-2 tabular-nums">{{ totalActive }}</td>
                  <td class="px-3 py-2 tabular-nums">{{ event.attended_count }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>

        <div class="mt-4 grid gap-4 xl:grid-cols-2">
          <UCard v-if="event.payments_enabled">
            <template #header
              ><h2 class="text-sm font-semibold">Payment status</h2></template
            >
            <EmptyState
              v-if="byPayment.length === 0"
              title="No data yet"
              description="Payment breakdowns appear once registrations arrive."
            />
            <ul v-else class="space-y-1.5 text-sm">
              <li
                v-for="[label, count] in byPayment"
                :key="label"
                class="flex justify-between"
              >
                <span class="capitalize">{{ label }}</span>
                <span class="tabular-nums">{{ count }} · {{ share(count) }}</span>
              </li>
            </ul>
          </UCard>
          <UCard>
            <template #header
              ><h2 class="text-sm font-semibold">Registration source</h2></template
            >
            <EmptyState
              v-if="bySource.length === 0"
              title="No data yet"
              description="Source breakdowns appear once registrations arrive."
            />
            <ul v-else class="space-y-1.5 text-sm">
              <li
                v-for="[label, count] in bySource"
                :key="label"
                class="flex justify-between"
              >
                <span class="capitalize">{{ label }}</span>
                <span class="tabular-nums">{{ count }} · {{ share(count) }}</span>
              </li>
            </ul>
          </UCard>
        </div>

        <UCard
          v-if="canReadEventFeedback && (isAreaWideEvent || eventFeedbackRows.length > 0)"
          class="mt-4"
        >
          <template #header>
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 class="text-sm font-semibold">
                  {{
                    isSingleLocationEvent
                      ? 'Feedback submissions'
                      : 'Branch feedback submissions'
                  }}
                </h2>
                <p class="text-xs text-gray-500">
                  {{
                    isSingleLocationEvent
                      ? 'Single-location event — feedback responses are listed without marking other branches incomplete.'
                      : 'Feedback attributed to each branch — for area-wide events held in every branch, this shows who has submitted and who is yet to submit.'
                  }}
                </p>
              </div>
              <UBadge v-if="isSingleLocationEvent" color="info" variant="subtle">
                Single location
              </UBadge>
              <UBadge
                v-else
                :color="
                  branchFeedbackChecks.length > 0 && branchFeedbackMissing.length === 0
                    ? 'success'
                    : 'warning'
                "
                variant="subtle"
              >
                {{ branchFeedbackSubmitted.length }} /
                {{ branchFeedbackChecks.length }} branches
              </UBadge>
            </div>
          </template>
          <p
            v-if="eventFeedbackLoading && !eventFeedbackLoaded"
            role="status"
            aria-live="polite"
            class="text-sm text-gray-500"
          >
            Loading feedback submissions…
          </p>
          <UAlert
            v-else-if="eventFeedbackError"
            color="error"
            variant="subtle"
            :description="eventFeedbackError"
          />
          <template v-else>
            <p
              v-if="isSingleLocationEvent"
              class="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/30 dark:text-blue-100"
            >
              Single-location event — branches are not tracked as incomplete.
            </p>
            <div
              v-if="!isSingleLocationEvent && branchFeedbackMissing.length > 0"
              class="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950/30"
            >
              <p class="font-medium text-amber-800 dark:text-amber-200">
                Branches yet to submit ({{ branchFeedbackMissing.length }})
              </p>
              <div class="mt-2 flex flex-wrap gap-1.5">
                <UBadge
                  v-for="check in branchFeedbackMissing"
                  :key="`missing-${check.branch.id}`"
                  color="warning"
                  variant="subtle"
                >
                  {{ check.branch.name }}
                </UBadge>
              </div>
            </div>
            <p
              v-else-if="!isSingleLocationEvent && branchFeedbackChecks.length > 0"
              class="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/30 dark:text-green-200"
            >
              Every visible branch has submitted feedback.
            </p>
            <ul
              v-if="branchFeedbackChecks.length > 0"
              class="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3"
            >
              <li
                v-for="check in branchFeedbackChecks"
                :key="`overview-fb-${check.branch.id}`"
                class="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
              >
                <span class="min-w-0 flex-1 truncate font-medium">
                  {{ check.branch.name }}
                </span>
                <span v-if="check.average !== null" class="text-xs text-amber-600">
                  {{ check.average }}/5
                </span>
                <UBadge
                  :color="check.count > 0 ? 'success' : 'neutral'"
                  variant="subtle"
                  size="xs"
                >
                  {{
                    check.count > 0
                      ? `${check.count} response${check.count === 1 ? '' : 's'}`
                      : 'Yet to submit'
                  }}
                </UBadge>
              </li>
            </ul>
            <p v-if="unassignedFeedbackCount > 0" class="mt-2 text-xs text-gray-500">
              {{ unassignedFeedbackCount }} response(s) are not linked to a branch.
            </p>
            <div class="mt-3">
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-message-square-text"
                label="Open Feedback tab"
                @click="openEventFeedbackTab"
              />
            </div>
          </template>
        </UCard>

        <UCard class="mt-4">
          <template #header>
            <div>
              <h2 class="text-sm font-semibold">Programme photos</h2>
              <p class="text-xs text-gray-500">
                Event photos are stored in S3 and can be synced to a Google Photo Album.
              </p>
            </div>
          </template>
          <PhotoAttachments
            entity-type="event"
            :entity-id="id"
            :can-manage="canEdit"
            heading="Event photos"
          />
        </UCard>

        <CollaboratorsCard :event-id="id" :can-manage="canEdit" class="mt-4" />

        <!-- AFC-871 slice 2: per-section visibility + programme content. -->
        <div v-if="canEdit && event" class="mt-4">
          <EventSectionEditors :event="event" @refreshed="refresh" />
        </div>
        <!-- Visitors, invitations and flyer reach (moved from Reports).
          A single reach panel on the overview: the three management links
          plus invitation counts per channel and generated flyers. -->
        <UCard class="mt-4">
          <template #header>
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 class="text-sm font-semibold">Public reach and invitations</h2>
                <p class="text-xs text-gray-500">
                  Invite people, manage visitors and see invitation and flyer counts for
                  this programme. Scoped by your area, zone and branch.
                </p>
              </div>
              <div class="flex flex-wrap gap-2">
                <UButton
                  v-if="event.invite_a_friend_enabled !== false"
                  size="sm"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-mail-plus"
                  label="Invite someone"
                  :to="`/events/${event.id}/invite`"
                />
                <UBadge
                  v-else
                  color="neutral"
                  variant="subtle"
                  class="self-center"
                  title="Turn Invite a Friend on in the event settings to enable invitations"
                >
                  Invite a Friend off
                </UBadge>
                <UButton
                  size="sm"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-users"
                  label="Manage visitors"
                  :to="`/visitors?event=${event.id}`"
                />
                <UButton
                  size="sm"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-send"
                  label="Sent invitations"
                  @click="goTab('invitations')"
                />
              </div>
            </div>
          </template>
          <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
            <StatCard
              label="Invitations"
              :value="String(inviteStats.total)"
              hint="All channels"
            />
            <StatCard
              label="WhatsApp"
              :value="String(inviteStats.whatsapp)"
              hint="Church WhatsApp"
            />
            <StatCard label="SMS" :value="String(inviteStats.sms)" hint="Text messages" />
            <StatCard
              label="Other / auto"
              :value="String(inviteStats.auto)"
              hint="Link or automatic"
            />
            <StatCard
              label="Flyers generated"
              :value="String(inviteStats.flyers)"
              hint="Downloaded or shared"
            />
          </div>
        </UCard>
      </section>

      <!-- INVITATIONS (Dec 2026: All + My invitations live on the event) -->
      <section v-if="tab === 'invitations'" aria-label="Invitations" class="mt-4">
        <EventInvitationsPanel :event-id="id" />
      </section>

      <!-- REGISTRATIONS -->
      <section v-if="tab === 'registrations'" aria-label="Registrations" class="mt-4">
        <div class="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <p>
            <strong class="tabular-nums">{{ filteredRegs.length }}</strong> registrations
          </p>
          <span class="text-xs text-gray-500">
            <UIcon name="i-lucide-map-pin" class="mr-1 inline size-3" />{{ scopePill }}
          </span>
          <span class="ml-auto flex w-full flex-wrap gap-2 sm:w-auto">
            <UButton
              v-if="canExport"
              :to="`/api/events/${event.id}/registrations.csv`"
              external
              color="neutral"
              variant="outline"
              size="sm"
              icon="i-lucide-download"
              label="Export CSV"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-refresh-cw"
              label="Refresh"
              :loading="pending"
              @click="() => refresh()"
            />
            <UButton
              v-if="canCreateRegistrations"
              size="sm"
              icon="i-lucide-user-plus"
              label="Add registrant"
              @click="showWalkinForm = true"
            />
            <UButton
              v-if="canCreateRegistrations"
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-users"
              label="Group registration"
              @click="showGroupForm = true"
            />
            <UButton
              v-if="canUpdateRegistrations"
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-mail"
              label="Message registrations"
              @click="showComms = true"
            />
            <UButton
              v-if="canUpdateRegistrations"
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-user-plus"
              label="Invite not registered"
              @click="showInviteGaps = true"
            />
          </span>
        </div>

        <UCard>
          <div class="flex flex-col gap-2 lg:flex-row">
            <div class="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row">
              <SearchInput
                v-model="regSearch"
                placeholder="Search name, reg no, phone or email"
                aria-label="Search registrations"
                class="w-full min-w-0 sm:flex-1"
              />
            </div>
            <USelectMenu
              v-model="regStatuses"
              :items="regStatusOptions"
              value-key="value"
              multiple
              placeholder="Status"
              class="w-full lg:w-auto"
              aria-label="Filter by status"
            />
            <USelectMenu
              v-model="regCheckins"
              :items="regCheckinOptions"
              value-key="value"
              multiple
              placeholder="Check-in"
              class="w-full lg:w-auto"
              aria-label="Filter by check-in"
            />
            <USelectMenu
              v-model="regBranches"
              :items="regBranchOptions"
              value-key="value"
              multiple
              searchable
              placeholder="Branches"
              class="w-full lg:w-auto"
              aria-label="Filter by branch"
            />
            <USelectMenu
              v-model="regAgeGroups"
              :items="regAgeGroupOptions"
              value-key="value"
              multiple
              placeholder="Age"
              class="w-full lg:w-auto"
              aria-label="Filter by age group"
            />
            <USelectMenu
              v-model="regCategories"
              :items="regCategoryOptions"
              value-key="value"
              multiple
              placeholder="Type"
              class="w-full lg:w-auto"
              aria-label="Filter by participant type"
            />
            <USelect
              v-model="regSort"
              :items="regSortOptions"
              class="w-full lg:w-auto"
              aria-label="Sort registrations"
            />
          </div>
          <p class="mt-2 text-xs text-gray-500">
            Gender, marital, membership, mode and education filters need fields
            registrations do not collect — omitted rather than guessed.
          </p>

          <UAlert
            v-if="registrationActionError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Check-in failed"
            :description="registrationActionError"
          />
          <UAlert
            v-if="registrationActionMessage"
            class="mt-3"
            color="success"
            variant="subtle"
            :title="registrationActionMessage"
          />
          <UAlert
            v-if="!canReadRegistrations"
            class="mt-3"
            color="warning"
            variant="subtle"
            title="Registration list not available"
            description="Your role can see the event but does not hold a read grant on registrations."
          />
          <EmptyState
            v-else-if="filteredRegs.length === 0"
            class="mt-3"
            title="No registrations match"
            description="Try a different search or add the first registrant."
          />
          <template v-else>
            <div class="mt-3 space-y-2 sm:hidden">
              <div
                v-for="registration in filteredRegs"
                :key="`mobile-${registration.id}`"
                class="rounded-xl border border-gray-200 p-3 dark:border-gray-800"
              >
                <div class="flex items-start justify-between gap-2">
                  <div class="min-w-0">
                    <div class="flex items-center gap-1.5">
                      <p class="truncate font-medium">{{ registration.person_name }}</p>
                      <span
                        class="inline-flex shrink-0 items-center gap-1"
                        aria-label="Ticket delivery status"
                      >
                        <UIcon
                          name="i-lucide-mail"
                          class="size-3.5"
                          :class="
                            registrationEmailSent(registration)
                              ? 'text-emerald-600'
                              : 'text-red-500'
                          "
                          :title="
                            registrationEmailSent(registration)
                              ? 'Ticket email sent'
                              : 'Ticket email not sent'
                          "
                        />
                        <UIcon
                          name="i-lucide-message-circle"
                          class="size-3.5"
                          :class="
                            registrationWhatsappSent(registration)
                              ? 'text-emerald-600'
                              : 'text-red-500'
                          "
                          :title="
                            registrationWhatsappSent(registration)
                              ? 'WhatsApp ticket sent'
                              : 'WhatsApp ticket not sent'
                          "
                        />
                      </span>
                    </div>
                    <p class="truncate text-xs text-gray-500">
                      {{ registration.ticket_code || 'No ticket code' }} ·
                      {{ registration.email || 'no email' }}
                    </p>
                  </div>
                  <UCheckbox
                    :model-value="selectedRegs.has(registration.id)"
                    :aria-label="`Select ${registration.person_name}`"
                    @update:model-value="toggleOne(registration.id)"
                  />
                </div>
                <div class="mt-2 flex flex-wrap gap-1">
                  <UBadge color="neutral" variant="subtle">
                    {{
                      PARTICIPANT_CATEGORY_LABELS[
                        registration.participant_category ?? 'participant'
                      ]
                    }}
                  </UBadge>
                  <UBadge
                    v-for="tag in registration.extra_categories ?? []"
                    :key="tag"
                    color="primary"
                    variant="subtle"
                  >
                    +{{ PARTICIPANT_CATEGORY_LABELS[tag] ?? tag }}
                  </UBadge>
                  <UBadge v-if="registration.visitor" color="warning" variant="subtle">
                    Visitor
                  </UBadge>
                  <UBadge
                    :color="
                      registrationColor[registration.registration_status] ?? 'neutral'
                    "
                    variant="subtle"
                  >
                    {{
                      registrationStatusLabel[registration.registration_status] ??
                      registration.registration_status
                    }}
                  </UBadge>
                </div>
                <p class="mt-2 text-xs text-gray-500">
                  {{ registration.phone || 'No phone' }} ·
                  {{ branchNameOf(registration.branch) ?? 'Area-wide' }}
                </p>
                <div
                  v-if="canUpdateRegistrations"
                  class="mt-2 flex flex-wrap items-center gap-1.5"
                >
                  <UButton
                    v-if="
                      registration.registration_status !== 'attended' &&
                      registration.registration_status !== 'cancelled'
                    "
                    size="xs"
                    color="success"
                    variant="soft"
                    icon="i-lucide-user-check"
                    label="Check in"
                    :loading="checkingInRegistrationId === registration.id"
                    @click="manualCheckIn(registration)"
                  />
                  <UBadge
                    v-else-if="registration.registration_status === 'attended'"
                    color="success"
                    variant="subtle"
                    size="xs"
                  >
                    Checked in
                  </UBadge>
                  <UButton
                    v-if="registration.registration_status === 'attended'"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-printer"
                    label="Print badge"
                    :loading="queueingRegistrationId === registration.id"
                    @click="printRegistrationBadge(registration)"
                  />
                  <UButton
                    v-if="registration.registration_status === 'attended'"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-undo-2"
                    label="Undo check-in"
                    :loading="checkingInRegistrationId === registration.id"
                    @click="undoCheckIn(registration)"
                  />
                  <UDropdownMenu
                    :items="registrationMenuItems(registration)"
                    :content="{ align: 'end' }"
                  >
                    <UButton
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-ellipsis-vertical"
                      aria-label="Registration actions"
                    />
                  </UDropdownMenu>
                </div>
              </div>
            </div>
            <div class="mt-3 hidden overflow-x-auto sm:block">
              <table
                v-table-standard
                class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
              >
                <thead>
                  <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                    <th class="px-2 py-2">
                      <UCheckbox
                        :model-value="allSelected"
                        aria-label="Select all registrations"
                        @update:model-value="toggleAll()"
                      />
                    </th>
                    <SortableTh
                      label="Reg no"
                      sort-key="ticket_code"
                      :active-key="regSortKey"
                      :direction="regSortDir"
                      @sort="toggleRegSort"
                    />
                    <SortableTh
                      label="Name"
                      sort-key="person_name"
                      :active-key="regSortKey"
                      :direction="regSortDir"
                      @sort="toggleRegSort"
                    />
                    <SortableTh
                      label="Phone"
                      sort-key="phone"
                      :active-key="regSortKey"
                      :direction="regSortDir"
                      header-class="hidden sm:table-cell"
                      @sort="toggleRegSort"
                    />
                    <SortableTh
                      label="Branch"
                      sort-key="branch"
                      :active-key="regSortKey"
                      :direction="regSortDir"
                      header-class="hidden md:table-cell"
                      @sort="toggleRegSort"
                    />
                    <SortableTh
                      label="Registered"
                      sort-key="created_at"
                      :active-key="regSortKey"
                      :direction="regSortDir"
                      header-class="hidden lg:table-cell"
                      @sort="toggleRegSort"
                    />
                    <SortableTh
                      label="Type"
                      sort-key="participant_category"
                      :active-key="regSortKey"
                      :direction="regSortDir"
                      @sort="toggleRegSort"
                    />
                    <SortableTh
                      label="Ticket status"
                      sort-key="registration_status"
                      :active-key="regSortKey"
                      :direction="regSortDir"
                      @sort="toggleRegSort"
                    />
                    <th v-if="canUpdateRegistrations" class="px-3 py-2">
                      <span class="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr v-for="registration in filteredRegs" :key="registration.id">
                    <td class="px-2 py-3">
                      <UCheckbox
                        :model-value="selectedRegs.has(registration.id)"
                        :aria-label="`Select ${registration.person_name}`"
                        @update:model-value="toggleOne(registration.id)"
                      />
                    </td>
                    <td class="px-3 py-3 font-mono text-xs">
                      {{ registration.ticket_code || '—' }}
                    </td>
                    <td class="px-3 py-3">
                      <div class="flex items-center gap-1.5">
                        <p class="font-medium">{{ registration.person_name }}</p>
                        <span
                          class="inline-flex shrink-0 items-center gap-1"
                          aria-label="Ticket delivery status"
                        >
                          <UIcon
                            name="i-lucide-mail"
                            class="size-3.5"
                            :class="
                              registrationEmailSent(registration)
                                ? 'text-emerald-600'
                                : 'text-red-500'
                            "
                            :title="
                              registrationEmailSent(registration)
                                ? 'Ticket email sent'
                                : 'Ticket email not sent'
                            "
                          />
                          <UIcon
                            name="i-lucide-message-circle"
                            class="size-3.5"
                            :class="
                              registrationWhatsappSent(registration)
                                ? 'text-emerald-600'
                                : 'text-red-500'
                            "
                            :title="
                              registrationWhatsappSent(registration)
                                ? 'WhatsApp ticket sent'
                                : 'WhatsApp ticket not sent'
                            "
                          />
                        </span>
                      </div>
                      <p class="text-xs text-gray-500">{{ registration.email || '' }}</p>
                    </td>
                    <td
                      class="hidden px-3 py-3 text-gray-600 dark:text-gray-300 sm:table-cell"
                    >
                      {{ registration.phone || '—' }}
                    </td>
                    <td
                      class="hidden px-3 py-3 text-gray-600 dark:text-gray-300 md:table-cell"
                    >
                      {{ branchNameOf(registration.branch) ?? '—' }}
                    </td>
                    <td
                      class="hidden px-3 py-3 text-gray-600 dark:text-gray-300 lg:table-cell"
                    >
                      {{ formatDay(registration.created_at) }}
                    </td>
                    <td class="px-3 py-3">
                      <div class="flex flex-wrap gap-1">
                        <UBadge color="neutral" variant="subtle">
                          {{
                            PARTICIPANT_CATEGORY_LABELS[
                              registration.participant_category ?? 'participant'
                            ]
                          }}
                        </UBadge>
                        <UBadge
                          v-for="tag in registration.extra_categories ?? []"
                          :key="tag"
                          color="primary"
                          variant="subtle"
                        >
                          +{{ PARTICIPANT_CATEGORY_LABELS[tag] ?? tag }}
                        </UBadge>
                        <UBadge
                          v-if="registration.visitor"
                          color="warning"
                          variant="subtle"
                        >
                          Visitor
                        </UBadge>
                      </div>
                    </td>
                    <td class="px-3 py-3">
                      <UBadge
                        :color="
                          registrationColor[registration.registration_status] ?? 'neutral'
                        "
                        variant="subtle"
                      >
                        {{
                          registrationStatusLabel[registration.registration_status] ??
                          registration.registration_status
                        }}
                      </UBadge>
                    </td>
                    <td v-if="canUpdateRegistrations" class="px-3 py-3 text-right">
                      <div class="flex items-center justify-end gap-1">
                        <UButton
                          v-if="
                            registration.registration_status !== 'attended' &&
                            registration.registration_status !== 'cancelled'
                          "
                          size="xs"
                          color="success"
                          variant="soft"
                          icon="i-lucide-user-check"
                          label="Check in"
                          :loading="checkingInRegistrationId === registration.id"
                          @click="manualCheckIn(registration)"
                        />
                        <UBadge
                          v-else-if="registration.registration_status === 'attended'"
                          color="success"
                          variant="subtle"
                          size="xs"
                        >
                          Checked in
                        </UBadge>
                        <UButton
                          v-if="registration.registration_status === 'attended'"
                          size="xs"
                          color="neutral"
                          variant="outline"
                          icon="i-lucide-printer"
                          label="Print badge"
                          :loading="queueingRegistrationId === registration.id"
                          @click="printRegistrationBadge(registration)"
                        />
                        <UButton
                          v-if="registration.registration_status === 'attended'"
                          size="xs"
                          color="neutral"
                          variant="outline"
                          icon="i-lucide-undo-2"
                          label="Undo check-in"
                          :loading="checkingInRegistrationId === registration.id"
                          @click="undoCheckIn(registration)"
                        />
                        <UDropdownMenu
                          :items="registrationMenuItems(registration)"
                          :content="{ align: 'end' }"
                        >
                          <UButton
                            size="xs"
                            color="neutral"
                            variant="ghost"
                            icon="i-lucide-ellipsis-vertical"
                            aria-label="Registration actions"
                          />
                        </UDropdownMenu>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>
          <div
            class="mt-3 flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3 text-sm dark:border-gray-800"
          >
            <p class="text-xs text-gray-500">
              {{ selectedRegs.size }} of {{ filteredRegs.length }} selected
            </p>
            <p v-if="bulkMessage" class="text-xs text-green-600">{{ bulkMessage }}</p>
            <span class="ml-auto flex flex-wrap items-center gap-2">
              <USelect
                v-model="bulkCategory"
                :items="bulkCategoryOptions"
                size="sm"
                aria-label="Participant type for selected registrations"
              />
              <UButton
                size="sm"
                color="neutral"
                variant="outline"
                label="Set participant type"
                :loading="bulkUpdating"
                :disabled="selectedRegs.size === 0"
                @click="updateSelectedCategory()"
              />
              <USelect
                v-model="bulkTag"
                :items="bulkCategoryOptions"
                size="sm"
                aria-label="Extra tag for selected registrations"
              />
              <UButton
                size="sm"
                color="neutral"
                variant="outline"
                label="Add tag"
                :loading="bulkUpdating"
                :disabled="selectedRegs.size === 0"
                @click="updateSelectedTags('add')"
              />
              <UButton
                size="sm"
                color="neutral"
                variant="ghost"
                label="Remove tag"
                :loading="bulkUpdating"
                :disabled="selectedRegs.size === 0"
                @click="updateSelectedTags('remove')"
              />
              <USelect
                v-model="bulkStatus"
                :items="bulkStatusOptions"
                size="sm"
                aria-label="Ticket status for selected registrations"
              />
              <UButton
                size="sm"
                color="neutral"
                variant="outline"
                label="Set ticket status"
                :loading="bulkUpdating"
                :disabled="selectedRegs.size === 0"
                @click="updateSelectedStatus()"
              />
            </span>
          </div>
        </UCard>
      </section>

      <!-- ACCOMMODATION -->
      <section
        v-if="
          tab === 'accommodation' &&
          event.is_residential &&
          event.event_mode !== 'virtual'
        "
        aria-label="Accommodation"
        class="mt-4"
      >
        <EventAccommodationPanel :event-id="event.id" />
        <!-- TEAMS: assign participants after registration, with named colours -->
        <div class="mt-6">
          <UCard>
            <template #header>
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 class="text-base font-semibold">Teams</h2>
                  <p class="mt-1 text-sm text-gray-500">
                    Create named teams with a colour, then auto-assign participants
                    randomly and equally. Gender-based teams only receive that gender;
                    mixed teams receive everyone.
                  </p>
                </div>
                <div class="flex flex-wrap gap-2">
                  <UButton
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-sparkles"
                    label="Add suggested teams"
                    :loading="teamSaving"
                    @click="addSuggestedTeams()"
                  />
                  <UButton
                    icon="i-lucide-shuffle"
                    label="Auto-assign"
                    :loading="teamAssigning"
                    :disabled="teams.length === 0"
                    @click="autoAssignTeams()"
                  />
                  <UButton
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-send"
                    label="Notify teams"
                    :loading="teamNotifying"
                    :disabled="
                      teamParticipants.every((row: TeamParticipant) => !row.team)
                    "
                    @click="emailTeams()"
                  />
                </div>
              </div>
            </template>

            <UAlert
              v-if="teamsError"
              class="mb-3"
              color="error"
              variant="subtle"
              :description="teamsError"
            />
            <UAlert
              v-if="teamNotice"
              class="mb-3"
              color="success"
              variant="subtle"
              :description="teamNotice"
            />

            <div class="grid gap-3 sm:grid-cols-5">
              <UFormField label="Team name">
                <UInput
                  v-model="teamForm.name"
                  placeholder="e.g. Jasper"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Colour name">
                <UInput
                  v-model="teamForm.color_name"
                  placeholder="e.g. Red"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Colour">
                <input
                  v-model="teamForm.color_hex"
                  type="color"
                  class="h-9 w-full cursor-pointer rounded border border-gray-200 bg-transparent dark:border-gray-700"
                />
              </UFormField>
              <UFormField label="Scope">
                <USelect
                  v-model="teamForm.gender_scope"
                  :items="[
                    { label: 'Mixed', value: 'mixed' },
                    { label: 'Male only', value: 'male' },
                    { label: 'Female only', value: 'female' },
                  ]"
                  class="w-full"
                />
              </UFormField>
              <div class="flex items-end">
                <UButton
                  block
                  icon="i-lucide-plus"
                  label="Create team"
                  :loading="teamSaving"
                  @click="createTeam()"
                />
              </div>
            </div>

            <div
              v-if="teamsLoading"
              role="status"
              aria-live="polite"
              aria-label="Loading"
              class="mt-6 flex justify-center py-8"
            >
              <UIcon
                name="i-lucide-loader-circle"
                class="size-6 animate-spin text-gray-400"
              />
            </div>
            <div v-else class="mt-6">
              <p v-if="teams.length === 0" class="text-sm text-gray-500">
                No teams yet. Create one, or add the suggested precious-stone teams.
              </p>
              <ul v-else class="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                <li
                  v-for="team in teams"
                  :key="team.id"
                  class="flex items-center gap-3 rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-800"
                >
                  <span
                    class="inline-block size-4 shrink-0 rounded-full border border-black/10"
                    :style="{ backgroundColor: team.color_hex || '#D1D5DB' }"
                  />
                  <div class="min-w-0 flex-1">
                    <p class="truncate text-sm font-medium">
                      {{ team.name }}
                      <span v-if="team.color_name" class="text-gray-500">
                        — {{ team.color_name }}
                      </span>
                    </p>
                    <p class="text-xs text-gray-500">
                      {{ team.member_count }} member{{
                        team.member_count === 1 ? '' : 's'
                      }}
                      ·
                      {{ team.gender_scope }}
                    </p>
                  </div>
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    aria-label="Edit team"
                    @click="openTeamEdit(team)"
                  />
                  <UButton
                    size="xs"
                    color="error"
                    variant="ghost"
                    icon="i-lucide-trash-2"
                    aria-label="Delete team"
                    @click="deleteTeam(team)"
                  />
                </li>
              </ul>

              <div class="mt-6 overflow-x-auto">
                <table v-table-standard class="min-w-full text-sm">
                  <thead class="text-left text-xs uppercase tracking-wide text-gray-500">
                    <tr>
                      <th class="py-2 pr-3">Participant</th>
                      <th class="py-2 pr-3">Gender</th>
                      <th class="py-2 pr-3">Status</th>
                      <th class="py-2 pr-3">Team</th>
                      <th class="py-2">Role</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                    <tr v-for="participant in teamParticipants" :key="participant.id">
                      <td class="py-2 pr-3 font-medium">
                        {{ participant.name || 'Unnamed' }}
                      </td>
                      <td class="py-2 pr-3 capitalize text-gray-500">
                        {{ participant.gender }}
                      </td>
                      <td class="py-2 pr-3 capitalize text-gray-500">
                        {{ participant.registration_status }}
                      </td>
                      <td class="py-2 pr-3">
                        <USelect
                          :model-value="participant.team ?? ''"
                          :items="teamOptions"
                          class="w-48"
                          @update:model-value="
                            (value: string) => setParticipantTeam(participant, value)
                          "
                        />
                      </td>
                      <td class="py-2">
                        <USelect
                          :model-value="participant.team_role"
                          :items="[
                            { label: 'Member', value: 'member' },
                            { label: 'Leader', value: 'leader' },
                            { label: 'Assistant', value: 'assistant' },
                          ]"
                          class="w-36"
                          :disabled="!participant.team"
                          @update:model-value="
                            (value: string) => setParticipantRole(participant, value)
                          "
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
                <p
                  v-if="teamParticipants.length === 0"
                  class="mt-3 text-sm text-gray-500"
                >
                  No participants registered yet.
                </p>
              </div>
            </div>
          </UCard>
        </div>

        <UModal
          :dismissible="false"
          :open="editingTeam !== null"
          title="Edit team"
          @update:open="!$event && (editingTeam = null)"
        >
          <template #body>
            <div class="space-y-3">
              <UAlert
                v-if="teamEditError"
                color="error"
                variant="subtle"
                :description="teamEditError"
              />
              <UFormField label="Team name">
                <UInput v-model="teamEditForm.name" class="w-full" />
              </UFormField>
              <UFormField label="Colour name">
                <UInput v-model="teamEditForm.color_name" class="w-full" />
              </UFormField>
              <div class="grid grid-cols-2 gap-3">
                <UFormField label="Colour">
                  <input
                    v-model="teamEditForm.color_hex"
                    type="color"
                    class="h-9 w-full cursor-pointer rounded border border-gray-200 bg-transparent dark:border-gray-700"
                  />
                </UFormField>
                <UFormField label="Scope">
                  <USelect
                    v-model="teamEditForm.gender_scope"
                    :items="[
                      { label: 'Mixed', value: 'mixed' },
                      { label: 'Male only', value: 'male' },
                      { label: 'Female only', value: 'female' },
                    ]"
                    class="w-full"
                  />
                </UFormField>
              </div>
            </div>
          </template>
          <template #footer>
            <div class="flex w-full justify-end gap-2">
              <UButton
                color="neutral"
                variant="ghost"
                label="Cancel"
                @click="editingTeam = null"
              />
              <UButton
                label="Save team"
                :loading="teamEditSaving"
                @click="saveTeamEdit()"
              />
            </div>
          </template>
        </UModal>

        <!-- FLYER (AFC-1345): admin-controlled template for the public flyer -->
      </section>

      <!-- CHECK-IN -->
      <section v-if="tab === 'checkin'" aria-label="Check-in" class="mt-4">
        <div class="grid gap-4 xl:grid-cols-2">
          <div class="space-y-4">
            <UCard>
              <div class="flex items-end justify-between gap-3">
                <UFormField label="Checking in to" class="flex-1">
                  <USelect
                    v-model="checkinSession"
                    :items="checkinSessionOptions"
                    class="w-full"
                  />
                </UFormField>
                <UButton
                  v-if="
                    checkinSession !== 'arrival' &&
                    permissions.can(COLLECTIONS.attendanceSessions, 'read')
                  "
                  :to="`/attendance/${checkinSession}`"
                  size="sm"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-list-checks"
                  label="Session roster"
                  class="mb-0.5"
                />
                <div class="pb-0.5 text-right">
                  <p class="text-2xl font-bold tabular-nums">
                    {{ event.attended_count }}
                  </p>
                  <p class="text-xs text-gray-500">
                    checked in · you: {{ deviceCheckins.length }}
                  </p>
                </div>
              </div>
            </UCard>

            <UCard v-if="canEdit">
              <UFormField
                label="Kiosk sessions"
                description="Which sessions the kiosk offers for self check-in."
              >
                <USelect
                  v-model="kioskScope"
                  :items="kioskScopeOptions"
                  :loading="kioskScopeSaving"
                  class="w-full"
                  @update:model-value="saveKioskScope"
                />
              </UFormField>
              <p v-if="kioskScopeError" class="mt-2 text-sm text-red-600">
                {{ kioskScopeError }}
              </p>
            </UCard>

            <div
              v-if="canUpdateRegistrations"
              class="grid grid-cols-2 gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
              role="tablist"
              aria-label="Check-in mode"
            >
              <button
                type="button"
                role="tab"
                :aria-selected="checkinMode === 'scan'"
                :class="[
                  'rounded-lg px-3 py-2.5 text-sm',
                  checkinMode === 'scan'
                    ? 'bg-gray-100 font-medium dark:bg-gray-800'
                    : 'text-gray-500',
                ]"
                @click="checkinMode = 'scan'"
              >
                <UIcon name="i-lucide-scan-line" class="mr-1 inline size-4" />Scan QR
              </button>
              <button
                type="button"
                role="tab"
                :aria-selected="checkinMode === 'type'"
                :class="[
                  'rounded-lg px-3 py-2.5 text-sm',
                  checkinMode === 'type'
                    ? 'bg-gray-100 font-medium dark:bg-gray-800'
                    : 'text-gray-500',
                ]"
                @click="checkinMode = 'type'"
              >
                <UIcon name="i-lucide-keyboard" class="mr-1 inline size-4" />Type or
                search
              </button>
            </div>

            <UCard v-if="canUpdateRegistrations">
              <div v-if="checkinMode === 'scan'">
                <div
                  v-if="scannerActive"
                  class="relative mx-auto w-full max-w-sm overflow-hidden rounded-xl bg-black"
                  aria-label="QR scanner camera"
                >
                  <video
                    ref="scannerVideo"
                    class="aspect-square w-full max-w-sm object-cover"
                    muted
                    playsinline
                  />
                  <div
                    class="pointer-events-none absolute inset-0 flex items-center justify-center"
                  >
                    <div class="h-2/3 w-2/3 rounded-2xl border-2 border-white/80" />
                  </div>
                </div>
                <div
                  v-else
                  class="mx-auto flex aspect-square w-full max-w-sm items-center justify-center rounded-xl bg-black px-4 text-white"
                  aria-label="QR scanner"
                >
                  <div class="text-center">
                    <UIcon name="i-lucide-scan-line" class="size-16 opacity-80" />
                    <p class="mt-2 text-xs opacity-70">
                      {{
                        scannerError || 'Point the camera at the ticket QR to check in.'
                      }}
                    </p>
                  </div>
                </div>
                <div class="mt-3 flex gap-2">
                  <UButton
                    v-if="!scannerActive"
                    class="flex-1"
                    label="Start camera"
                    icon="i-lucide-camera"
                    @click="startScanner()"
                  />
                  <UButton
                    v-else
                    class="flex-1"
                    label="Stop camera"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-square"
                    @click="stopScanner()"
                  />
                </div>
                <UInput
                  v-model="checkinTicket"
                  placeholder="Ticket code from the QR"
                  class="mt-3 font-mono"
                  :disabled="checkingIn"
                  @keyup.enter="checkIn()"
                />
              </div>
              <div v-else>
                <p class="mb-3 text-sm text-gray-500">
                  Find one registration by ticket code or by name and mark it attended. A
                  name must match exactly one registration — otherwise you are asked to
                  refine it.
                </p>
                <div class="flex flex-col gap-2 sm:flex-row">
                  <UInput
                    v-model="checkinTicket"
                    placeholder="Ticket code"
                    class="font-mono"
                    :disabled="checkingIn"
                    @keyup.enter="checkIn()"
                  />
                  <UInput
                    v-model="checkinName"
                    placeholder="Registrant name"
                    :disabled="checkingIn"
                    @keyup.enter="checkIn()"
                  />
                </div>
              </div>
              <div class="mt-3 flex flex-wrap items-center gap-3">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-badge"
                  label="Badge designer & print queue"
                  :to="`/events/${id}/print-queue`"
                />
              </div>
              <UCheckbox
                v-model="checkinAccommodation"
                label="Needs accommodation tonight"
                hint="Only tick for overnight guests — day attendees stay unroomed."
                class="mt-3"
              />
              <UCheckbox
                v-model="checkinAccommodationOverride"
                label="Update accommodation for an already checked-in person"
                hint="Desk officers only. Leave off for normal repeat scans — the first answer is kept."
                class="mt-2"
              />
              <UFormField
                v-if="activeStations.length > 0"
                label="Station"
                hint="Optional: the desk this check-in is performed at."
                class="mt-3"
              >
                <USelect
                  v-model="checkinStation"
                  :items="stationOptions"
                  class="w-full"
                  :disabled="checkingIn"
                />
              </UFormField>
              <UButton
                class="mt-3 w-full"
                label="Check in"
                icon="i-lucide-check"
                :loading="checkingIn"
                @click="checkIn()"
              />
              <UAlert
                v-if="checkinMessage"
                class="mt-3"
                :color="checkinIsError ? 'error' : 'success'"
                variant="subtle"
                :description="checkinMessage"
              />
              <div v-if="checkinBadge" class="mt-2 flex flex-wrap gap-2">
                <UButton
                  v-if="checkinBadge.registrationId"
                  size="sm"
                  icon="i-lucide-send"
                  label="Queue badge print"
                  :loading="queueingBadge"
                  @click="queueBadgePrint"
                />
                <UButton
                  v-if="checkinBadge.registrationId"
                  size="sm"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-undo-2"
                  label="Undo check-in"
                  :loading="undoingDeskCheckin"
                  @click="undoDeskCheckIn"
                />
                <UButton
                  size="sm"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-printer"
                  label="Open print page"
                  :to="checkinBadgeUrl"
                  target="_blank"
                  rel="noopener"
                />
              </div>
              <UAlert
                v-if="queueBadgeMessage"
                class="mt-2"
                :color="queueBadgeError ? 'error' : 'success'"
                variant="subtle"
                :description="queueBadgeMessage"
              />
            </UCard>
            <UAlert
              v-else
              color="warning"
              variant="subtle"
              title="Check-in not available"
              description="Your role does not hold the registration update grant."
            />
          </div>

          <UCard v-if="checkinRequiresCheckout">
            <template #header>
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 class="text-sm font-semibold">Return check &amp; time log</h2>
                  <p class="text-xs text-gray-500">
                    {{ selectedCheckinSession?.session_name }} — mark attendees back from
                    this outdoor / off-site session. Check-in and return times are logged
                    so rapid gate-bypass patterns are visible.
                  </p>
                </div>
                <UBadge color="warning" variant="subtle">Check-out</UBadge>
              </div>
            </template>
            <UAlert
              v-if="returnCheckError && !returnCheck"
              color="error"
              variant="subtle"
              :description="returnCheckMessage || 'Could not load the return check.'"
            />
            <div
              v-if="returnCheckLoading"
              role="status"
              aria-live="polite"
              class="py-4 text-center text-sm text-gray-500"
            >
              Loading return check…
            </div>
            <div v-else-if="returnCheck">
              <div class="grid grid-cols-3 gap-2 text-center">
                <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-900">
                  <p class="text-lg font-bold tabular-nums">
                    {{ returnCheck.checked_in }}
                  </p>
                  <p class="text-xs text-gray-500">Checked in</p>
                </div>
                <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-900">
                  <p class="text-lg font-bold tabular-nums">
                    {{ returnCheck.checked_out }}
                  </p>
                  <p class="text-xs text-gray-500">Returned</p>
                </div>
                <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-900">
                  <p class="text-lg font-bold tabular-nums">
                    {{ returnCheck.not_returned.length }}
                  </p>
                  <p class="text-xs text-gray-500">Not returned</p>
                </div>
              </div>
              <p
                v-if="(returnCheck.suspicious_count ?? 0) > 0"
                class="mt-2 flex items-center gap-2 text-xs text-amber-700 dark:text-amber-300"
              >
                <UBadge color="warning" variant="subtle">Review</UBadge>
                Rapid check-out / check-in pattern detected (
                {{ returnCheck.suspicious_count }}) — see the time log below.
              </p>
              <div class="mt-3 flex flex-col gap-2 sm:flex-row">
                <UInput
                  v-model="returnCheckTicket"
                  placeholder="Ticket code"
                  class="font-mono"
                  :disabled="returnCheckSaving"
                  @keyup.enter="submitReturnCheck()"
                />
                <UButton
                  label="Mark returned"
                  icon="i-lucide-log-in"
                  :loading="returnCheckSaving"
                  @click="submitReturnCheck()"
                />
              </div>
              <p
                v-if="returnCheckMessage"
                class="mt-2 text-sm"
                :class="returnCheckError ? 'text-red-600' : 'text-green-700'"
              >
                {{ returnCheckMessage }}
              </p>
              <ul
                v-if="returnCheck.not_returned.length > 0"
                class="mt-3 max-h-56 divide-y divide-gray-100 overflow-y-auto text-sm dark:divide-gray-800"
              >
                <li
                  v-for="person in returnCheck.not_returned"
                  :key="person.id"
                  class="flex items-center justify-between gap-2 py-2"
                >
                  <span class="min-w-0">
                    <span class="block truncate font-medium">{{ person.name }}</span>
                    <span class="block truncate text-xs text-gray-500">
                      {{ person.ticket_code || 'No ticket code' }} · Checked in
                      {{
                        formatCheckTime(
                          person.session_checked_in_at || person.checked_in_at,
                        )
                      }}
                    </span>
                  </span>
                  <span class="flex shrink-0 items-center gap-2">
                    <UBadge color="warning" variant="subtle">Out</UBadge>
                    <UButton
                      size="xs"
                      label="Mark returned"
                      icon="i-lucide-log-in"
                      :loading="returnCheckSaving"
                      @click="submitReturnCheck(person)"
                    />
                  </span>
                </li>
              </ul>
              <p v-else class="mt-3 text-sm text-green-700">
                Everyone is back from this session.
              </p>
              <div v-if="(returnCheck.returned?.length ?? 0) > 0" class="mt-4">
                <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Returned
                </h3>
                <ul
                  class="mt-1 max-h-40 divide-y divide-gray-100 overflow-y-auto text-sm dark:divide-gray-800"
                >
                  <li
                    v-for="entry in returnCheck.returned"
                    :key="entry.id"
                    class="flex items-start justify-between gap-2 py-2"
                  >
                    <span class="min-w-0">
                      <span class="block truncate font-medium">{{ entry.name }}</span>
                      <span class="block text-xs text-gray-500">
                        {{ entry.ticket_code || 'No ticket code' }} · Returned
                        {{ formatCheckTime(entry.checked_out_at) }}
                        <template v-if="entry.session_checked_in_at">
                          · Session check-in
                          {{ formatCheckTime(entry.session_checked_in_at) }}
                        </template>
                      </span>
                    </span>
                    <UBadge v-if="entry.rapid_movement" color="warning" variant="subtle">
                      Rapid check-in/out
                    </UBadge>
                  </li>
                </ul>
              </div>
              <div v-if="(returnCheck.activity?.length ?? 0) > 0" class="mt-4">
                <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Session time log
                </h3>
                <ul
                  class="mt-1 max-h-48 divide-y divide-gray-100 overflow-y-auto text-sm dark:divide-gray-800"
                >
                  <li
                    v-for="entry in returnCheck.activity"
                    :key="entry.id"
                    class="flex items-start justify-between gap-2 py-2"
                  >
                    <span class="min-w-0">
                      <span class="block truncate font-medium">{{ entry.name }}</span>
                      <span class="block text-xs text-gray-500">
                        {{ returnActionLabel(entry.action) }} ·
                        {{ formatCheckTime(entry.occurred_at) }} · {{ entry.source }}
                      </span>
                    </span>
                    <UBadge v-if="entry.suspicious" color="warning" variant="subtle">
                      Rapid check-in/out
                    </UBadge>
                  </li>
                </ul>
              </div>
            </div>
          </UCard>

          <UCard>
            <template #header
              ><h2 class="text-sm font-semibold">Checked in on this device</h2>
              <p class="text-xs text-gray-500">
                People you check in appear here.
              </p></template
            >
            <EmptyState
              v-if="deviceCheckins.length === 0"
              title="Nobody checked in yet"
              description="Successful check-ins on this device are listed here for the session."
            />
            <ul v-else class="divide-y divide-gray-100 text-sm dark:divide-gray-800">
              <li
                v-for="(entry, index) in deviceCheckins"
                :key="`${entry.name}-${index}`"
                class="flex justify-between py-2"
              >
                <span class="font-medium">{{ entry.name }}</span>
                <span class="text-xs text-gray-500">{{ entry.at }}</span>
              </li>
            </ul>
          </UCard>
        </div>

        <!-- Devices registry merged into Check-in (owner request): the
           standalone Kiosk tab is gone; enrolment lives where check-in happens. -->
        <section v-if="canDevices" aria-label="Kiosk devices" class="mt-4">
          <UCard>
            <template #header>
              <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 class="text-base font-semibold">Kiosk devices</h2>
                  <p class="mt-1 text-sm text-gray-500">
                    Every self-service check-in names the device that performed it. A
                    retired device stops immediately; the check-ins it already recorded
                    keep their history.
                  </p>
                </div>
                <div class="flex items-center gap-2">
                  <span class="text-xs text-gray-500">
                    {{ activeDeviceCount }} active · {{ pendingDeviceCount }} awaiting ·
                    {{ retiredDeviceCount }} retired
                  </span>
                  <UCheckbox
                    v-if="canManageDevices"
                    v-model="showArchivedDevices"
                    label="Show archived"
                  />
                  <UButton
                    v-if="canDevices"
                    :to="`/events/${id}/kiosk`"
                    target="_blank"
                    rel="noopener"
                    icon="i-lucide-tablet-smartphone"
                    label="Open kiosk"
                    color="neutral"
                    variant="outline"
                  />
                  <UButton
                    v-if="canManageDevices"
                    icon="i-lucide-plus"
                    label="Enroll device"
                    @click="openDeviceForm()"
                  />
                </div>
              </div>
            </template>

            <UAlert
              v-if="!canManageDevices"
              color="info"
              variant="subtle"
              class="mb-3"
              description="Read only: a branch admin enrolls and retires devices."
            />
            <UAlert
              v-if="deviceError"
              color="error"
              variant="subtle"
              class="mb-3"
              :description="deviceError"
            />
            <UAlert
              v-if="deviceNotice"
              color="success"
              variant="subtle"
              class="mb-3"
              :description="deviceNotice"
            />
            <UAlert
              v-if="unnamedActiveDevices.length > 0"
              color="info"
              variant="subtle"
              class="mb-3"
              :description="`${unnamedActiveDevices.length} paired ${unnamedActiveDevices.length === 1 ? 'device still needs' : 'devices still need'} a name — use Rename on the row.`"
            />

            <p
              v-if="devicesLoading"
              role="status"
              aria-live="polite"
              class="py-6 text-center text-sm text-gray-500"
            >
              Loading devices…
            </p>
            <p
              v-else-if="devices.length === 0"
              class="rounded-lg border border-dashed border-gray-200 py-8 text-center text-sm text-gray-500 dark:border-gray-700"
            >
              No devices enrolled yet. Enroll the kiosk or scanner that will perform self
              check-in.
            </p>
            <div v-else class="overflow-x-auto">
              <table v-table-standard class="min-w-full text-sm">
                <thead>
                  <tr
                    class="text-left text-xs font-semibold uppercase tracking-wide text-gray-500"
                  >
                    <th class="px-3 py-2">Label</th>
                    <th class="px-3 py-2">Kind</th>
                    <th class="px-3 py-2">Usable at</th>
                    <th class="px-3 py-2">Status</th>
                    <th class="px-3 py-2">Last seen</th>
                    <th class="px-3 py-2">Credential</th>
                    <th class="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="row in visibleDevices"
                    :key="row.id"
                    class="border-t border-gray-100 align-top dark:border-gray-800"
                  >
                    <td class="px-3 py-2 font-medium">
                      <template v-if="renamingDeviceId === row.id">
                        <div class="flex items-center gap-1">
                          <UInput
                            v-model="renameLabel"
                            maxlength="120"
                            class="w-full"
                            @keyup.enter="saveRename(row)"
                            @keyup.esc="cancelRename()"
                          />
                          <UButton
                            size="xs"
                            color="primary"
                            label="Save"
                            :loading="renameSaving"
                            @click="saveRename(row)"
                          />
                          <UButton
                            size="xs"
                            color="neutral"
                            variant="ghost"
                            label="Cancel"
                            @click="cancelRename()"
                          />
                        </div>
                        <p v-if="renameError" class="mt-1 text-xs text-red-600">
                          {{ renameError }}
                        </p>
                      </template>
                      <span v-else>{{ row.label }}</span>
                    </td>
                    <td class="px-3 py-2">{{ deviceKindLabel(row.kind) }}</td>
                    <td class="px-3 py-2">{{ deviceScopeLabel(row) }}</td>
                    <td class="px-3 py-2">
                      <span
                        :class="[
                          'rounded-full px-2 py-0.5 text-xs font-medium',
                          row.status === 'active'
                            ? 'bg-green-50 text-green-700 dark:bg-green-950 dark:text-green-300'
                            : row.status === 'pending'
                              ? 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                              : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300',
                        ]"
                      >
                        {{ deviceStatusLabel(row) }}
                      </span>
                    </td>
                    <td class="px-3 py-2">{{ formatDeviceWhen(row.last_seen_at) }}</td>
                    <td class="px-3 py-2 text-xs text-gray-500">
                      <span v-if="row.kind === 'station'"
                        >Staff sign-in · no device credential</span
                      >
                      <span v-else-if="row.status === 'pending'">
                        Awaiting pairing · code expires
                        {{ formatDeviceWhen(row.pairing_expires_at) }}
                      </span>
                      <span v-else-if="row.status === 'retired'">
                        Revoked {{ formatDeviceWhen(row.retired_at) }}
                      </span>
                      <span v-else-if="row.status === 'archived'">
                        Shelved · history kept
                      </span>
                      <span v-else>
                        Paired
                        {{ formatDeviceWhen(row.paired_at ?? row.credential_issued_at) }}
                      </span>
                      <span
                        v-if="row.kind !== 'station' && row.status !== 'archived'"
                        class="mt-1 block"
                        >{{ row.open_access ? 'Open kiosk' : 'Staff only' }}</span
                      >
                    </td>
                    <td class="px-3 py-2 text-right">
                      <template v-if="canManageDevices">
                        <UButton
                          v-if="
                            renamingDeviceId !== row.id &&
                            row.status !== 'retired' &&
                            row.status !== 'archived'
                          "
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          icon="i-lucide-pencil"
                          label="Rename"
                          @click="startRename(row)"
                        />
                        <UButton
                          v-if="row.status === 'pending'"
                          size="xs"
                          color="primary"
                          variant="ghost"
                          icon="i-lucide-qr-code"
                          label="Pairing QR"
                          :loading="devicePairingFor === row.id"
                          @click="showPairingFor(row)"
                        />
                        <UButton
                          v-else-if="row.status === 'retired'"
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          label="Re-enroll"
                          :loading="deviceReenrolling === row.id"
                          @click="reenrollDevice(row)"
                        />
                        <UButton
                          v-if="row.status === 'pending' || row.status === 'active'"
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          :icon="row.open_access ? 'i-lucide-lock' : 'i-lucide-lock-open'"
                          :label="row.open_access ? 'Staff only' : 'Open up'"
                          :loading="deviceAccessSaving === row.id"
                          @click="toggleDeviceAccess(row)"
                        />
                        <UButton
                          v-if="row.status === 'retired'"
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          label="Archive"
                          :loading="deviceArchiving === row.id"
                          @click="archiveDevice(row)"
                        />
                        <UButton
                          v-if="row.status === 'pending' || row.status === 'active'"
                          size="xs"
                          color="error"
                          variant="ghost"
                          label="Retire"
                          @click="deviceToRetire = row"
                        />
                      </template>
                      <span v-else class="text-xs text-gray-400">Read only</span>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p class="mt-3 text-xs text-gray-500">
              A kiosk or scanner is paired by scanning a one-time QR; a station is active
              immediately. The credential is stored only as a hash and is never shown
              again. Retire a lost device and re-enroll it to issue a new pairing code.
              Retired rows can be archived out of the list; archiving never deletes — the
              check-in history keeps the device.
            </p>
          </UCard>

          <UModal
            :dismissible="false"
            v-model:open="showDeviceForm"
            title="Enroll a device"
            description="One tap creates the device and shows its one-time code. Scan it from the kiosk, then name the device."
          >
            <template #body>
              <form class="space-y-4" novalidate @submit.prevent="enrollDevice()">
                <UAlert
                  v-if="deviceFieldError"
                  color="error"
                  variant="subtle"
                  :description="deviceFieldError"
                />
                <UFormField
                  label="Name (optional)"
                  hint="Leave blank and name it after pairing — the report shows whatever you set."
                >
                  <UInput
                    v-model="deviceForm.label"
                    maxlength="120"
                    placeholder="Kiosk — north door"
                    class="w-full"
                  />
                </UFormField>
                <button
                  type="button"
                  class="text-xs font-medium text-primary-600 hover:underline dark:text-primary-400"
                  :aria-expanded="showDeviceAdvanced"
                  @click="showDeviceAdvanced = !showDeviceAdvanced"
                >
                  {{
                    showDeviceAdvanced
                      ? 'Hide advanced options'
                      : 'Advanced: device type and reach'
                  }}
                </button>
                <div v-if="showDeviceAdvanced" class="space-y-4">
                  <UFormField label="Kind">
                    <USelect
                      v-model="deviceForm.kind"
                      :items="deviceKindOptions"
                      class="w-full"
                    />
                  </UFormField>
                  <p class="-mt-2 text-xs text-gray-500">
                    {{
                      deviceForm.kind === 'station'
                        ? 'Station: a staffed desk. Staff sign in and check people in; no device credential is issued.'
                        : deviceForm.kind === 'scanner'
                          ? 'Scanner: a self-service QR station. Same check-in flow as a kiosk, optimised for scanning a ticket QR.'
                          : 'Kiosk: a self-service tablet. Attendees check themselves in and print a badge.'
                    }}
                  </p>
                  <UFormField label="Usable at">
                    <USelect
                      v-model="deviceForm.scope"
                      :items="deviceScopeOptions"
                      class="w-full"
                    />
                  </UFormField>
                  <UCheckbox
                    v-model="deviceForm.openAccess"
                    label="Allow check-in without staff login"
                    description="Off makes this a staff-only tablet: the kiosk asks for an usher."
                  />
                </div>
                <p class="text-xs text-gray-500">
                  The device is created awaiting pairing. Show its one-time QR and scan it
                  from the device; the code expires in 15 minutes. A station is active
                  immediately.
                </p>
                <div class="flex justify-end gap-2">
                  <UButton
                    color="neutral"
                    variant="ghost"
                    label="Cancel"
                    @click="showDeviceForm = false"
                  />
                  <UButton
                    type="submit"
                    label="Enroll & show code"
                    :loading="deviceSaving"
                  />
                </div>
              </form>
            </template>
          </UModal>

          <UModal
            :open="showDevicePairing"
            :dismissible="false"
            title="Pair this device"
            @update:open="onPairingSheet($event)"
          >
            <template #body>
              <div class="space-y-3">
                <p class="text-sm">
                  On <strong>{{ devicePairing?.label }}</strong
                  >, open the kiosk and choose <strong>Scan pairing QR</strong>. Scan this
                  code from the device:
                </p>
                <img
                  v-if="devicePairingImage"
                  :src="devicePairingImage"
                  alt="One-time pairing QR code"
                  class="mx-auto h-56 w-56 rounded-lg border border-gray-200 bg-white p-2"
                />
                <p class="text-center text-xs text-gray-500">
                  Or open this link on the device:
                </p>
                <UInput
                  :model-value="devicePairingUrl"
                  readonly
                  class="w-full font-mono text-xs"
                />
                <p class="text-center text-xs text-gray-500">
                  No camera? Type this code on the kiosk instead:
                </p>
                <div class="flex items-center gap-2">
                  <UInput
                    :model-value="devicePairing?.code ?? ''"
                    readonly
                    class="w-full font-mono text-sm"
                  />
                  <UButton
                    size="sm"
                    variant="outline"
                    icon="i-lucide-copy"
                    :label="devicePairingCodeCopied ? 'Copied' : 'Copy code'"
                    @click="copyDevicePairingCode()"
                  />
                </div>
                <UAlert
                  color="warning"
                  variant="subtle"
                  :description="`This code is one-time and expires ${formatDeviceWhen(devicePairing?.expiresAt ?? null)}. If it expires, choose Pairing QR again.`"
                />
              </div>
            </template>
            <template #footer>
              <div class="flex w-full justify-end gap-2">
                <UButton
                  color="neutral"
                  variant="ghost"
                  label="Close"
                  @click="showDevicePairing = false"
                />
                <UButton
                  icon="i-lucide-copy"
                  :label="devicePairingCopied ? 'Copied' : 'Copy link'"
                  @click="copyDevicePairing()"
                />
              </div>
            </template>
          </UModal>

          <UModal
            :dismissible="false"
            :open="deviceToRetire !== null"
            title="Retire this device?"
            @update:open="deviceToRetire = $event ? deviceToRetire : null"
          >
            <template #body>
              <p class="text-sm">
                Retire <strong>{{ deviceToRetire?.label }}</strong
                >? From the moment you confirm, it stops checking anyone in. Check-ins it
                already recorded keep their check-in and their device.
              </p>
            </template>
            <template #footer>
              <div class="flex w-full justify-end gap-2">
                <UButton
                  color="neutral"
                  variant="ghost"
                  label="Keep it active"
                  @click="deviceToRetire = null"
                />
                <UButton
                  color="error"
                  label="Yes, retire it"
                  :loading="deviceRetiring"
                  @click="retireDevice()"
                />
              </div>
            </template>
          </UModal>
        </section>
      </section>

      <section v-if="tab === 'reports'" aria-label="Reports" class="mt-4">
        <div class="flex flex-wrap items-center gap-1">
          <div
            class="flex gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
            role="tablist"
            aria-label="Report types"
          >
            <button
              v-for="sub in reportSubtabs"
              :key="sub"
              type="button"
              role="tab"
              :aria-selected="reportSubtab === sub"
              :class="[
                'shrink-0 rounded-lg px-3 py-2.5 text-sm',
                reportSubtab === sub
                  ? 'bg-primary-950 font-medium text-white'
                  : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
              ]"
              @click="reportSubtab = sub"
            >
              {{ sub }}
            </button>
          </div>
          <span class="ml-auto text-xs text-gray-500">
            <UIcon name="i-lucide-map-pin" class="mr-1 inline size-3" />{{ scopePill }}
          </span>
        </div>

        <UCard class="mt-3">
          <template v-if="reportSubtab === 'Dashboard'">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 class="text-sm font-semibold">Event dashboard</h3>
                <p class="text-xs text-gray-500">
                  Teams, beds, messages, check-in and who is coming — one glance.
                </p>
              </div>
              <UButton
                size="sm"
                color="neutral"
                variant="ghost"
                icon="i-lucide-refresh-cw"
                label="Refresh"
                @click="refreshDashboard()"
              />
            </div>
            <div
              v-if="dashboardPending"
              role="status"
              aria-live="polite"
              class="py-6 text-center text-sm text-gray-500"
            >
              Loading the dashboard…
            </div>
            <UAlert
              v-else-if="dashboardError"
              class="mt-3"
              color="error"
              variant="subtle"
              title="Could not load the dashboard"
              :description="dashboardError.message"
            />
            <div v-else-if="dash">
              <div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
                <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                  <p class="text-xs text-gray-500">Registered</p>
                  <p class="text-2xl font-bold tabular-nums">
                    {{ dash.registrations.total }}
                  </p>
                </div>
                <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                  <p class="text-xs text-gray-500">Checked in</p>
                  <p class="text-2xl font-bold tabular-nums">
                    {{ dash.registrations.attended }}
                  </p>
                  <p class="mt-1 text-xs text-gray-500">
                    {{ barPct(dash.registrations.attended, dash.registrations.total) }}%
                    of registered
                  </p>
                </div>
                <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                  <p class="text-xs text-gray-500">Teams filled</p>
                  <p class="text-2xl font-bold tabular-nums">
                    {{
                      (dash.teams ?? []).filter(
                        (team: EventDashboardTeam) => team.assigned > 0,
                      ).length
                    }}/{{ (dash.teams ?? []).length }}
                  </p>
                  <p class="mt-1 text-xs text-gray-500">
                    {{ dash.unassigned ?? 0 }} awaiting a team
                  </p>
                </div>
                <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                  <p class="text-xs text-gray-500">Beds allocated</p>
                  <p class="text-2xl font-bold tabular-nums">
                    {{ dash.accommodation?.allocated ?? '—' }}
                  </p>
                  <p class="mt-1 text-xs text-gray-500">
                    <template v-if="dash.accommodation?.capacity">
                      of {{ dash.accommodation.capacity }} beds
                    </template>
                    <template v-else>no rooms set up</template>
                  </p>
                </div>
                <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                  <p class="text-xs text-gray-500">Messages sent</p>
                  <p class="text-2xl font-bold tabular-nums">
                    {{ dash.comms?.total ?? '—' }}
                  </p>
                  <p class="mt-1 text-xs text-gray-500">
                    <template v-if="dash.invites">
                      {{ dash.invites.total }} invites ·
                    </template>
                    <template v-if="dash.flyers !== null && dash.flyers !== undefined">
                      {{ dash.flyers }} flyers
                    </template>
                    <template v-else>—</template>
                  </p>
                </div>
              </div>

              <div class="mt-4 grid gap-4 xl:grid-cols-2">
                <UCard>
                  <template #header>
                    <h4 class="text-sm font-semibold">Registration vs check-in</h4>
                  </template>
                  <div
                    class="h-2.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
                  >
                    <div
                      class="h-2.5 rounded-full bg-primary-500"
                      :style="{
                        width: `${barPct(dash.registrations.attended, dash.registrations.total)}%`,
                      }"
                    />
                  </div>
                  <div class="mt-2 flex flex-wrap gap-2">
                    <UBadge
                      v-for="(count, label) in dash.registrations.byStatus"
                      :key="label"
                      color="neutral"
                      variant="subtle"
                    >
                      {{ label }}: {{ count }}
                    </UBadge>
                  </div>
                </UCard>
                <UCard>
                  <template #header>
                    <h4 class="text-sm font-semibold">Communications</h4>
                  </template>
                  <p
                    v-if="!dash.comms || dash.comms.total === 0"
                    class="text-sm text-gray-500"
                  >
                    No logged sends yet — messages you send from the portal will appear
                    here.
                  </p>
                  <template v-else>
                    <p class="text-xs font-medium uppercase tracking-wide text-gray-500">
                      By platform
                    </p>
                    <div class="mt-1 flex flex-wrap gap-2">
                      <UBadge
                        v-for="(count, channel) in dash.comms.byChannel"
                        :key="channel"
                        color="neutral"
                        variant="subtle"
                      >
                        {{ channel }}: {{ count }}
                      </UBadge>
                    </div>
                    <p
                      class="mt-3 text-xs font-medium uppercase tracking-wide text-gray-500"
                    >
                      By status
                    </p>
                    <div class="mt-1 flex flex-wrap gap-2">
                      <UBadge
                        v-for="(count, status) in dash.comms.byStatus"
                        :key="status"
                        :color="status === 'failed' ? 'error' : 'neutral'"
                        variant="subtle"
                      >
                        {{ status }}: {{ count }}
                      </UBadge>
                    </div>
                    <p class="mt-2 text-xs text-gray-500">
                      Open the
                      <NuxtLink to="/communications/history" class="underline">
                        communication history
                      </NuxtLink>
                      for the per-recipient log.
                    </p>
                  </template>
                </UCard>
              </div>

              <div class="mt-4 grid gap-4 xl:grid-cols-2">
                <UCard>
                  <template #header>
                    <h4 class="text-sm font-semibold">Team allocation</h4>
                  </template>
                  <p
                    v-if="!dash.teams || dash.teams.length === 0"
                    class="text-sm text-gray-500"
                  >
                    No teams created yet.
                  </p>
                  <ul
                    v-else
                    class="divide-y divide-gray-100 text-sm dark:divide-gray-800"
                  >
                    <li
                      v-for="team in dash.teams"
                      :key="team.id"
                      class="flex items-center gap-2 py-2"
                    >
                      <span
                        class="size-3 shrink-0 rounded-full border border-gray-200 dark:border-gray-700"
                        :style="
                          team.color_hex ? { backgroundColor: team.color_hex } : undefined
                        "
                      />
                      <span class="min-w-0 flex-1 truncate font-medium">{{
                        team.name
                      }}</span>
                      <span class="text-xs text-gray-500">{{
                        team.color_name ?? ''
                      }}</span>
                      <span class="w-16 shrink-0 text-right tabular-nums">{{
                        team.assigned
                      }}</span>
                    </li>
                    <li class="flex items-center gap-2 py-2">
                      <span class="min-w-0 flex-1 truncate text-gray-500"
                        >Unassigned</span
                      >
                      <span class="w-16 shrink-0 text-right tabular-nums">
                        {{ dash.unassigned ?? 0 }}
                      </span>
                    </li>
                  </ul>
                </UCard>
                <UCard>
                  <template #header>
                    <h4 class="text-sm font-semibold">Accommodation</h4>
                  </template>
                  <p
                    v-if="
                      !dash.accommodation?.rooms || dash.accommodation.rooms.length === 0
                    "
                    class="text-sm text-gray-500"
                  >
                    No rooms set up for this event.
                  </p>
                  <div v-else class="overflow-x-auto">
                    <table v-table-standard class="min-w-full text-sm">
                      <thead>
                        <tr
                          class="text-left text-xs uppercase tracking-wide text-gray-500"
                        >
                          <th class="py-1 pr-3 font-medium">Room</th>
                          <th class="py-1 pr-3 text-right font-medium">Capacity</th>
                          <th class="py-1 pr-3 text-right font-medium">Allocated</th>
                          <th class="py-1 text-right font-medium">Free</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                        <tr v-for="room in dash.accommodation.rooms" :key="room.id">
                          <td class="py-1.5 pr-3 font-medium">{{ room.name }}</td>
                          <td class="py-1.5 pr-3 text-right tabular-nums">
                            {{ room.capacity }}
                          </td>
                          <td class="py-1.5 pr-3 text-right tabular-nums">
                            {{ room.allocated }}
                          </td>
                          <td class="py-1.5 text-right tabular-nums">
                            {{ Math.max(0, room.capacity - room.allocated) }}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </UCard>
              </div>

              <div class="mt-4 grid gap-4 xl:grid-cols-2">
                <UCard>
                  <template #header>
                    <h4 class="text-sm font-semibold">Who is coming</h4>
                  </template>
                  <p class="text-xs font-medium uppercase tracking-wide text-gray-500">
                    Age group
                  </p>
                  <ul class="mt-1 space-y-1.5">
                    <li v-for="group in AGE_GROUP_ORDER" :key="group">
                      <div class="flex items-center gap-2 text-sm">
                        <span class="w-28 shrink-0">{{
                          AGE_GROUP_LABELS[group] ?? group
                        }}</span>
                        <div
                          class="h-2 flex-1 overflow-hidden rounded bg-gray-100 dark:bg-gray-800"
                        >
                          <div
                            class="h-2 rounded bg-primary-500"
                            :style="{
                              width: `${barPct(dash.ageGroups[group] ?? 0, dash.registrations.total)}%`,
                            }"
                          />
                        </div>
                        <span class="w-12 shrink-0 text-right tabular-nums">
                          {{ dash.ageGroups[group] ?? 0 }}
                        </span>
                      </div>
                    </li>
                  </ul>
                  <p
                    class="mt-3 text-xs font-medium uppercase tracking-wide text-gray-500"
                  >
                    Sex
                  </p>
                  <ul class="mt-1 space-y-1.5">
                    <li
                      v-for="entry in [
                        { label: 'Female', value: dash.genders.female },
                        { label: 'Male', value: dash.genders.male },
                        { label: 'Unspecified', value: dash.genders.unspecified },
                        { label: 'No linked record', value: dash.genders.unknown },
                      ]"
                      :key="entry.label"
                    >
                      <div class="flex items-center gap-2 text-sm">
                        <span class="w-28 shrink-0">{{ entry.label }}</span>
                        <div
                          class="h-2 flex-1 overflow-hidden rounded bg-gray-100 dark:bg-gray-800"
                        >
                          <div
                            class="h-2 rounded bg-primary-500"
                            :style="{
                              width: `${barPct(entry.value, dash.registrations.total)}%`,
                            }"
                          />
                        </div>
                        <span class="w-12 shrink-0 text-right tabular-nums">{{
                          entry.value
                        }}</span>
                      </div>
                    </li>
                  </ul>
                  <p class="mt-2 text-xs text-gray-500">
                    Sex is known only where the registration links a membership record.
                  </p>
                </UCard>
                <UCard v-if="dash.byBranch?.length" id="reg-by-zone">
                  <template #header>
                    <div class="flex items-start justify-between gap-2">
                      <div>
                        <h4 class="text-sm font-semibold">Registrations by zone</h4>
                        <p class="text-xs text-gray-500">
                          Zones with their branches listed as a subtree, subtotal for each
                          zone and the general total. Shows one total per age type by
                          default — switch to M/F for the male/female breakdown.
                        </p>
                      </div>
                      <div class="flex items-center gap-2">
                        <UButton
                          size="xs"
                          color="neutral"
                          :variant="branchRegShowMF ? 'soft' : 'outline'"
                          :icon="branchRegShowMF ? 'i-lucide-list' : 'i-lucide-users'"
                          :label="branchRegShowMF ? 'Show totals' : 'Show M/F'"
                          :aria-pressed="branchRegShowMF"
                          @click="branchRegShowMF = !branchRegShowMF"
                        />
                        <CopyImageButton
                          target-id="reg-by-zone"
                          file-name="registrations-by-zone.png"
                        />
                      </div>
                    </div>
                  </template>
                  <div class="overflow-x-auto">
                    <table v-table-standard class="min-w-full text-left text-sm">
                      <thead>
                        <tr
                          class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
                        >
                          <th class="px-2 py-1 font-medium">Zone / branch</th>
                          <th
                            v-for="segment in branchRegColumns"
                            :key="segment.key"
                            class="px-2 py-1 font-medium"
                          >
                            {{ segment.label }}
                          </th>
                          <th class="px-2 py-1 font-medium">Total</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                        <template
                          v-for="group in zoneRegistrationGroups"
                          :key="group.key"
                        >
                          <tr class="bg-gray-100/80 font-semibold dark:bg-gray-900/70">
                            <td class="px-2 py-2">
                              <button
                                type="button"
                                class="inline-flex items-center gap-1 text-left"
                                :aria-expanded="!isZoneCollapsed(group.key)"
                                :aria-label="`${isZoneCollapsed(group.key) ? 'Expand' : 'Collapse'} ${group.zoneName}`"
                                @click="toggleZone(group.key)"
                              >
                                <UIcon
                                  :name="
                                    isZoneCollapsed(group.key)
                                      ? 'i-lucide-chevron-right'
                                      : 'i-lucide-chevron-down'
                                  "
                                  class="size-4 text-gray-500"
                                />
                                <span>{{ group.zoneName }}</span>
                                <span
                                  class="ml-1 text-[11px] font-normal normal-case text-gray-500"
                                >
                                  zone subtotal · {{ group.branches.length }} branch{{
                                    group.branches.length === 1 ? '' : 'es'
                                  }}
                                </span>
                              </button>
                            </td>
                            <td
                              v-for="segment in branchRegColumns"
                              :key="`${group.key}-${segment.key}`"
                              class="px-2 py-2 tabular-nums"
                            >
                              <template v-if="branchRegShowMF">
                                {{ group.segments[segment.key].male }}/{{
                                  group.segments[segment.key].female
                                }}
                                <span
                                  v-if="group.segments[segment.key].unspecified > 0"
                                  class="text-xs font-normal text-gray-400"
                                  >(+{{
                                    group.segments[segment.key].unspecified
                                  }}
                                  ?)</span
                                >
                              </template>
                              <template v-else>
                                {{ group.segments[segment.key].total }}
                              </template>
                            </td>
                            <td class="px-2 py-2 tabular-nums">{{ group.total }}</td>
                          </tr>
                          <template v-if="!isZoneCollapsed(group.key)">
                            <tr
                              v-for="row in group.branches"
                              :key="`${group.key}-${row.branchId ?? row.branchName}`"
                              class="border-l-2 border-gray-200 dark:border-gray-700"
                            >
                              <td class="py-1.5 pl-8 pr-2">
                                <span class="mr-1 text-gray-400">└</span>
                                <span class="font-medium">{{ row.branchName }}</span>
                              </td>
                              <td
                                v-for="segment in branchRegColumns"
                                :key="`${group.key}-${row.branchId ?? row.branchName}-${segment.key}`"
                                class="px-2 py-1.5 tabular-nums"
                              >
                                <template v-if="branchRegShowMF">
                                  {{ row[segment.key].male }}/{{
                                    row[segment.key].female
                                  }}
                                  <span
                                    v-if="row[segment.key].unspecified > 0"
                                    class="text-xs text-gray-400"
                                    >(+{{ row[segment.key].unspecified }} ?)</span
                                  >
                                </template>
                                <template v-else>
                                  {{ row[segment.key].total }}
                                </template>
                              </td>
                              <td class="px-2 py-1.5 font-semibold tabular-nums">
                                {{ row.total }}
                              </td>
                            </tr>
                          </template>
                        </template>
                        <tr
                          class="border-t-2 border-gray-300 bg-gray-100 font-bold dark:border-gray-700 dark:bg-gray-900"
                        >
                          <td class="px-2 py-2">General total</td>
                          <td
                            v-for="segment in branchRegColumns"
                            :key="`grand-${segment.key}`"
                            class="px-2 py-2 tabular-nums"
                          >
                            <template v-if="branchRegShowMF">
                              {{ registrationGeneralTotal.segments[segment.key].male }}/{{
                                registrationGeneralTotal.segments[segment.key].female
                              }}
                              <span
                                v-if="
                                  registrationGeneralTotal.segments[segment.key]
                                    .unspecified > 0
                                "
                                class="text-xs font-normal text-gray-400"
                                >(+{{
                                  registrationGeneralTotal.segments[segment.key]
                                    .unspecified
                                }}
                                ?)</span
                              >
                            </template>
                            <template v-else>
                              {{ registrationGeneralTotal.segments[segment.key].total }}
                            </template>
                          </td>
                          <td class="px-2 py-2 tabular-nums">
                            {{ registrationGeneralTotal.total }}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </UCard>
                <UCard v-if="dash.byBranch?.length" id="reg-vs-attended-by-zone">
                  <template #header>
                    <div class="flex items-start justify-between gap-2">
                      <div>
                        <h4 class="text-sm font-semibold">
                          Registered vs attended by branch
                        </h4>
                        <p class="text-xs text-gray-500">
                          Attendance is registrations marked attended (checked in),
                          grouped by zone and branch across children, teens, youth, adult
                          and N/A segments. Each age cell shows attended / registered.
                        </p>
                      </div>
                      <CopyImageButton
                        target-id="reg-vs-attended-by-zone"
                        file-name="registered-vs-attended-by-zone.png"
                      />
                    </div>
                  </template>
                  <div class="overflow-x-auto">
                    <table v-table-standard class="min-w-full text-left text-sm">
                      <thead>
                        <tr
                          class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
                        >
                          <th class="px-2 py-1 font-medium">Zone / branch</th>
                          <th class="px-2 py-1 font-medium">Registered</th>
                          <th class="px-2 py-1 font-medium">Attended</th>
                          <th class="px-2 py-1 font-medium">Rate</th>
                          <th
                            v-for="segment in branchRegColumns"
                            :key="`att-${segment.key}`"
                            class="px-2 py-1 font-medium"
                          >
                            {{ segment.label }}
                          </th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                        <template
                          v-for="group in zoneRegistrationGroups"
                          :key="`att-${group.key}`"
                        >
                          <tr class="bg-gray-100/80 font-semibold dark:bg-gray-900/70">
                            <td class="px-2 py-2">{{ group.zoneName }}</td>
                            <td class="px-2 py-2 tabular-nums">{{ group.total }}</td>
                            <td class="px-2 py-2 tabular-nums">
                              {{ group.attendedTotal }}
                            </td>
                            <td class="px-2 py-2 tabular-nums">
                              {{
                                group.total
                                  ? Math.round((group.attendedTotal / group.total) * 100)
                                  : 0
                              }}%
                            </td>
                            <td
                              v-for="segment in branchRegColumns"
                              :key="`att-${group.key}-${segment.key}`"
                              class="px-2 py-2 tabular-nums"
                            >
                              {{ group.attendedSegments[segment.key].total }} /
                              {{ group.segments[segment.key].total }}
                            </td>
                          </tr>
                          <tr
                            v-for="row in group.branches"
                            :key="`att-row-${group.key}-${row.branchId ?? row.branchName}`"
                            class="border-l-2 border-gray-200 dark:border-gray-700"
                          >
                            <td class="py-1.5 pl-8 pr-2">
                              <span class="mr-1 text-gray-400">└</span>
                              <span class="font-medium">{{ row.branchName }}</span>
                            </td>
                            <td class="px-2 py-1.5 tabular-nums">{{ row.total }}</td>
                            <td class="px-2 py-1.5 tabular-nums">
                              {{ row.attended?.total ?? 0 }}
                            </td>
                            <td class="px-2 py-1.5 tabular-nums">
                              {{
                                row.total
                                  ? Math.round(
                                      ((row.attended?.total ?? 0) / row.total) * 100,
                                    )
                                  : 0
                              }}%
                            </td>
                            <td
                              v-for="segment in branchRegColumns"
                              :key="`att-row-${group.key}-${row.branchId ?? row.branchName}-${segment.key}`"
                              class="px-2 py-1.5 tabular-nums"
                            >
                              {{ row.attended?.[segment.key]?.total ?? 0 }} /
                              {{ row[segment.key].total }}
                            </td>
                          </tr>
                        </template>
                        <tr
                          class="border-t-2 border-gray-300 bg-gray-100 font-bold dark:border-gray-700 dark:bg-gray-900"
                        >
                          <td class="px-2 py-2">General total</td>
                          <td class="px-2 py-2 tabular-nums">
                            {{ registrationGeneralTotal.total }}
                          </td>
                          <td class="px-2 py-2 tabular-nums">
                            {{ registrationGeneralTotal.attendedTotal }}
                          </td>
                          <td class="px-2 py-2 tabular-nums">
                            {{
                              registrationGeneralTotal.total
                                ? Math.round(
                                    (registrationGeneralTotal.attendedTotal /
                                      registrationGeneralTotal.total) *
                                      100,
                                  )
                                : 0
                            }}%
                          </td>
                          <td
                            v-for="segment in branchRegColumns"
                            :key="`att-grand-${segment.key}`"
                            class="px-2 py-2 tabular-nums"
                          >
                            {{
                              registrationGeneralTotal.attendedSegments[segment.key].total
                            }}
                            /
                            {{ registrationGeneralTotal.segments[segment.key].total }}
                          </td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </UCard>
                <UCard>
                  <template #header>
                    <h4 class="text-sm font-semibold">Invitations & flyers</h4>
                  </template>
                  <div v-if="dash.invites" class="flex flex-wrap gap-2">
                    <UBadge color="neutral" variant="subtle">
                      Invites: {{ dash.invites.total }}
                    </UBadge>
                    <UBadge color="neutral" variant="subtle">
                      WhatsApp: {{ dash.invites.whatsapp }}
                    </UBadge>
                    <UBadge color="neutral" variant="subtle">
                      SMS: {{ dash.invites.sms }}
                    </UBadge>
                    <UBadge color="neutral" variant="subtle">
                      Auto: {{ dash.invites.auto }}
                    </UBadge>
                    <UBadge color="neutral" variant="subtle">
                      Flyers generated: {{ dash.flyers ?? 0 }}
                    </UBadge>
                  </div>
                  <p v-else class="text-sm text-gray-500">
                    Invitation stats are unavailable for this role.
                  </p>
                </UCard>
              </div>
            </div>
          </template>
          <template v-else-if="reportSubtab === 'Single report'">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 class="text-sm font-semibold">Single combined report</h3>
                <p class="text-xs text-gray-500">
                  One report collecting unit/department reports, branch feedback,
                  attendance, newcomers, finance and session summaries.
                </p>
              </div>
              <div class="flex flex-wrap gap-2">
                <UButton
                  size="sm"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-refresh-cw"
                  label="Refresh"
                  :loading="combinedLoading"
                  @click="loadCombinedReport()"
                />
                <UButton
                  size="sm"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-copy"
                  label="Copy report"
                  @click="copyCombinedReport()"
                />
                <UButton
                  size="sm"
                  icon="i-lucide-printer"
                  label="Print / PDF"
                  @click="printCombinedReport()"
                />
              </div>
            </div>
            <UAlert
              v-if="combinedError"
              class="mt-3"
              color="error"
              variant="subtle"
              :description="combinedError"
            />
            <div
              v-if="combinedLoading && !combinedLoaded"
              role="status"
              aria-live="polite"
              aria-label="Loading"
              class="flex justify-center py-8"
            >
              <UIcon
                name="i-lucide-loader-circle"
                class="size-6 animate-spin text-gray-400"
              />
            </div>
            <template v-else>
              <div class="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
                <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                  <p class="text-xl font-bold tabular-nums">
                    {{ event?.registered_count ?? 0 }}
                  </p>
                  <p class="text-xs text-gray-500">Registered</p>
                </div>
                <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                  <p class="text-xl font-bold tabular-nums">
                    {{ event?.attended_count ?? 0 }}
                  </p>
                  <p class="text-xs text-gray-500">Checked in</p>
                </div>
                <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                  <p class="text-xl font-bold tabular-nums">
                    {{ combinedTotals.unitAttendance }}
                  </p>
                  <p class="text-xs text-gray-500">
                    Unit report attendance ({{ combinedTotals.unitReports }} reports)
                  </p>
                </div>
                <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                  <p class="text-xl font-bold tabular-nums">
                    {{ combinedTotals.unitNewcomers }}
                  </p>
                  <p class="text-xs text-gray-500">
                    Newcomers in unit reports · {{ combinedTotals.visitorsRegistered }}
                    visitors registered
                  </p>
                </div>
                <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                  <p class="text-xl font-bold tabular-nums">
                    {{ combinedTotals.feedbackCount }}
                    <span
                      v-if="combinedTotals.feedbackAverage"
                      class="text-sm text-gray-500"
                      >({{ combinedTotals.feedbackAverage }}/5)</span
                    >
                  </p>
                  <p class="text-xs text-gray-500">
                    <template v-if="isSingleLocationEvent">
                      Feedback · single-location event
                    </template>
                    <template v-else>
                      Feedback · branches {{ combinedTotals.branchSubmitted }}/{{
                        combinedTotals.branchCoverage
                      }}
                    </template>
                  </p>
                </div>
                <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                  <p class="text-xl font-bold tabular-nums">
                    {{ combinedTotals.sessionAttendance }}
                  </p>
                  <p class="text-xs text-gray-500">
                    Session headcounts · {{ combinedTotals.unitBlessings }} blessings in
                    unit reports
                  </p>
                </div>
              </div>

              <div
                v-if="canExpenses"
                class="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5"
              >
                <div
                  class="rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40"
                >
                  <p
                    class="text-xs uppercase tracking-wide text-emerald-700 dark:text-emerald-300"
                  >
                    Income
                  </p>
                  <p class="mt-1 text-lg font-bold tabular-nums">
                    {{ formatMoney(incomeTotal) }}
                  </p>
                </div>
                <div
                  class="rounded-xl border border-rose-200 bg-rose-50 p-3 dark:border-rose-900 dark:bg-rose-950/40"
                >
                  <p
                    class="text-xs uppercase tracking-wide text-rose-700 dark:text-rose-300"
                  >
                    Gross spent
                  </p>
                  <p class="mt-1 text-lg font-bold tabular-nums">
                    {{ formatMoney(spentTotal) }}
                  </p>
                </div>
                <div
                  class="rounded-xl border border-violet-300 bg-violet-100 p-3 ring-1 ring-violet-300 dark:border-violet-700 dark:bg-violet-950/60 dark:ring-violet-700"
                >
                  <p
                    class="text-xs uppercase tracking-wide text-violet-700 dark:text-violet-200"
                  >
                    Net actual
                  </p>
                  <p class="mt-1 text-lg font-bold tabular-nums">
                    {{ formatMoney(netActualTotal) }}
                  </p>
                </div>
                <div
                  class="rounded-xl border border-sky-200 bg-sky-50 p-3 dark:border-sky-900 dark:bg-sky-950/40"
                >
                  <p
                    class="text-xs uppercase tracking-wide text-sky-700 dark:text-sky-300"
                  >
                    Balance
                  </p>
                  <p class="mt-1 text-lg font-bold tabular-nums">
                    {{ formatMoney(financeBalance) }}
                  </p>
                </div>
                <div
                  class="rounded-xl border border-indigo-200 bg-indigo-50 p-3 dark:border-indigo-900 dark:bg-indigo-950/40"
                >
                  <p
                    class="text-xs uppercase tracking-wide text-indigo-700 dark:text-indigo-300"
                  >
                    Budget planned
                  </p>
                  <p class="mt-1 text-lg font-bold tabular-nums">
                    {{ formatMoney(budgetTotals.planned) }}
                  </p>
                </div>
              </div>

              <div class="mt-4 grid gap-4 xl:grid-cols-2">
                <UCard>
                  <template #header>
                    <h4 class="text-sm font-semibold">
                      Unit / department reports ({{ combinedUnitReports.length }})
                    </h4>
                  </template>
                  <p
                    v-if="combinedUnitReports.length === 0"
                    class="text-sm text-gray-500"
                  >
                    No unit or department reports recorded yet.
                  </p>
                  <ul v-else class="max-h-96 space-y-2 overflow-y-auto pr-1">
                    <li
                      v-for="row in combinedUnitReports"
                      :key="`combined-unit-${row.id}`"
                      class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
                    >
                      <div class="flex flex-wrap items-center gap-2">
                        <span class="font-medium">{{ row.unit_label }}</span>
                        <UBadge color="neutral" variant="subtle" size="xs">
                          {{ row.level }}
                        </UBadge>
                        <span class="text-xs text-gray-500">{{
                          formatDay(row.day)
                        }}</span>
                        <span class="ml-auto text-xs text-gray-500">
                          {{ row.attendance }} attendance · {{ row.blessings }} blessings
                          · {{ row.newcomers }} newcomers
                        </span>
                      </div>
                      <dl
                        v-if="row.answers && Object.keys(row.answers).length > 0"
                        class="mt-2 space-y-1 text-xs text-gray-600 dark:text-gray-300"
                      >
                        <div
                          v-for="field in combinedUnitFields"
                          :key="`${row.id}-${field.key}`"
                        >
                          <template
                            v-if="combinedAnswerText(row.answers[field.key]) !== ''"
                          >
                            <dt class="font-medium">{{ field.label }}</dt>
                            <dd class="whitespace-pre-wrap">
                              {{ combinedAnswerText(row.answers[field.key]) }}
                            </dd>
                          </template>
                        </div>
                      </dl>
                    </li>
                  </ul>
                </UCard>

                <UCard>
                  <template #header>
                    <h4 class="text-sm font-semibold">Branch feedback submissions</h4>
                  </template>
                  <p
                    v-if="branchFeedbackChecks.length === 0"
                    class="text-sm text-gray-500"
                  >
                    No branch list available.
                  </p>
                  <template v-else>
                    <p
                      v-if="branchFeedbackMissing.length > 0"
                      class="text-xs text-amber-700 dark:text-amber-300"
                    >
                      Yet to submit:
                      {{
                        branchFeedbackMissing
                          .map((check: BranchFeedbackCheck) => check.branch.name)
                          .join(', ')
                      }}
                    </p>
                    <p v-else class="text-xs text-green-700 dark:text-green-300">
                      All visible branches have submitted feedback.
                    </p>
                    <ul class="mt-2 max-h-64 space-y-1 overflow-y-auto text-sm">
                      <li
                        v-for="check in branchFeedbackChecks"
                        :key="`combined-fb-${check.branch.id}`"
                        class="flex items-center gap-2 rounded px-2 py-1 odd:bg-gray-50 dark:odd:bg-gray-900/50"
                      >
                        <span class="min-w-0 flex-1 truncate">{{
                          check.branch.name
                        }}</span>
                        <span
                          v-if="check.average !== null"
                          class="text-xs text-amber-600"
                        >
                          {{ check.average }}/5
                        </span>
                        <UBadge
                          :color="check.count > 0 ? 'success' : 'neutral'"
                          variant="subtle"
                          size="xs"
                        >
                          {{
                            check.count > 0
                              ? `${check.count} response${check.count === 1 ? '' : 's'}`
                              : 'Yet to submit'
                          }}
                        </UBadge>
                      </li>
                    </ul>
                  </template>
                </UCard>
              </div>

              <UCard class="mt-4">
                <template #header>
                  <h4 class="text-sm font-semibold">
                    Feedback responses ({{ eventFeedbackRows.length }})
                  </h4>
                </template>
                <p v-if="eventFeedbackRows.length === 0" class="text-sm text-gray-500">
                  No feedback responses yet.
                </p>
                <ul v-else class="max-h-96 space-y-2 overflow-y-auto pr-1">
                  <li
                    v-for="row in eventFeedbackRows"
                    :key="`combined-fb-row-${row.id}`"
                    class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
                  >
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-medium">{{ row.name ?? 'Anonymous' }}</span>
                      <UBadge
                        v-if="row.branch_name"
                        color="neutral"
                        variant="subtle"
                        size="xs"
                      >
                        {{ row.branch_name }}
                      </UBadge>
                      <span v-if="row.rating" class="text-amber-500">
                        {{ '★'.repeat(row.rating) }}
                      </span>
                      <span class="ml-auto text-xs text-gray-500">
                        {{ row.created_at.slice(0, 10) }}
                      </span>
                    </div>
                    <p
                      v-if="row.message"
                      class="mt-1 whitespace-pre-wrap text-gray-700 dark:text-gray-300"
                    >
                      {{ row.message }}
                    </p>
                    <dl
                      v-if="row.answers && Object.keys(row.answers).length > 0"
                      class="mt-1 space-y-0.5 text-xs text-gray-600 dark:text-gray-300"
                    >
                      <div
                        v-for="(value, key) in row.answers"
                        :key="`combined-ans-${row.id}-${String(key)}`"
                        class="flex gap-1"
                      >
                        <dt class="font-medium">{{ String(key) }}:</dt>
                        <dd>{{ combinedAnswerText(value) }}</dd>
                      </div>
                    </dl>
                  </li>
                </ul>
              </UCard>

              <div class="mt-4 rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
                <h4 class="text-sm font-semibold">Combined report text</h4>
                <pre class="mt-2 whitespace-pre-wrap font-sans text-sm">{{
                  combinedReportText
                }}</pre>
              </div>
            </template>
          </template>

          <template v-else-if="reportSubtab === 'Unit reports'">
            <div class="flex flex-wrap items-end gap-3">
              <UFormField label="Day">
                <USelect
                  v-model="unitReportDay"
                  :items="
                    eventDays.map((day: string) => ({
                      label: formatDay(day),
                      value: day,
                    }))
                  "
                  class="w-48"
                />
              </UFormField>
              <div
                class="flex gap-1 rounded-lg border border-gray-200 p-1 dark:border-gray-800"
                role="tablist"
                aria-label="Report level"
              >
                <UButton
                  v-for="level in unitReportLevels"
                  :key="level"
                  size="xs"
                  :color="unitReportLevel === level ? 'primary' : 'neutral'"
                  :variant="unitReportLevel === level ? 'solid' : 'ghost'"
                  class="capitalize"
                  @click="unitReportLevel = level"
                >
                  {{ level === 'department' ? 'departments' : level }}
                </UButton>
              </div>
              <p v-if="unitReportNotice !== ''" class="text-sm text-green-700">
                {{ unitReportNotice }}
              </p>
            </div>
            <UAlert
              v-if="unitReportError !== ''"
              class="mt-3"
              color="error"
              variant="subtle"
              :description="unitReportError"
            />
            <div class="mt-3 grid gap-3 sm:grid-cols-3">
              <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                <p class="text-xl font-bold tabular-nums">
                  {{ unitCoverage.reported }} / {{ unitCoverage.total }}
                </p>
                <p class="text-xs text-gray-500">Reported ({{ unitReportLevel }})</p>
              </div>
              <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                <p class="text-xl font-bold tabular-nums">
                  {{ unitCoverage.attendance }}
                </p>
                <p class="text-xs text-gray-500">Total attendance</p>
              </div>
              <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                <p class="text-xl font-bold tabular-nums">
                  {{ unitCoverage.blessings }} · {{ unitCoverage.newcomers }} new
                </p>
                <p class="text-xs text-gray-500">Blessings · newcomers</p>
              </div>
            </div>
            <UCard
              v-if="
                canReadEventFeedback &&
                !isSingleLocationEvent &&
                branchFeedbackChecks.length > 0
              "
              class="mt-3"
            >
              <template #header>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 class="text-sm font-semibold">Branch feedback in unit reports</h4>
                    <p class="text-xs text-gray-500">
                      Feedback responses saved against each branch/zone for this event.
                    </p>
                  </div>
                  <UBadge
                    :color="branchFeedbackMissing.length === 0 ? 'success' : 'warning'"
                    variant="subtle"
                  >
                    {{ branchFeedbackSubmitted.length }}/{{ branchFeedbackChecks.length }}
                    branches submitted
                  </UBadge>
                </div>
              </template>
              <p
                v-if="branchFeedbackMissing.length > 0"
                class="text-xs text-amber-700 dark:text-amber-300"
              >
                Yet to submit:
                {{
                  branchFeedbackMissing
                    .map((check: BranchFeedbackCheck) => check.branch.name)
                    .join(', ')
                }}
              </p>
              <p v-else class="text-xs text-green-700 dark:text-green-300">
                All visible branches have submitted feedback.
              </p>
              <ul class="mt-2 grid gap-1.5 text-xs sm:grid-cols-2 lg:grid-cols-3">
                <li
                  v-for="check in branchFeedbackChecks"
                  :key="`unit-fb-${check.branch.id}`"
                  class="flex items-center gap-2 rounded border border-gray-100 px-2 py-1.5 dark:border-gray-800"
                >
                  <span class="min-w-0 flex-1 truncate font-medium">
                    {{ check.branch.name }}
                  </span>
                  <span v-if="check.average !== null" class="text-amber-600">
                    {{ check.average }}/5
                  </span>
                  <span
                    :class="
                      check.count > 0
                        ? 'text-green-700 dark:text-green-300'
                        : 'text-gray-500'
                    "
                  >
                    {{
                      check.count > 0
                        ? `${check.count} response${check.count === 1 ? '' : 's'}`
                        : 'Yet to submit'
                    }}
                  </span>
                </li>
              </ul>
            </UCard>

            <div
              class="mt-3 overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-800"
            >
              <table v-table-standard class="min-w-full text-sm">
                <thead>
                  <tr
                    class="border-b border-gray-200 text-left text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                  >
                    <th class="px-3 py-2 font-medium">{{ unitReportLevel }}</th>
                    <th class="px-3 py-2 font-medium">Status</th>
                    <th class="px-3 py-2 font-medium">Attendance</th>
                    <th class="px-3 py-2 font-medium">Blessings</th>
                    <th class="px-3 py-2 font-medium">Newcomers</th>
                    <th v-if="unitReportLevel === 'branch'" class="px-3 py-2 font-medium">
                      Feedback
                    </th>
                    <th class="px-3 py-2" />
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr v-for="unit in unitReportUnits" :key="unit.id ?? unitReportLevel">
                    <td class="px-3 py-2 font-medium">{{ unit.label }}</td>
                    <td class="px-3 py-2">
                      <UBadge
                        :color="
                          unitReportByKey.has(unit.id ?? unitReportLevel)
                            ? 'success'
                            : 'warning'
                        "
                        variant="subtle"
                      >
                        {{
                          unitReportByKey.has(unit.id ?? unitReportLevel)
                            ? 'Reported'
                            : 'Missing'
                        }}
                      </UBadge>
                    </td>
                    <td class="px-3 py-2 tabular-nums">
                      {{
                        unitReportByKey.get(unit.id ?? unitReportLevel)?.attendance ?? '—'
                      }}
                    </td>
                    <td class="px-3 py-2 tabular-nums">
                      {{
                        unitReportByKey.get(unit.id ?? unitReportLevel)?.blessings ?? '—'
                      }}
                    </td>
                    <td class="px-3 py-2 tabular-nums">
                      {{
                        unitReportByKey.get(unit.id ?? unitReportLevel)?.newcomers ?? '—'
                      }}
                    </td>
                    <td
                      v-if="unitReportLevel === 'branch'"
                      class="px-3 py-2 tabular-nums"
                    >
                      {{ branchFeedbackByBranch.get(String(unit.id ?? ''))?.count ?? 0 }}
                    </td>
                    <td class="px-3 py-2 text-right">
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="outline"
                        :label="
                          unitReportByKey.has(unit.id ?? unitReportLevel)
                            ? 'Edit report'
                            : 'Enter report'
                        "
                        @click="openUnitReport(unit)"
                      />
                    </td>
                  </tr>
                  <tr v-if="unitReportUnits.length === 0">
                    <td
                      :colspan="unitReportLevel === 'branch' ? 7 : 6"
                      class="px-3 py-4 text-center text-gray-500"
                    >
                      {{ unitReportPending ? 'Loading…' : 'No units at this level.' }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <UCard v-if="canEdit" class="mt-4">
              <template #header>
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <h3 class="text-sm font-semibold">
                    Unit / department report questions
                  </h3>
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-sparkles"
                    label="Load unit report template"
                    @click="loadUnitReportTemplate"
                  />
                </div>
              </template>
              <p class="text-xs text-gray-500">
                Extra questions on every unit/department report form — attendance,
                blessings and newcomers are always asked. The template covers what the
                unit did, what worked, what should improve, future suggestions and
                collections; every field stays editable.
              </p>
              <div class="mt-3 space-y-3">
                <div
                  v-for="(field, index) in reportFieldDefs"
                  :key="index"
                  class="grid gap-2 sm:grid-cols-[1fr_9rem_1fr_auto]"
                >
                  <UFormField label="Question">
                    <UInput
                      v-model="field.label"
                      placeholder="e.g. How many feeding packs?"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Type">
                    <USelect
                      v-model="field.type"
                      :items="[
                        { label: 'Short text', value: 'text' },
                        { label: 'Long text', value: 'textarea' },
                        { label: 'One choice', value: 'radio' },
                        { label: 'Checkboxes', value: 'checkbox' },
                        { label: 'Stars 1–5', value: 'stars' },
                      ]"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField
                    v-if="field.type === 'radio' || field.type === 'checkbox'"
                    label="Options (comma-separated)"
                  >
                    <UInput
                      :model-value="(field.options ?? []).join(', ')"
                      placeholder="Yes, No, Maybe"
                      class="w-full"
                      @update:model-value="
                        field.options = String($event)
                          .split(',')
                          .map((o) => o.trim())
                      "
                    />
                  </UFormField>
                  <div v-else class="self-end pb-2 text-xs text-gray-400">—</div>
                </div>
                <p v-if="reportFieldsError !== ''" class="text-sm text-red-600">
                  {{ reportFieldsError }}
                </p>
                <p v-else-if="reportFieldsSaved" class="text-sm text-green-700">
                  Report questions saved.
                </p>
                <div class="flex gap-2">
                  <UButton
                    size="sm"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-plus"
                    label="Add a question"
                    @click="addReportField"
                  />
                  <UButton
                    size="sm"
                    icon="i-lucide-save"
                    label="Save questions"
                    :loading="reportFieldsSaving"
                    @click="saveReportFields"
                  />
                </div>
              </div>
            </UCard>

            <UModal
              :dismissible="false"
              v-model:open="showUnitReportForm"
              title="Unit / department report"
            >
              <template #body>
                <p class="mb-3 text-sm text-gray-500">
                  {{ unitReportLevel }}: <strong>{{ unitReportForm.unitLabel }}</strong> ·
                  {{ formatDay(unitReportDay) }}
                </p>
                <div class="grid gap-3 sm:grid-cols-3">
                  <UFormField label="Attendance">
                    <UInput
                      v-model="unitReportForm.attendance"
                      type="number"
                      min="0"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Blessings">
                    <UInput
                      v-model="unitReportForm.blessings"
                      type="number"
                      min="0"
                      class="w-full"
                    />
                  </UFormField>
                  <UFormField label="Newcomers">
                    <UInput
                      v-model="unitReportForm.newcomers"
                      type="number"
                      min="0"
                      class="w-full"
                    />
                  </UFormField>
                </div>
                <div class="mt-3 space-y-3">
                  <div v-for="field in reportFieldDefs" :key="field.key">
                    <UFormField :label="field.label">
                      <UInput
                        v-if="field.type === 'text'"
                        :model-value="String(unitReportForm.answers[field.key] ?? '')"
                        class="w-full"
                        @update:model-value="
                          unitReportForm.answers[field.key] = String($event)
                        "
                      />
                      <UTextarea
                        v-else-if="field.type === 'textarea'"
                        :model-value="String(unitReportForm.answers[field.key] ?? '')"
                        class="w-full"
                        @update:model-value="
                          unitReportForm.answers[field.key] = String($event)
                        "
                      />
                      <div v-else-if="field.type === 'stars'" class="flex gap-1">
                        <button
                          v-for="star in [1, 2, 3, 4, 5]"
                          :key="star"
                          type="button"
                          class="text-2xl"
                          :class="
                            star <= Number(unitReportForm.answers[field.key] ?? 0)
                              ? 'text-amber-500'
                              : 'text-gray-300 dark:text-gray-600'
                          "
                          :aria-label="`Rate ${star} of 5`"
                          @click="unitReportForm.answers[field.key] = star"
                        >
                          ★
                        </button>
                      </div>
                      <div v-else-if="field.type === 'radio'" class="space-y-1">
                        <label
                          v-for="option in field.options ?? []"
                          :key="option"
                          class="flex items-center gap-2 text-sm"
                        >
                          <input
                            type="radio"
                            :name="`ur-${field.key}`"
                            :checked="unitReportForm.answers[field.key] === option"
                            @change="unitReportForm.answers[field.key] = option"
                          />
                          {{ option }}
                        </label>
                      </div>
                      <div v-else-if="field.type === 'checkbox'" class="space-y-1">
                        <label
                          v-for="option in field.options ?? []"
                          :key="option"
                          class="flex items-center gap-2 text-sm"
                        >
                          <input
                            type="checkbox"
                            :checked="
                              Array.isArray(unitReportForm.answers[field.key]) &&
                              (unitReportForm.answers[field.key] as string[]).includes(
                                option,
                              )
                            "
                            @change="toggleUnitMulti(field.key, option)"
                          />
                          {{ option }}
                        </label>
                      </div>
                    </UFormField>
                  </div>
                </div>
                <div class="mt-4 flex justify-end gap-2">
                  <UButton
                    color="neutral"
                    variant="ghost"
                    label="Cancel"
                    @click="showUnitReportForm = false"
                  />
                  <UButton
                    icon="i-lucide-save"
                    label="Save report"
                    :loading="unitReportSaving"
                    @click="submitUnitReport"
                  />
                </div>
              </template>
            </UModal>
          </template>

          <template v-if="reportSubtab === 'Attendance'">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 class="text-sm font-semibold">
                  Event attendance by sex and age band
                </h3>
                <p class="text-xs text-gray-500">
                  Based on ticket check-ins. Session headcounts are recorded below.
                </p>
              </div>
              <div class="flex items-center gap-2">
                <UBadge color="neutral" variant="subtle">
                  {{ attendanceBreakdownTotals.total }} checked in
                </UBadge>
                <CopyImageButton
                  target-id="attendance-breakdown"
                  file-name="attendance-breakdown.png"
                />
              </div>
            </div>
            <div id="attendance-breakdown" class="mt-3 overflow-x-auto">
              <table v-table-standard class="min-w-full text-left text-sm">
                <thead>
                  <tr class="border-b border-gray-200 dark:border-gray-800">
                    <th class="py-2 pr-2 font-medium">Group</th>
                    <th class="py-2 pr-2 text-right font-medium">Male</th>
                    <th class="py-2 pr-2 text-right font-medium">Female</th>
                    <th class="py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="row in attendanceBreakdown"
                    :key="row.label"
                    class="border-b border-gray-100 dark:border-gray-800"
                  >
                    <td class="py-2 pr-2">{{ row.label }}</td>
                    <td class="py-2 pr-2 text-right tabular-nums">{{ row.male }}</td>
                    <td class="py-2 pr-2 text-right tabular-nums">{{ row.female }}</td>
                    <td class="py-2 text-right tabular-nums">{{ row.total }}</td>
                  </tr>
                </tbody>
                <tfoot>
                  <tr class="font-semibold">
                    <td class="py-2 pr-2">Total</td>
                    <td class="py-2 pr-2 text-right tabular-nums">
                      {{ attendanceBreakdownTotals.male }}
                    </td>
                    <td class="py-2 pr-2 text-right tabular-nums">
                      {{ attendanceBreakdownTotals.female }}
                    </td>
                    <td class="py-2 text-right tabular-nums">
                      {{ attendanceBreakdownTotals.total }}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>

            <div class="mt-6 border-t border-gray-200 pt-4 dark:border-gray-800">
              <div
                v-if="unitLoading"
                role="status"
                aria-live="polite"
                class="py-6 text-center text-sm text-gray-500"
              >
                Loading sessions…
              </div>
              <div v-else>
                <table
                  v-table-standard
                  v-if="unitSessions.length > 0"
                  class="w-full text-left text-sm"
                >
                  <thead>
                    <tr class="border-b border-gray-200 dark:border-gray-800">
                      <th class="py-2 pr-2 font-medium">Date</th>
                      <th class="py-2 pr-2 font-medium">Session</th>
                      <th class="py-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="session in unitSessions"
                      :key="session.id"
                      class="border-b border-gray-100 dark:border-gray-800"
                    >
                      <td class="py-2 pr-2">{{ session.session_date }}</td>
                      <td class="py-2 pr-2">{{ session.session_name }}</td>
                      <td class="py-2 text-right tabular-nums">
                        {{ unitDisplayTotal(session) ?? '—' }}
                      </td>
                    </tr>
                  </tbody>
                  <tfoot>
                    <tr>
                      <td class="py-2 pr-2 font-semibold" colspan="2">Total</td>
                      <td class="py-2 text-right font-semibold tabular-nums">
                        {{ unitTotal }}
                      </td>
                    </tr>
                  </tfoot>
                </table>
                <div v-else>
                  <p class="text-sm text-gray-500">
                    No sessions recorded for this programme yet.
                  </p>
                  <UButton
                    v-if="canEdit"
                    class="mt-2"
                    size="sm"
                    color="neutral"
                    variant="outline"
                    label="Open programme settings"
                    icon="i-lucide-settings"
                    @click="showEdit = true"
                  />
                </div>
                <div
                  v-if="canEdit"
                  class="mt-4 border-t border-gray-200 pt-4 dark:border-gray-800"
                >
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <h3 class="text-sm font-semibold">Unit attendance</h3>
                    <UButton
                      size="sm"
                      icon="i-lucide-plus"
                      label="Record headcount"
                      @click="showHeadcountForm = true"
                    />
                  </div>
                  <UModal
                    :dismissible="false"
                    v-model:open="showHeadcountForm"
                    title="Record headcount"
                  >
                    <template #body>
                      <p v-if="unitSessions.length === 0" class="text-sm text-gray-500">
                        No scheduled sessions yet. Create the session in the
                        <NuxtLink to="/events" class="font-medium text-primary-600">
                          Schedule tab</NuxtLink
                        >
                        first; attendance only records against existing sessions.
                      </p>
                      <UFormField v-else label="Session from the Schedule tab" required>
                        <USelect
                          :model-value="unitSessionId"
                          :items="unitSessionItems"
                          placeholder="Choose a session"
                          class="w-full"
                          @update:model-value="unitPickSession(String($event))"
                        />
                      </UFormField>
                      <div
                        v-if="unitCats.length > 0"
                        class="mt-2 grid gap-2 sm:grid-cols-2"
                      >
                        <div v-for="category in unitCats" :key="category">
                          <UFormField>
                            <template #label>
                              <span class="mr-auto">{{ unitCatLabel(category) }}</span>
                              <UButton
                                size="xs"
                                color="neutral"
                                variant="ghost"
                                icon="i-lucide-x"
                                :aria-label="`Remove ${unitCatLabel(category)} row`"
                                @click="unitRemoveCategory(category)"
                              />
                            </template>
                            <div class="flex gap-2">
                              <UInput
                                :model-value="unitCounts[category]?.male ?? null"
                                type="number"
                                min="0"
                                :placeholder="unitSplit ? 'Male' : 'Count'"
                                class="w-full"
                                @update:model-value="
                                  unitCounts[category] = {
                                    male: $event === null ? null : Number($event),
                                    female: unitCounts[category]?.female ?? null,
                                  }
                                "
                              />
                              <UInput
                                v-if="unitSplit"
                                :model-value="unitCounts[category]?.female ?? null"
                                type="number"
                                min="0"
                                placeholder="Female"
                                class="w-full"
                                @update:model-value="
                                  unitCounts[category] = {
                                    male: unitCounts[category]?.male ?? null,
                                    female: $event === null ? null : Number($event),
                                  }
                                "
                              />
                            </div>
                          </UFormField>
                        </div>
                      </div>
                      <p
                        v-if="unitMessage !== ''"
                        class="mt-2 text-sm"
                        :class="unitIsError ? 'text-red-600' : 'text-green-700'"
                      >
                        {{ unitMessage }}
                      </p>
                      <div
                        v-if="unitAddableCats.length > 0"
                        class="mt-2 flex flex-wrap items-end gap-2"
                      >
                        <UFormField label="Add a row" class="min-w-48 flex-1">
                          <USelect
                            :model-value="''"
                            :items="unitAddableItems"
                            placeholder="Choose a category…"
                            class="w-full"
                            @update:model-value="unitAddCategory(String($event))"
                          />
                        </UFormField>
                        <UFormField
                          v-if="unitCats.includes('other')"
                          label="Describe Other"
                          class="min-w-48 flex-1"
                        >
                          <UInput
                            v-model="unitOtherLabel"
                            placeholder="e.g. Ushers"
                            class="w-full"
                          />
                        </UFormField>
                      </div>
                      <div
                        v-else-if="unitCats.includes('other')"
                        class="mt-2 grid gap-2 sm:grid-cols-2"
                      >
                        <UFormField label="Describe Other">
                          <UInput
                            v-model="unitOtherLabel"
                            placeholder="e.g. Ushers"
                            class="w-full"
                          />
                        </UFormField>
                      </div>
                      <UButton
                        class="mt-2"
                        label="Save headcount"
                        icon="i-lucide-save"
                        :loading="unitSaving"
                        :disabled="unitSessionId === ''"
                        @click="submitUnitCapture"
                      />
                    </template>
                  </UModal>
                </div>
              </div>
            </div>
          </template>

          <template v-else-if="reportSubtab === 'Blessings'">
            <div class="mb-3 flex items-center justify-between">
              <p class="text-sm text-gray-500">
                {{ event.blessings_total }} total · {{ event.blessings.length }} records
              </p>
              <UButton
                v-if="canRecordBlessings"
                size="xs"
                color="neutral"
                variant="outline"
                label="Record blessings"
                icon="i-lucide-plus"
                @click="showBlessingForm = true"
              />
            </div>
            <EmptyState
              v-if="!canBlessings"
              title="Blessings not available"
              description="Your role does not hold the blessings read grant."
            />
            <EmptyState
              v-else-if="event.blessings.length === 0"
              title="No blessings recorded"
              description="Blessings recorded against this event will appear here."
            />
            <div v-else class="overflow-x-auto">
              <table
                v-table-standard
                class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
              >
                <thead>
                  <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                    <th class="px-3 py-2 font-medium">Blessing</th>
                    <th class="px-3 py-2 font-medium">Date</th>
                    <th class="px-3 py-2 font-medium">Count</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr v-for="blessing in event.blessings" :key="blessing.id">
                    <td class="px-3 py-3">
                      <NuxtLink
                        :to="`/blessings/${blessing.id}`"
                        class="font-medium capitalize hover:text-primary-600"
                      >
                        {{
                          blessing.blessing_type === 'other' && blessing.other_label
                            ? blessing.other_label
                            : blessing.blessing_type.replace(/_/g, ' ')
                        }}
                      </NuxtLink>
                    </td>
                    <td class="px-3 py-3 text-gray-600">{{ blessing.service_date }}</td>
                    <td class="px-3 py-3 font-medium tabular-nums">
                      {{ blessing.count ?? blessing.total_count }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </template>

          <template v-else-if="reportSubtab === 'Feedback'">
            <FeedbackList :event-id="id" :can-manage="canEdit" />
          </template>
          <template v-else-if="reportSubtab === 'Summary'">
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 class="text-sm font-semibold">Session summaries</h3>
                <p class="text-xs text-gray-500">
                  Notes captured in Schedule → Edit session. The combined report follows
                  the session list.
                </p>
              </div>
              <div class="flex gap-2">
                <UButton
                  size="sm"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-copy"
                  label="Copy report"
                  @click="copyGeneralSummary()"
                />
                <UButton
                  size="sm"
                  icon="i-lucide-printer"
                  label="Print / PDF"
                  @click="printSummary()"
                />
              </div>
            </div>
            <div
              v-if="dash"
              id="event-summary-kpis"
              class="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-3 xl:grid-cols-7"
            >
              <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                <p class="text-xl font-bold tabular-nums">
                  {{ dash.registrations.total }}
                </p>
                <p class="text-xs text-gray-500">Registered</p>
              </div>
              <div class="rounded-xl bg-gray-50 p-3 dark:bg-gray-900">
                <p class="text-xl font-bold tabular-nums">
                  {{ dash.registrations.attended }}
                  <span class="text-sm text-gray-500"
                    >({{
                      dash.registrations.total > 0
                        ? Math.round(
                            (dash.registrations.attended / dash.registrations.total) *
                              100,
                          )
                        : 0
                    }}%)</span
                  >
                </p>
                <p class="text-xs text-gray-500">Checked in</p>
              </div>
              <div
                class="rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40"
              >
                <p class="text-xl font-bold tabular-nums">
                  {{ formatMoney(incomeTotal) }}
                </p>
                <p class="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                  Income received
                </p>
              </div>
              <div
                class="rounded-xl border border-indigo-200 bg-indigo-50 p-3 dark:border-indigo-900 dark:bg-indigo-950/40"
              >
                <p class="text-xl font-bold tabular-nums">
                  {{ formatMoney(budgetTotals.planned) }}
                </p>
                <p class="text-xs font-medium text-indigo-700 dark:text-indigo-300">
                  Budget planned
                </p>
              </div>
              <div
                class="rounded-xl border border-rose-200 bg-rose-50 p-3 dark:border-rose-900 dark:bg-rose-950/40"
              >
                <p class="text-xl font-bold tabular-nums">
                  {{ formatMoney(spentTotal) }}
                </p>
                <p class="text-xs font-medium text-rose-700 dark:text-rose-300">
                  Gross spent
                </p>
              </div>
              <div
                class="rounded-xl border border-violet-300 bg-violet-100 p-3 ring-1 ring-violet-300 dark:border-violet-700 dark:bg-violet-950/60 dark:ring-violet-700"
              >
                <p class="text-xl font-bold tabular-nums">
                  {{ formatMoney(netActualTotal) }}
                </p>
                <p class="text-xs font-semibold text-violet-700 dark:text-violet-200">
                  Net actual
                </p>
              </div>
              <div
                class="rounded-xl border border-sky-200 bg-sky-50 p-3 dark:border-sky-900 dark:bg-sky-950/40"
              >
                <p class="text-xl font-bold tabular-nums">
                  {{ formatMoney(financeBalance) }}
                </p>
                <p class="text-xs font-medium text-sky-700 dark:text-sky-300">
                  Balance (income − gross spent)
                </p>
              </div>
            </div>
            <div v-if="dash" class="mt-2 flex justify-end">
              <CopyImageButton
                target-id="event-summary-kpis"
                file-name="event-summary.png"
              />
            </div>
            <p v-if="summarySessions.length === 0" class="mt-3 text-sm text-gray-500">
              No sessions yet.
            </p>
            <div v-else class="mt-3 space-y-3">
              <div
                v-for="session in summarySessions"
                :key="session.id"
                class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
              >
                <div class="flex flex-wrap items-baseline gap-2">
                  <h4 class="font-medium">{{ session.session_name || 'Session' }}</h4>
                  <span class="text-xs text-gray-500">
                    {{ formatDay(session.session_date) }} · {{ session.session_type }}
                  </span>
                  <span
                    v-if="
                      session.headcount_total !== null &&
                      session.headcount_total !== undefined
                    "
                    class="ml-auto text-xs text-gray-500"
                  >
                    Attendance: {{ session.headcount_total }}
                  </span>
                </div>
                <p
                  class="mt-1 whitespace-pre-wrap text-sm"
                  :class="session.summary ? '' : 'text-gray-400'"
                >
                  {{ session.summary || 'No summary recorded yet.' }}
                </p>
              </div>
            </div>
            <div
              v-if="summarySessions.length > 0"
              class="mt-4 rounded-lg bg-gray-50 p-3 dark:bg-gray-900"
            >
              <h4 class="text-sm font-semibold">Combined general report</h4>
              <pre class="mt-2 whitespace-pre-wrap font-sans text-sm">{{
                generalSummary
              }}</pre>
            </div>

            <div
              v-if="event.is_series"
              class="mt-6 rounded-xl border border-gray-200 p-4 dark:border-gray-800"
            >
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 class="text-sm font-semibold">Series report</h3>
                  <p class="text-xs text-gray-500">
                    Every occurrence, with its own registrations, attendance and session
                    summaries, then the series totals.
                  </p>
                </div>
                <div class="flex gap-2">
                  <UButton
                    size="sm"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-copy"
                    label="Copy report"
                    :disabled="seriesReportRows.length === 0"
                    @click="copySeriesReport()"
                  />
                  <UButton
                    size="sm"
                    icon="i-lucide-printer"
                    label="Print / PDF"
                    :disabled="seriesReportRows.length === 0"
                    @click="printSeriesReport()"
                  />
                </div>
              </div>
              <p
                v-if="seriesReportLoading"
                role="status"
                aria-live="polite"
                class="mt-3 text-sm text-gray-500"
              >
                Loading occurrences…
              </p>
              <UAlert
                v-else-if="seriesReportError"
                class="mt-3"
                color="error"
                variant="subtle"
                :description="seriesReportError"
              />
              <p
                v-else-if="seriesReportRows.length === 0"
                class="mt-3 text-sm text-gray-500"
              >
                No occurrences were generated for this series.
              </p>
              <template v-else>
                <div class="mt-3 overflow-x-auto">
                  <table v-table-standard class="min-w-full text-sm">
                    <thead
                      class="text-left text-xs uppercase tracking-wide text-gray-500"
                    >
                      <tr>
                        <th class="py-2 pr-3">Occurrence</th>
                        <th class="py-2 pr-3 text-right">Registered</th>
                        <th class="py-2 pr-3 text-right">Confirmed</th>
                        <th class="py-2 pr-3 text-right">Attended</th>
                        <th class="py-2 text-right">Summaries</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                      <tr v-for="row in seriesReportRows" :key="row.id">
                        <td class="py-2 pr-3">
                          <NuxtLink
                            :to="`/events/${row.id}?tab=reports`"
                            class="font-medium text-primary-700 hover:underline dark:text-primary-300"
                          >
                            {{ row.title }}
                          </NuxtLink>
                          <p class="text-xs text-gray-500">
                            {{ formatDay(row.start_at) }} · {{ row.status }}
                          </p>
                        </td>
                        <td class="py-2 pr-3 text-right tabular-nums">
                          {{ row.registered }}
                        </td>
                        <td class="py-2 pr-3 text-right tabular-nums">
                          {{ row.confirmed }}
                        </td>
                        <td class="py-2 pr-3 text-right tabular-nums">
                          {{ row.attended }}
                        </td>
                        <td class="py-2 text-right tabular-nums">
                          {{ seriesSessionCount(row) }}
                        </td>
                      </tr>
                      <tr class="font-semibold">
                        <td class="py-2 pr-3">Series total</td>
                        <td class="py-2 pr-3 text-right tabular-nums">
                          {{ seriesReportTotals.registered }}
                        </td>
                        <td class="py-2 pr-3 text-right tabular-nums">
                          {{ seriesReportTotals.confirmed }}
                        </td>
                        <td class="py-2 pr-3 text-right tabular-nums">
                          {{ seriesReportTotals.attended }}
                        </td>
                        <td class="py-2 text-right tabular-nums">
                          {{ seriesReportTotals.summaries }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <div class="mt-4 rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
                  <h4 class="text-sm font-semibold">Combined series report</h4>
                  <pre class="mt-2 whitespace-pre-wrap font-sans text-sm">{{
                    seriesReportText
                  }}</pre>
                </div>
              </template>
            </div>
          </template>
          <template v-else>
            <TestimonyList :event-id="id" :can-manage="canEdit" />
          </template>
        </UCard>
      </section>

      <!-- SCHEDULE -->
      <!-- AFC-826: sessions ARE attendance_sessions (one model); the builder
        below lists the event's sessions and manages each session's
        programme items (session_activities). -->
      <section v-if="tab === 'schedule'" aria-label="Schedule" class="mt-4">
        <ScheduleBuilder :event-id="id" :can-edit="canEdit" />
      </section>

      <!-- MATERIALS -->
      <!-- AFC-844: approved library + approval queue + share form. Only
        approved rows render as the library; pending items wait for a
        manager. Scope is enforced server-side. -->
      <section
        v-if="tab === 'announcements' && canEdit"
        aria-label="Announcements"
        class="mt-4"
      >
        <EventAnnouncementsPanel :event-id="event.id" />
      </section>

      <section v-if="tab === 'materials'" aria-label="Resources" class="mt-4">
        <ResourceLibrary
          v-if="canResources"
          :event-id="id"
          :can-manage="canManageResources"
        />
        <UCard v-else>
          <EmptyState
            title="No resources yet"
            description="Guidelines, handbooks and the order of programme will appear here once they're shared."
          >
            <UButton
              v-if="canEdit"
              class="mt-4"
              size="sm"
              color="neutral"
              variant="outline"
              label="Open programme settings"
              icon="i-lucide-settings"
              @click="showEdit = true"
            />
          </EmptyState>
        </UCard>
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h2 class="text-sm font-semibold">Session handouts</h2>
                <p class="text-xs text-gray-500">
                  Resources linked to this event’s sessions, for handout at check-in desk
                  or in session.
                </p>
              </div>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                label="Open Resources"
                @click="goTab('materials')"
              />
            </div>
          </template>
          <p
            v-if="handoutsPending"
            role="status"
            aria-live="polite"
            class="py-4 text-center text-sm text-gray-500"
          >
            Loading handouts…
          </p>
          <EmptyState
            v-else-if="handouts.length === 0"
            title="No session handouts"
            description="Link a resource to a session on the Resources tab and it appears here for handout."
          />
          <ul v-else class="divide-y divide-gray-100 text-sm dark:divide-gray-800">
            <li
              v-for="item in handouts"
              :key="item.id"
              class="flex items-center gap-2 py-2"
            >
              <span class="min-w-0 flex-1 truncate font-medium" :title="item.title">{{
                item.title
              }}</span>
              <span class="hidden text-xs text-gray-500 sm:inline">{{
                item.session_name ?? 'Session'
              }}</span>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-external-link"
                label="Open"
                :to="handoutHref(item)"
                target="_blank"
                rel="noopener"
              />
            </li>
          </ul>
        </UCard>
      </section>

      <!-- EVENT DRIVE: internal planning folders, separate from Resources -->
      <section v-if="tab === 'drive'" aria-label="Event Drive" class="mt-4">
        <EventDrivePanel :event-id="id" />
      </section>

      <!-- PLANNING: minutes (Markdown) and the task board -->
      <section v-if="tab === 'planning'" aria-label="Planning" class="mt-4">
        <div
          class="mb-3 flex gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
        >
          <button
            type="button"
            class="rounded-lg px-3 py-2 text-sm"
            :class="
              planningSubtab === 'minutes'
                ? 'bg-primary-950 font-medium text-white'
                : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'
            "
            @click="planningSubtab = 'minutes'"
          >
            Minutes
          </button>
          <button
            type="button"
            class="rounded-lg px-3 py-2 text-sm"
            :class="
              planningSubtab === 'tasks'
                ? 'bg-primary-950 font-medium text-white'
                : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800'
            "
            @click="planningSubtab = 'tasks'"
          >
            Tasks
          </button>
        </div>

        <template v-if="planningSubtab === 'minutes'">
          <UAlert
            v-if="minutesError"
            class="mb-3"
            color="error"
            variant="subtle"
            :description="minutesError"
          />
          <UAlert
            v-if="minutesNotice"
            class="mb-3"
            color="success"
            variant="subtle"
            :description="minutesNotice"
          />

          <div class="mb-3 flex justify-end">
            <UButton
              size="sm"
              icon="i-lucide-plus"
              label="New minutes"
              @click="openNewMinute()"
            />
          </div>

          <UModal
            :dismissible="false"
            v-model:open="showMinuteForm"
            :title="editingMinute ? 'Edit minutes' : 'New minutes'"
          >
            <template #body>
              <div class="space-y-3">
                <UFormField label="Title">
                  <UInput
                    v-model="minuteForm.title"
                    class="w-full"
                    placeholder="Planning meeting"
                  />
                </UFormField>
                <UFormField label="Meeting date">
                  <UInput v-model="minuteForm.meeting_date" type="date" class="w-full" />
                </UFormField>
                <MinutesBodyEditor
                  v-model="minuteForm.body_markdown"
                  textarea-id="event-minute-body"
                  label="Minutes (Markdown)"
                  hint="Use - [ ] for an action item. Add @Name, due:YYYY-MM-DD, priority:high and block:reason."
                  :rows="14"
                />
                <p class="text-xs text-gray-500">
                  {{ generatedPreview }} action item{{
                    generatedPreview === 1 ? '' : 's'
                  }}
                  detected.
                </p>
                <div class="flex justify-end gap-2">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    label="Clear"
                    @click="newMinute()"
                  />
                  <UButton
                    :label="editingMinute ? 'Save changes' : 'Save minutes'"
                    :loading="minutesSaving"
                    @click="saveMinute()"
                  />
                </div>
              </div>
            </template>
          </UModal>

          <UCard class="mt-4">
            <template #header>
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-base font-semibold">Saved minutes</h2>
                <UBadge color="neutral" variant="subtle">{{ minutes.length }}</UBadge>
              </div>
            </template>
            <p
              v-if="minutesLoading"
              role="status"
              aria-live="polite"
              class="text-sm text-gray-500"
            >
              Loading…
            </p>
            <p v-else-if="minutes.length === 0" class="text-sm text-gray-500">
              No minutes saved yet.
            </p>
            <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
              <li
                v-for="minute in minutes"
                :key="minute.id"
                class="flex flex-wrap items-center gap-3 py-3"
              >
                <div class="min-w-0 flex-1">
                  <p class="font-medium">{{ minute.title }}</p>
                  <p class="text-xs text-gray-500">
                    {{ formatDay(minute.meeting_date) }} · {{ minute.status }}
                  </p>
                </div>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-eye"
                  label="View"
                  @click="viewMinute(minute)"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  label="Edit"
                  @click="editMinute(minute)"
                />
                <UButton
                  size="xs"
                  icon="i-lucide-list-checks"
                  label="Generate tasks"
                  :loading="minutesSaving"
                  @click="generateTasksFromMinute(minute)"
                />
              </li>
            </ul>
          </UCard>

          <UModal
            :dismissible="false"
            :open="viewingMinute !== null"
            :title="viewingMinute?.title ?? 'Minutes'"
            @update:open="viewingMinute = $event ? viewingMinute : null"
          >
            <template #body>
              <p class="mb-3 text-xs text-gray-500">
                {{ viewingMinute ? formatDay(viewingMinute.meeting_date) : '' }} ·
                {{ viewingMinute?.status }}
              </p>
              <div class="markdown-body" v-html="viewingMinuteHtml" />
              <div v-if="viewingMinute" class="mt-4 flex justify-end gap-2">
                <UButton
                  size="sm"
                  color="neutral"
                  variant="outline"
                  label="Edit"
                  @click="editViewingMinute()"
                />
                <UButton
                  size="sm"
                  icon="i-lucide-list-checks"
                  label="Generate tasks"
                  :loading="minutesSaving"
                  @click="generateTasksFromMinute(viewingMinute)"
                />
              </div>
            </template>
          </UModal>
        </template>

        <TaskViews
          v-else
          :branch-id="event.branch"
          description="Tasks filed under this programme's branch — one list, six views."
          template-id="event_programme"
          :related-id="String(event.id)"
          related-type="event"
          :base-date="event.start_at.slice(0, 10)"
        />
      </section>

      <!-- EXPENSES (AFC-801): scoped spend list + client-side total -->
      <section v-if="tab === 'expenses'" aria-label="Programme expenses" class="mt-4">
        <div class="mb-3 flex flex-wrap items-center gap-2 text-sm">
          <p>
            <strong class="tabular-nums">{{ expenses.length }}</strong> expense
            {{ expenses.length === 1 ? 'record' : 'records' }}
          </p>
          <span class="text-xs text-gray-500">
            <UIcon name="i-lucide-map-pin" class="mr-1 inline size-3" />{{ scopePill }}
          </span>
          <span class="ml-auto flex gap-2">
            <USelect
              v-model="expenseFundingFilter"
              :items="expenseFundingFilterOptions"
              size="sm"
              aria-label="Filter expenses by funding source"
              class="w-40"
            />
            <UButton
              v-if="canRecordExpenses"
              size="sm"
              icon="i-lucide-plus"
              label="New expense"
              @click="showExpenseForm = true"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-file-spreadsheet"
              label="XLSX"
              :to="`/api/events/${id}/finance-report?format=xlsx`"
              target="_blank"
              rel="noopener"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-file-text"
              label="DOC"
              :to="`/api/events/${id}/finance-report?format=doc`"
              target="_blank"
              rel="noopener"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              icon="i-lucide-file-down"
              label="PDF"
              :to="`/api/events/${id}/finance-report?format=pdf`"
              target="_blank"
              rel="noopener"
            />
          </span>
        </div>

        <UAlert
          v-if="expenseRestrictedMessage"
          class="mb-3"
          color="warning"
          variant="subtle"
          icon="i-lucide-shield-alert"
          title="Restricted on this account"
          :description="expenseRestrictedMessage"
        />

        <UAlert
          v-if="financeError"
          class="mb-3"
          color="error"
          variant="subtle"
          title="Could not load income"
          :description="financeError"
        />

        <div v-if="canRecordExpenses" class="mb-3 flex flex-wrap gap-2">
          <UButton
            size="sm"
            label="Record income"
            icon="i-lucide-hand-coins"
            @click="openIncomeForm()"
          />
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            label="Departmental return"
            icon="i-lucide-building-2"
            @click="openDepartmentalReturnForm()"
          />
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            label="Retire excess"
            icon="i-lucide-undo-2"
            @click="showSettlementForm = true"
          />
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            label="Record budget"
            icon="i-lucide-clipboard-list"
            @click="showBudgetForm = true"
          />
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            label="Release funds to a leader"
            icon="i-lucide-hand"
            @click="showAllocationForm = true"
          />
          <UButton
            v-if="canManageCategories"
            size="sm"
            color="neutral"
            variant="outline"
            label="Add category"
            icon="i-lucide-tag"
            @click="openCategoryModal()"
          />
        </div>

        <!-- Finance overview (0169): money in by source, money out, and
             the excess still to retire back. Amounts fold client-side
             from the three ledgers; hidden for roles that cannot see
             amounts, exactly like the expense totals. -->
        <UCard v-if="expenseAmountVisible" class="mb-3" id="finance-overview">
          <div class="flex items-start justify-between gap-2">
            <h3 class="text-sm font-semibold">Money overview</h3>
            <CopyImageButton
              target-id="finance-overview"
              file-name="money-overview.png"
            />
          </div>
          <p class="mt-1 text-xs text-gray-500">
            Gross spent is every recorded expense. Net actual subtracts departmental
            returns from the categories they belong to.
          </p>
          <div class="mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div
              class="rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40"
            >
              <p class="text-xl font-bold tabular-nums">{{ formatMoney(incomeTotal) }}</p>
              <p class="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                Income received
              </p>
            </div>
            <div
              class="rounded-xl border border-indigo-200 bg-indigo-50 p-3 dark:border-indigo-900 dark:bg-indigo-950/40"
            >
              <p class="text-xl font-bold tabular-nums">
                {{ formatMoney(budgetTotals.planned) }}
              </p>
              <p class="text-xs font-medium text-indigo-700 dark:text-indigo-300">
                Total budget planned
              </p>
            </div>
            <div
              class="rounded-xl border border-rose-200 bg-rose-50 p-3 dark:border-rose-900 dark:bg-rose-950/40"
            >
              <p class="text-xl font-bold tabular-nums">{{ formatMoney(spentTotal) }}</p>
              <p class="text-xs font-medium text-rose-700 dark:text-rose-300">
                Gross spent
              </p>
            </div>
            <div
              class="rounded-xl border border-cyan-200 bg-cyan-50 p-3 dark:border-cyan-900 dark:bg-cyan-950/40"
            >
              <p class="text-xl font-bold tabular-nums">
                {{ formatMoney(departmentalReturnTotal) }}
              </p>
              <p class="text-xs font-medium text-cyan-700 dark:text-cyan-300">
                Departmental returns
              </p>
            </div>
            <div
              class="rounded-xl border border-violet-300 bg-violet-100 p-3 ring-1 ring-violet-300 dark:border-violet-700 dark:bg-violet-950/60 dark:ring-violet-700"
            >
              <p
                class="text-xl font-bold tabular-nums text-violet-900 dark:text-violet-50"
              >
                {{ formatMoney(netActualTotal) }}
              </p>
              <p class="text-xs font-semibold text-violet-700 dark:text-violet-200">
                Net actual (gross spent − returns)
              </p>
            </div>
            <div
              class="rounded-xl border border-sky-200 bg-sky-50 p-3 dark:border-sky-900 dark:bg-sky-950/40"
            >
              <p
                class="text-xl font-bold tabular-nums"
                :class="financeBalance < 0 ? 'text-red-600 dark:text-red-400' : ''"
              >
                {{ formatMoney(financeBalance) }}
              </p>
              <p class="text-xs font-medium text-sky-700 dark:text-sky-300">
                Balance (income − gross spent)
              </p>
            </div>
            <div
              class="rounded-xl border border-teal-200 bg-teal-50 p-3 dark:border-teal-900 dark:bg-teal-950/40"
            >
              <p class="text-xl font-bold tabular-nums">
                {{ formatMoney(settledTotal) }}
              </p>
              <p class="text-xs font-medium text-teal-700 dark:text-teal-300">
                Retired (returned)
              </p>
            </div>
            <div
              class="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/40"
            >
              <p
                class="text-xl font-bold tabular-nums"
                :class="outstandingExcess < 0 ? 'text-red-600 dark:text-red-400' : ''"
              >
                {{ formatMoney(outstandingExcess) }}
              </p>
              <p class="text-xs font-medium text-amber-700 dark:text-amber-300">
                Excess still to retire
              </p>
            </div>
          </div>
          <p
            v-if="financeBalance < 0"
            class="mt-2 text-xs font-medium text-red-600 dark:text-red-400"
          >
            Spend exceeds recorded income by {{ formatMoney(-financeBalance) }} — record
            the missing income or note the deficit with the office.
          </p>

          <div class="mt-4 grid gap-4 lg:grid-cols-2">
            <div>
              <h4
                class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500"
              >
                Income by source
              </h4>
              <div v-if="incomeBySource.length > 0" class="space-y-2">
                <div v-for="row in incomeBySource" :key="row.label" class="text-xs">
                  <div class="flex justify-between gap-2">
                    <span class="truncate"
                      >{{ row.label }}
                      <span class="text-gray-400">({{ row.count }}x)</span></span
                    >
                    <span class="tabular-nums">{{ formatMoney(row.amount) }}</span>
                  </div>
                  <div class="mt-1 h-1.5 rounded bg-gray-100 dark:bg-gray-800">
                    <div
                      class="h-1.5 rounded bg-green-600"
                      :style="{
                        width: `${Math.max(4, (row.amount / incomeChartPeak) * 100)}%`,
                      }"
                    />
                  </div>
                </div>
              </div>
              <p v-if="incomeBySource.length === 0" class="text-sm text-gray-500">
                No income recorded yet.
              </p>
            </div>
            <div>
              <h4
                class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500"
              >
                Spend by source
              </h4>
              <div v-if="expenseBySource.length > 0" class="space-y-2">
                <div v-for="row in expenseBySource" :key="row.label" class="text-xs">
                  <div class="flex justify-between gap-2">
                    <span class="truncate"
                      >{{ row.label }}
                      <span class="text-gray-400">({{ row.count }}x)</span></span
                    >
                    <span class="tabular-nums">{{ formatMoney(row.amount) }}</span>
                  </div>
                  <div class="mt-1 h-1.5 rounded bg-gray-100 dark:bg-gray-800">
                    <div
                      class="h-1.5 rounded bg-primary-900"
                      :style="{
                        width: `${Math.max(4, (row.amount / expenseSourcePeak) * 100)}%`,
                      }"
                    />
                  </div>
                </div>
              </div>
              <p v-if="expenseBySource.length === 0" class="text-sm text-gray-500">
                No spend recorded yet.
              </p>
            </div>
          </div>

          <table
            v-table-standard
            v-if="sourceBalances.length > 0"
            class="mt-4 w-full text-left text-sm"
          >
            <thead>
              <tr
                class="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
              >
                <th class="py-1.5 pr-2 font-medium">Source</th>
                <th class="py-1.5 pr-2 text-right font-medium">Received</th>
                <th class="py-1.5 text-right font-medium">Share</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="row in sourceBalances"
                :key="row.key"
                class="border-b border-gray-100 dark:border-gray-800"
              >
                <td class="py-1.5 pr-2 font-medium">{{ row.label }}</td>
                <td class="py-1.5 pr-2 text-right tabular-nums">
                  {{ formatMoney(row.received) }}
                </td>
                <td class="py-1.5 text-right tabular-nums">
                  {{
                    incomeTotal > 0 ? Math.round((row.received / incomeTotal) * 100) : 0
                  }}%
                </td>
              </tr>
            </tbody>
          </table>
        </UCard>

        <div class="mb-3 grid gap-4 xl:grid-cols-2">
          <UCard id="income-ledger">
            <div class="flex items-start justify-between gap-2">
              <h3 class="text-sm font-semibold">Income</h3>
              <span class="text-xs text-gray-500">
                {{ incomes.length }} {{ incomes.length === 1 ? 'record' : 'records' }}
              </span>
            </div>
            <p
              v-if="incomeError && !showIncomeForm && !showIncomeEditForm"
              class="mt-2 text-xs text-red-600 dark:text-red-400"
            >
              {{ incomeError }}
            </p>
            <p v-if="incomes.length === 0" class="mt-2 text-sm text-gray-500">
              No income recorded yet.
            </p>
            <div v-else class="mt-2 overflow-x-auto">
              <table
                v-table-standard
                class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
              >
                <thead>
                  <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                    <th class="px-2 py-2 font-medium">Date</th>
                    <th class="px-2 py-2 font-medium">Source</th>
                    <th class="px-2 py-2 font-medium">By whom</th>
                    <th class="px-2 py-2 font-medium">Amount</th>
                    <th class="px-2 py-2 font-medium">Receipt</th>
                    <th v-if="canRecordExpenses" class="px-2 py-2 font-medium">
                      <span class="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr v-for="row in incomes" :key="row.id">
                    <td class="px-2 py-2 text-gray-600 dark:text-gray-300">
                      {{ formatDay(row.received_on) }}
                    </td>
                    <td class="px-2 py-2 font-medium">
                      {{
                        row.source === 'other' && row.source_other_label
                          ? row.source_other_label
                          : sourceLabelOf(String(row.source))
                      }}
                    </td>
                    <td class="px-2 py-2 text-xs text-gray-600 dark:text-gray-300">
                      {{ row.transaction_by_name || row.recorded_by_name || '—' }}
                    </td>
                    <td class="px-2 py-2 tabular-nums">
                      {{ expenseAmountVisible ? formatExpenseAmount(row) : '—' }}
                    </td>
                    <td class="px-2 py-2">
                      <div class="flex flex-col items-start gap-1">
                        <UButton
                          v-if="row.receipt"
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          icon="i-lucide-receipt"
                          label="View"
                          :to="`/api/events/${id}/expenses/receipt?file=${row.receipt}`"
                          target="_blank"
                          rel="noopener"
                        />
                        <label
                          v-if="canRecordExpenses"
                          class="cursor-pointer text-xs text-primary hover:underline"
                        >
                          {{ row.receipt ? 'Replace receipt' : 'Attach receipt' }}
                          <input
                            type="file"
                            accept=".pdf,.jpg,.jpeg,.png,.webp"
                            class="hidden"
                            @change="replaceIncomeReceipt(row, $event.target)"
                          />
                        </label>
                      </div>
                    </td>
                    <td v-if="canRecordExpenses" class="px-2 py-2 text-right">
                      <div class="flex justify-end gap-1">
                        <UButton
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          icon="i-lucide-pencil"
                          title="Edit income"
                          :aria-label="`Edit income from ${sourceLabelOf(String(row.source), row.source_other_label)}`"
                          @click="openIncomeEdit(row)"
                        />
                        <UButton
                          size="xs"
                          color="error"
                          variant="ghost"
                          icon="i-lucide-trash-2"
                          title="Void income"
                          :aria-label="`Void income from ${sourceLabelOf(String(row.source), row.source_other_label)}`"
                          @click="openIncomeVoid(row)"
                        />
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UCard>

          <UCard id="retired-excess-ledger">
            <div class="flex items-start justify-between gap-2">
              <h3 class="text-sm font-semibold">Retired excess</h3>
              <span class="text-xs text-gray-500">
                {{ settlements.length }}
                {{ settlements.length === 1 ? 'record' : 'records' }}
              </span>
            </div>
            <p v-if="settlements.length === 0" class="mt-2 text-sm text-gray-500">
              No excess has been retired yet.
            </p>
            <div v-else class="mt-2 overflow-x-auto">
              <table
                v-table-standard
                class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
              >
                <thead>
                  <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                    <th class="px-2 py-2 font-medium">Date</th>
                    <th class="px-2 py-2 font-medium">Retired to</th>
                    <th class="px-2 py-2 font-medium">Category</th>
                    <th class="px-2 py-2 font-medium">By whom</th>
                    <th class="px-2 py-2 font-medium">Amount</th>
                    <th v-if="canRecordExpenses" class="px-2 py-2 font-medium">
                      <span class="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr v-for="row in settlements" :key="row.id">
                    <td class="px-2 py-2 text-gray-600 dark:text-gray-300">
                      {{ formatDay(row.retired_on) }}
                    </td>
                    <td class="px-2 py-2 font-medium">{{ row.retired_to_label }}</td>
                    <td class="px-2 py-2 text-xs text-gray-600 dark:text-gray-300">
                      {{ settlementCategoryLabel(row) }}
                    </td>
                    <td class="px-2 py-2 text-xs text-gray-600 dark:text-gray-300">
                      {{ row.transaction_by_name || row.recorded_by_name || '—' }}
                    </td>
                    <td class="px-2 py-2 tabular-nums">
                      {{ expenseAmountVisible ? formatExpenseAmount(row) : '—' }}
                    </td>
                    <td v-if="canRecordExpenses" class="px-2 py-2 text-right">
                      <div class="flex justify-end gap-1">
                        <UButton
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          icon="i-lucide-pencil"
                          title="Edit retirement"
                          :aria-label="`Edit retirement to ${row.retired_to_label}`"
                          @click="openSettlementEdit(row)"
                        />
                        <UButton
                          size="xs"
                          color="error"
                          variant="ghost"
                          icon="i-lucide-trash-2"
                          title="Delete retirement"
                          :aria-label="`Delete retirement to ${row.retired_to_label}`"
                          @click="openSettlementDelete(row)"
                        />
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UCard>
        </div>

        <UCard class="mb-3" id="departmental-returns-ledger">
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold">Departmental returns</h3>
              <p class="mt-1 text-xs text-gray-500">
                Excess returned by departments after budgeted spend. Kept separate from
                income and excess retirement; reduces that category's net spend in Budget
                vs actual.
              </p>
            </div>
            <div class="flex items-center gap-2">
              <span class="text-xs text-gray-500">
                {{ departmentalReturns.length }}
                {{ departmentalReturns.length === 1 ? 'return' : 'returns' }}
                <template v-if="departmentalReturns.length > 0">
                  · {{ formatMoney(departmentalReturnTotal) }}
                </template>
              </span>
              <UButton
                v-if="canRecordExpenses"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-plus"
                label="Record return"
                @click="openDepartmentalReturnForm()"
              />
            </div>
          </div>
          <p
            v-if="
              departmentalReturnError &&
              !showDepartmentalReturnForm &&
              !showDepartmentalReturnEditForm
            "
            class="mt-2 text-xs text-red-600 dark:text-red-400"
          >
            {{ departmentalReturnError }}
          </p>
          <p v-if="departmentalReturns.length === 0" class="mt-2 text-sm text-gray-500">
            No departmental returns recorded yet.
          </p>
          <div v-else class="mt-2 overflow-x-auto">
            <table
              v-table-standard
              class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
            >
              <thead>
                <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-2 font-medium">Date</th>
                  <th class="px-2 py-2 font-medium">Department</th>
                  <th class="px-2 py-2 font-medium">Category</th>
                  <th class="px-2 py-2 font-medium">By whom</th>
                  <th class="px-2 py-2 font-medium">Amount</th>
                  <th class="px-2 py-2 font-medium">Receipt</th>
                  <th v-if="canRecordExpenses" class="px-2 py-2 font-medium">
                    <span class="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="row in departmentalReturns" :key="row.id">
                  <td class="px-2 py-2 text-gray-600 dark:text-gray-300">
                    {{ formatDay(row.returned_on) }}
                  </td>
                  <td class="px-2 py-2 font-medium">{{ row.department_label }}</td>
                  <td class="px-2 py-2 text-xs text-gray-600 dark:text-gray-300">
                    {{ departmentalReturnCategoryLabel(row) }}
                  </td>
                  <td class="px-2 py-2 text-xs text-gray-600 dark:text-gray-300">
                    {{ row.transaction_by_name || row.recorded_by_name || '—' }}
                  </td>
                  <td class="px-2 py-2 tabular-nums">
                    {{ expenseAmountVisible ? formatExpenseAmount(row) : '—' }}
                  </td>
                  <td class="px-2 py-2">
                    <div class="flex flex-col items-start gap-1">
                      <UButton
                        v-if="row.receipt"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-receipt"
                        label="View"
                        :to="`/api/events/${id}/expenses/receipt?file=${row.receipt}`"
                        target="_blank"
                        rel="noopener"
                      />
                      <label
                        v-if="canRecordExpenses"
                        class="cursor-pointer text-xs text-primary hover:underline"
                      >
                        {{ row.receipt ? 'Replace receipt' : 'Attach receipt' }}
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.webp"
                          class="hidden"
                          @change="replaceDepartmentalReturnReceipt(row, $event.target)"
                        />
                      </label>
                    </div>
                  </td>
                  <td v-if="canRecordExpenses" class="px-2 py-2 text-right">
                    <div class="flex justify-end gap-1">
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-pencil"
                        title="Edit departmental return"
                        :aria-label="`Edit departmental return from ${row.department_label}`"
                        @click="openDepartmentalReturnEdit(row)"
                      />
                      <UButton
                        size="xs"
                        color="error"
                        variant="ghost"
                        icon="i-lucide-trash-2"
                        title="Delete departmental return"
                        :aria-label="`Delete departmental return from ${row.department_label}`"
                        @click="openDepartmentalReturnDelete(row)"
                      />
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>

        <!-- Fund allocations (0170): blocks released to team leaders -->
        <UCard v-if="allocationRows.length > 0" class="mb-3" id="fund-allocations">
          <div class="flex items-start justify-between gap-2">
            <h3 class="text-sm font-semibold">Funds released to team leaders</h3>
            <CopyImageButton
              target-id="fund-allocations"
              file-name="fund-allocations.png"
            />
          </div>
          <p class="mt-1 text-xs text-gray-500">
            Each block is released by the youth department (or another source) to one
            leader, who records spend against it in batches.
          </p>
          <div class="mt-3 overflow-x-auto">
            <table
              v-table-standard
              class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
            >
              <thead>
                <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-3 py-2 font-medium">Leader</th>
                  <th class="px-3 py-2 font-medium">Transaction by</th>
                  <th class="px-3 py-2 font-medium">Purpose</th>
                  <th class="px-3 py-2 font-medium">Evidence</th>
                  <th class="px-3 py-2 font-medium">Allocated</th>
                  <th class="px-3 py-2 font-medium">Spent</th>
                  <th class="px-3 py-2 font-medium">Left</th>
                  <th v-if="canRecordExpenses" class="px-3 py-2 font-medium">
                    <span class="sr-only">Edit</span>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="row in allocationRows" :key="row.id">
                  <td class="px-3 py-2 font-medium">{{ row.holder_label }}</td>
                  <td class="px-3 py-2 text-xs text-gray-600 dark:text-gray-300">
                    {{ row.transaction_by_name || row.recorded_by_name || '—' }}
                  </td>
                  <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                    {{ row.purpose }}
                  </td>
                  <td class="px-3 py-2">
                    <UButton
                      v-if="row.attachment_id"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-paperclip"
                      label="View"
                      :to="`/api/events/${id}/allocations/attachment?file=${row.attachment_id}`"
                      target="_blank"
                      rel="noopener"
                    />
                    <span v-else class="text-gray-400">—</span>
                  </td>
                  <td class="px-3 py-2 tabular-nums">{{ formatMoney(row.allocated) }}</td>
                  <td class="px-3 py-2 tabular-nums">{{ formatMoney(row.spent) }}</td>
                  <td class="px-3 py-2">
                    <span class="tabular-nums font-medium">{{
                      formatMoney(row.remaining)
                    }}</span>
                    <span
                      class="mt-1 block h-1.5 w-24 rounded bg-gray-100 dark:bg-gray-800"
                    >
                      <span
                        class="block h-1.5 rounded bg-primary-900"
                        :style="{ width: `${row.pct}%` }"
                      />
                    </span>
                  </td>
                  <td v-if="canRecordExpenses" class="px-3 py-2 text-right">
                    <UButton
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-pencil"
                      title="Edit released funds"
                      :aria-label="`Edit funds released to ${row.holder_label}`"
                      @click="openAllocationEdit(row)"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>

        <!-- Record income (0169) -->
        <UModal
          :dismissible="false"
          v-if="canRecordExpenses"
          v-model:open="showIncomeForm"
          title="Record income"
          :ui="{ content: 'max-w-3xl' }"
        >
          <template #body>
            <p v-if="incomeError" class="mt-1 text-xs text-red-600 dark:text-red-400">
              {{ incomeError }}
            </p>
            <div class="mt-2 grid gap-3 sm:grid-cols-3">
              <UFormField label="Source" :error="incomeFieldErrors.source">
                <USelect
                  v-model="incomeForm.source"
                  :items="expenseFundingOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                v-if="incomeForm.source === 'other'"
                label="Describe the source"
                required
                :error="incomeFieldErrors.source_other_label"
              >
                <UInput v-model="incomeForm.source_other_label" class="w-full" />
              </UFormField>
              <UFormField label="Amount received" :error="incomeFieldErrors.amount">
                <UInput
                  v-model="incomeForm.amount"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Currency" :error="incomeFieldErrors.currency">
                <USelect
                  v-model="incomeForm.currency"
                  :items="currencyOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Date received" :error="incomeFieldErrors.received_on">
                <UInput v-model="incomeForm.received_on" type="date" class="w-full" />
              </UFormField>
              <UFormField
                label="Reference (narration / receipt no.)"
                :error="incomeFieldErrors.reference"
              >
                <UInput v-model="incomeForm.reference" class="w-full" />
              </UFormField>
              <UFormField
                label="Transaction by (person)"
                :error="incomeFieldErrors.transaction_by_name"
              >
                <UInput
                  v-model="incomeForm.transaction_by_name"
                  placeholder="Leave blank to use your name"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Notes" :error="incomeFieldErrors.notes">
                <UInput v-model="incomeForm.notes" class="w-full" />
              </UFormField>
              <UFormField
                label="Receipt (optional)"
                class="sm:col-span-3"
                :error="incomeFieldErrors.receipt || incomeFieldErrors.file"
              >
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  class="w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
                  aria-label="Attach income receipt"
                  @change="pickIncomeReceipt($event.target)"
                />
                <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                  PDF, JPG, PNG or WebP, up to 10 MB.
                </p>
                <p
                  v-if="incomeReceiptName"
                  class="mt-1 flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300"
                >
                  Attached: {{ incomeReceiptName }}
                  <button
                    type="button"
                    class="text-red-600 hover:underline"
                    @click="clearIncomeReceipt()"
                  >
                    Remove
                  </button>
                </p>
              </UFormField>
            </div>
            <div class="mt-2 flex justify-end">
              <UButton
                size="sm"
                label="Record income"
                icon="i-lucide-plus"
                :loading="savingIncome"
                @click="submitIncome()"
              />
            </div>
          </template>
        </UModal>

        <!-- Retire excess (0169) -->
        <UModal
          :dismissible="false"
          v-if="canRecordExpenses"
          v-model:open="showSettlementForm"
          title="Retire excess funds"
          :ui="{ content: 'max-w-3xl' }"
        >
          <template #body>
            <p class="mt-1 text-xs text-gray-500">
              Send the unspent balance back and record where it went. Waiting to retire:
              <strong class="tabular-nums">{{
                expenseAmountVisible ? formatMoney(outstandingExcess) : '—'
              }}</strong>
            </p>
            <p v-if="settlementError" class="mt-1 text-xs text-red-600 dark:text-red-400">
              {{ settlementError }}
            </p>
            <div class="mt-2 grid gap-3 sm:grid-cols-3">
              <UFormField label="Retired to" :error="settlementFieldErrors.retired_to">
                <USelect
                  v-model="settlementForm.retired_to"
                  :items="settlementDestinationOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Destination (account / office)"
                required
                :error="settlementFieldErrors.retired_to_label"
              >
                <UInput
                  v-model="settlementForm.retired_to_label"
                  placeholder="e.g. Parent church account"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Budget category (optional)"
                hint="Attribute this retirement to a planned budget line."
                :error="settlementFieldErrors.category_key"
              >
                <USelect
                  v-model="settlementForm.category_key"
                  :items="settlementCategoryOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Amount retired" :error="settlementFieldErrors.amount">
                <UInput
                  v-model="settlementForm.amount"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Currency" :error="settlementFieldErrors.currency">
                <USelect
                  v-model="settlementForm.currency"
                  :items="currencyOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Date retired" :error="settlementFieldErrors.retired_on">
                <UInput v-model="settlementForm.retired_on" type="date" class="w-full" />
              </UFormField>
              <UFormField
                label="Reference (receipt no.)"
                :error="settlementFieldErrors.reference"
              >
                <UInput v-model="settlementForm.reference" class="w-full" />
              </UFormField>
              <UFormField
                label="Transaction by (person)"
                :error="settlementFieldErrors.transaction_by_name"
              >
                <UInput
                  v-model="settlementForm.transaction_by_name"
                  placeholder="Leave blank to use your name"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Notes" :error="settlementFieldErrors.notes">
                <UInput v-model="settlementForm.notes" class="w-full" />
              </UFormField>
            </div>
            <div class="mt-2 flex justify-end">
              <UButton
                size="sm"
                label="Record retirement"
                icon="i-lucide-undo-2"
                :loading="savingSettlement"
                :disabled="outstandingExcess <= 0"
                @click="submitSettlement()"
              />
            </div>
            <p
              v-if="outstandingExcess <= 0"
              class="mt-1 text-right text-xs text-gray-500"
            >
              No excess is waiting — income must exceed spend first.
            </p>
          </template>
        </UModal>

        <!-- Budget vs actual (AFC-825): per-category plan against summed
          gross spend, with departmental returns shown so net actual is clear. -->
        <UCard class="mb-3" id="budget-vs-actual">
          <div class="flex items-start justify-between gap-2">
            <h3 class="text-sm font-semibold">Budget vs actual</h3>
            <CopyImageButton
              target-id="budget-vs-actual"
              file-name="budget-vs-actual.png"
            />
          </div>
          <p class="mt-1 text-xs text-gray-500">
            Feeding, Publicity and Transportation are the default lines. Pick another
            category in the form below to add it. Gross spent is the sum of recorded
            expenses; net actual subtracts each category's departmental returns.
          </p>
          <p v-if="budgetError" class="mt-1 text-xs text-red-600 dark:text-red-400">
            {{ budgetError }}
          </p>
          <div v-else-if="budgetsPending" class="flex justify-center py-4">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-5 animate-spin text-gray-400"
            />
          </div>
          <div
            v-if="!budgetError && !budgetsPending && budgetVariance.length > 0"
            class="mt-3 space-y-2"
          >
            <div
              v-for="line in budgetVariance"
              :key="`chart-${line.key}`"
              class="grid grid-cols-[7rem_1fr] items-center gap-2 text-xs"
            >
              <span class="truncate capitalize text-gray-500">{{ line.label }}</span>
              <div class="space-y-1">
                <div class="flex items-center gap-2">
                  <div
                    class="h-2 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
                  >
                    <div
                      class="h-full rounded-full bg-sky-500"
                      :style="{
                        width: `${Math.min(100, ((line.budget ?? 0) / budgetChartMax) * 100)}%`,
                      }"
                    />
                  </div>
                  <span class="w-16 text-right tabular-nums text-gray-500">
                    {{ (line.budget ?? 0).toFixed(2) }}
                  </span>
                </div>
                <div class="flex items-center gap-2">
                  <div
                    class="h-2 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
                  >
                    <div
                      class="h-full rounded-full"
                      :class="
                        line.left !== null && line.left < 0
                          ? 'bg-red-500'
                          : 'bg-primary-500'
                      "
                      :style="{
                        width: `${Math.min(100, (line.actual / budgetChartMax) * 100)}%`,
                      }"
                    />
                  </div>
                  <span
                    class="w-16 text-right tabular-nums"
                    :class="
                      line.left !== null && line.left < 0
                        ? 'font-medium text-red-600 dark:text-red-400'
                        : 'text-gray-500'
                    "
                  >
                    {{ line.actual.toFixed(2) }}
                  </span>
                </div>
              </div>
            </div>
            <div class="flex items-center gap-4 pt-1 text-xs text-gray-500">
              <span class="flex items-center gap-1">
                <span class="inline-block size-2 rounded-full bg-sky-500" /> Budget
              </span>
              <span class="flex items-center gap-1">
                <span class="inline-block size-2 rounded-full bg-primary-500" /> Net
                actual
              </span>
              <span class="flex items-center gap-1">
                <span class="inline-block size-2 rounded-full bg-red-500" /> Over budget
              </span>
            </div>
          </div>

          <div class="mt-4 overflow-x-auto">
            <table
              v-table-standard
              v-if="!budgetError && !budgetsPending"
              class="w-full min-w-[760px] text-left text-sm"
            >
              <thead>
                <tr
                  class="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="py-2 pr-2 font-medium">Category</th>
                  <th class="py-2 pr-2 text-right font-medium">Budget</th>
                  <th class="py-2 pr-2 text-right font-medium">Gross spent</th>
                  <th class="py-2 pr-2 text-right font-medium">Returns</th>
                  <th
                    class="py-2 pr-2 text-right font-medium text-violet-700 dark:text-violet-300"
                  >
                    Net actual
                  </th>
                  <th class="py-2 pr-2 text-right font-medium">Left</th>
                  <th class="py-2 font-medium">Spend</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="line in budgetVariance"
                  :key="line.key"
                  class="border-b border-gray-100 dark:border-gray-800"
                >
                  <td class="py-2 pr-2 font-medium capitalize">{{ line.label }}</td>
                  <td class="py-2 pr-2 text-right tabular-nums">
                    {{ line.budget === null ? '—' : line.budget.toFixed(2) }}
                  </td>
                  <td
                    class="py-2 pr-2 text-right tabular-nums text-rose-700 dark:text-rose-300"
                  >
                    {{ line.grossActual.toFixed(2) }}
                  </td>
                  <td
                    class="py-2 pr-2 text-right tabular-nums text-cyan-700 dark:text-cyan-300"
                  >
                    {{ line.returned > 0 ? `−${line.returned.toFixed(2)}` : '—' }}
                  </td>
                  <td
                    class="py-2 pr-2 text-right font-medium tabular-nums text-violet-700 dark:text-violet-300"
                  >
                    {{ line.actual.toFixed(2) }}
                  </td>
                  <td
                    class="py-2 pr-2 text-right tabular-nums"
                    :class="
                      line.left !== null && line.left < 0
                        ? 'text-red-600 dark:text-red-400'
                        : ''
                    "
                  >
                    {{ line.left === null ? '—' : line.left.toFixed(2) }}
                  </td>
                  <td class="py-2">
                    <div class="flex items-center gap-2">
                      <div
                        class="h-2 min-w-16 flex-1 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
                      >
                        <div
                          class="h-full rounded-full"
                          :class="
                            line.left !== null && line.left < 0
                              ? 'bg-red-500'
                              : 'bg-primary-500'
                          "
                          :style="{ width: `${line.pct}%` }"
                        />
                      </div>
                      <UButton
                        v-if="line.lineId && canRecordExpenses"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-pencil"
                        :aria-label="`Edit budget line for ${line.label}`"
                        title="Edit this budget line"
                        @click="openBudgetEdit(line.lineId)"
                      />
                      <UButton
                        v-if="line.lineId"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-trash-2"
                        :loading="budgetDeleting === line.lineId"
                        :aria-label="`Remove budget line for ${line.label}`"
                        title="Remove this budget line"
                        @click="removeBudgetLine(line.lineId)"
                      />
                    </div>
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr class="border-t-2 border-gray-300 font-semibold dark:border-gray-700">
                  <td class="py-2 pr-2">Total</td>
                  <td class="py-2 pr-2 text-right tabular-nums">
                    {{ budgetTotals.planned.toFixed(2) }}
                  </td>
                  <td
                    class="py-2 pr-2 text-right tabular-nums text-rose-700 dark:text-rose-300"
                  >
                    {{ budgetTotals.grossActual.toFixed(2) }}
                  </td>
                  <td
                    class="py-2 pr-2 text-right tabular-nums text-cyan-700 dark:text-cyan-300"
                  >
                    {{
                      budgetTotals.returned > 0
                        ? `−${budgetTotals.returned.toFixed(2)}`
                        : '—'
                    }}
                  </td>
                  <td
                    class="py-2 pr-2 text-right tabular-nums text-violet-700 dark:text-violet-300"
                  >
                    {{ budgetTotals.actual.toFixed(2) }}
                  </td>
                  <td
                    class="py-2 pr-2 text-right tabular-nums"
                    :class="
                      budgetTotals.left < 0
                        ? 'text-red-600 dark:text-red-400'
                        : 'text-green-600'
                    "
                  >
                    {{ budgetTotals.left.toFixed(2) }}
                  </td>
                  <td class="py-2">
                    <div
                      class="h-2 min-w-16 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
                    >
                      <div
                        class="h-full rounded-full"
                        :class="budgetTotals.left < 0 ? 'bg-red-500' : 'bg-primary-500'"
                        :style="{ width: `${Math.min(100, budgetTotals.pct)}%` }"
                      />
                    </div>
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <p
            v-if="budgetTotals.actual > budgetTotals.planned && budgetTotals.planned > 0"
            class="mt-2 text-xs font-medium text-red-600 dark:text-red-400"
          >
            Spending is over the planned total by
            {{ (budgetTotals.actual - budgetTotals.planned).toFixed(2) }}.
          </p>
        </UCard>

        <UModal
          :dismissible="false"
          v-if="canRecordExpenses"
          v-model:open="showBudgetForm"
          title="Record a budget line"
        >
          <template #body>
            <div class="mt-2 grid gap-2 sm:grid-cols-3">
              <UFormField label="Category" :error="budgetFieldErrors.category_key">
                <USelect
                  v-model="budgetForm.category_key"
                  :items="expenseCategoryOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Planned amount" :error="budgetFieldErrors.amount">
                <UInput
                  v-model="budgetForm.amount"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Notes" :error="budgetFieldErrors.notes">
                <UInput v-model="budgetForm.notes" class="w-full" />
              </UFormField>
            </div>
            <div class="mt-2 flex justify-end">
              <UButton
                size="sm"
                label="Record budget"
                :loading="budgetSaving"
                @click="submitBudget()"
              />
            </div>
          </template>
        </UModal>

        <UModal
          :dismissible="false"
          v-if="canRecordExpenses"
          v-model:open="showBudgetEditForm"
          title="Edit budget line"
        >
          <template #body>
            <p v-if="budgetEditError" class="mt-1 text-xs text-red-600 dark:text-red-400">
              {{ budgetEditError }}
            </p>
            <div class="mt-2 grid gap-2 sm:grid-cols-3">
              <UFormField label="Category" :error="budgetEditFieldErrors.category_key">
                <USelect
                  v-model="budgetEditForm.category_key"
                  :items="expenseCategoryOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Planned amount" :error="budgetEditFieldErrors.amount">
                <UInput
                  v-model="budgetEditForm.amount"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Notes" :error="budgetEditFieldErrors.notes">
                <UInput v-model="budgetEditForm.notes" class="w-full" />
              </UFormField>
            </div>
            <div class="mt-3 flex justify-end gap-2">
              <UButton
                color="neutral"
                variant="ghost"
                label="Cancel"
                @click="showBudgetEditForm = false"
              />
              <UButton
                size="sm"
                label="Save budget line"
                :loading="budgetEditSaving"
                @click="submitBudgetEdit()"
              />
            </div>
          </template>
        </UModal>

        <UModal
          :dismissible="false"
          v-if="canManageCategories"
          v-model:open="showCategoryForm"
          title="Add a spend category"
        >
          <template #body>
            <p v-if="categoryError" class="mt-1 text-xs text-red-600 dark:text-red-400">
              {{ categoryError }}
            </p>
            <div class="mt-2 grid gap-2 sm:grid-cols-3">
              <UFormField label="Key (lowercase, no spaces)">
                <UInput
                  v-model="newCategory.key"
                  placeholder="e.g. sound"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Label">
                <UInput
                  v-model="newCategory.label"
                  placeholder="e.g. Sound"
                  class="w-full"
                />
              </UFormField>
              <div class="flex items-end justify-end">
                <UButton
                  size="sm"
                  variant="outline"
                  label="Add category"
                  :loading="categorySaving"
                  @click="submitCategory()"
                />
              </div>
            </div>

            <div class="mt-4 border-t border-gray-200 pt-3 dark:border-gray-800">
              <h4 class="text-sm font-semibold">Existing categories</h4>
              <p class="mt-1 text-xs text-gray-500">
                Rename, reorder or retire a category. Retired categories leave the forms
                but stay on existing records.
              </p>
              <p
                v-if="categoryRowError"
                class="mt-1 text-xs text-red-600 dark:text-red-400"
              >
                {{ categoryRowError }}
              </p>
              <div
                v-if="categoryAdminPending"
                role="status"
                aria-live="polite"
                aria-label="Loading"
                class="flex justify-center py-3"
              >
                <UIcon
                  name="i-lucide-loader-circle"
                  class="size-5 animate-spin text-gray-400"
                />
              </div>
              <div v-else class="mt-2 space-y-2">
                <div
                  v-for="row in categoryAdminRows"
                  :key="row.key"
                  class="grid grid-cols-[6rem_1fr_4.5rem_4.5rem_auto] items-center gap-2"
                >
                  <code class="truncate text-xs text-gray-500">{{ row.key }}</code>
                  <UInput
                    v-model="categoryRowEdits[row.key]!.label"
                    size="xs"
                    class="w-full"
                    :aria-label="`Label for ${row.key}`"
                  />
                  <UInput
                    v-model="categoryRowEdits[row.key]!.sort"
                    size="xs"
                    type="number"
                    :aria-label="`Sort order for ${row.key}`"
                  />
                  <UCheckbox v-model="categoryRowEdits[row.key]!.active" label="Active" />
                  <UButton
                    size="xs"
                    label="Save"
                    :loading="categoryRowSaving === row.key"
                    @click="saveCategoryRow(row.key)"
                  />
                </div>
              </div>
            </div>
          </template>
        </UModal>

        <UModal
          :dismissible="false"
          v-if="canRecordExpenses"
          v-model:open="showAllocationForm"
          title="Release funds to a team leader"
        >
          <template #body>
            <p v-if="allocationError" class="text-xs text-red-600 dark:text-red-400">
              {{ allocationError }}
            </p>
            <div class="mt-2 grid gap-3 sm:grid-cols-2">
              <UFormField
                label="Team leader name"
                required
                :error="allocationFieldErrors.holder_label"
              >
                <UInput
                  v-model="allocationForm.holder_label"
                  placeholder="e.g. Blessing E."
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Evidence (transfer receipt, optional)"
                :error="allocationFieldErrors.attachment_id"
              >
                <UInput
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  class="w-full"
                  @change="pickAllocationEvidence($event.target)"
                />
                <p v-if="allocationEvidenceName" class="mt-1 text-xs text-gray-500">
                  Attached: {{ allocationEvidenceName }}
                </p>
              </UFormField>
              <UFormField label="Amount released" :error="allocationFieldErrors.amount">
                <UInput
                  v-model="allocationForm.amount"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Currency" :error="allocationFieldErrors.currency">
                <USelect
                  v-model="allocationForm.currency"
                  :items="currencyOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Purpose" required :error="allocationFieldErrors.purpose">
                <UInput
                  v-model="allocationForm.purpose"
                  placeholder="e.g. Feeding batch for teens"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Date released"
                :error="allocationFieldErrors.allocated_on"
              >
                <UInput
                  v-model="allocationForm.allocated_on"
                  type="date"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Reference" :error="allocationFieldErrors.reference">
                <UInput v-model="allocationForm.reference" class="w-full" />
              </UFormField>
              <UFormField
                label="Transaction by (person)"
                :error="allocationFieldErrors.transaction_by_name"
              >
                <UInput
                  v-model="allocationForm.transaction_by_name"
                  placeholder="Leave blank to use your name"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Notes" :error="allocationFieldErrors.notes">
                <UInput v-model="allocationForm.notes" class="w-full" />
              </UFormField>
            </div>
            <div class="mt-3 flex justify-end gap-2">
              <UButton
                color="neutral"
                variant="ghost"
                label="Cancel"
                @click="showAllocationForm = false"
              />
              <UButton
                size="sm"
                label="Release funds"
                icon="i-lucide-hand"
                :loading="savingAllocation"
                @click="submitAllocation()"
              />
            </div>
          </template>
        </UModal>

        <div
          v-if="expensesPending"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="flex justify-center py-10"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>
        <UAlert
          v-else-if="expensesError"
          color="error"
          variant="subtle"
          title="Could not load expenses"
          :description="expensesError"
        />
        <EmptyState
          v-else-if="filteredExpenses.length === 0"
          title="No expenses recorded"
          description="Spend recorded against this programme will appear here."
        />
        <UCard v-else>
          <div class="overflow-x-auto">
            <table
              v-table-standard
              class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
            >
              <thead>
                <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-3 py-2 font-medium">Date</th>
                  <th class="px-3 py-2 font-medium">Group</th>
                  <th class="px-3 py-2 font-medium">Funded by</th>
                  <th class="px-3 py-2 font-medium">Amount</th>
                  <th class="px-3 py-2 font-medium">Transaction by</th>
                  <th class="px-3 py-2 font-medium">Notes</th>
                  <th class="px-3 py-2 font-medium">Receipt</th>
                  <th v-if="canRecordExpenses" class="px-3 py-2 font-medium">
                    <span class="sr-only">Edit</span>
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="row in filteredExpenses" :key="row.id">
                  <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                    {{ formatDay(row.spent_on) }}
                  </td>
                  <td class="px-3 py-3 font-medium capitalize">
                    {{ expenseCategoryLabel(row) }}
                  </td>
                  <td class="px-3 py-3 text-xs text-gray-600 dark:text-gray-300">
                    {{ expenseFundingLabel(row) }}
                  </td>
                  <td class="px-3 py-3 tabular-nums">
                    {{ formatExpenseAmount(row) }}
                  </td>
                  <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                    {{ row.transaction_by_name || row.recorded_by_name || '—' }}
                  </td>
                  <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                    {{ row.notes || '—' }}
                  </td>
                  <td class="px-3 py-3">
                    <div class="flex flex-col items-start gap-1">
                      <UButton
                        v-if="row.receipt"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-receipt"
                        label="View"
                        :to="`/api/events/${id}/expenses/receipt?file=${row.receipt}`"
                        target="_blank"
                        rel="noopener"
                      />
                      <label
                        v-if="canRecordExpenses"
                        class="cursor-pointer text-xs text-primary hover:underline"
                      >
                        {{ row.receipt ? 'Replace receipt' : 'Attach receipt' }}
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.webp"
                          class="hidden"
                          @change="replaceExpenseReceipt(row, $event.target)"
                        />
                      </label>
                    </div>
                  </td>
                  <td v-if="canRecordExpenses" class="px-3 py-3 text-right">
                    <UButton
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-pencil"
                      title="Edit expense"
                      :aria-label="`Edit expense group and person for ${expenseCategoryLabel(row)}`"
                      @click="openExpenseEdit(row)"
                    />
                  </td>
                </tr>
                <tr class="font-medium">
                  <td class="px-3 py-2">Gross expenses total</td>
                  <td class="px-3 py-2" />
                  <td class="px-3 py-2" />
                  <td class="px-3 py-2 tabular-nums">
                    {{
                      expenseAmountVisible
                        ? `${formatMoney(expenseTotal)} ${event.currency ?? ''}`.trim()
                        : '—'
                    }}
                  </td>
                  <td class="px-3 py-2" />
                  <td class="px-3 py-2" />
                  <td class="px-3 py-2" />
                  <td v-if="canRecordExpenses" class="px-3 py-2" />
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-2 text-xs text-gray-500">
            Gross expenses total is the sum of recorded spend. Departmental returns and
            net actual are shown in Money overview and Budget vs actual.
          </p>
        </UCard>
      </section>

      <!-- SPEAKERS -->
      <!-- AFC-843: booked vs pending at a glance. SpeakerManager owns the
        list/book/move/withdraw cycle; scope is enforced server-side. -->
      <section v-if="tab === 'organisers'" aria-label="Organisers" class="mt-4">
        <OrganisersPanel :event-id="id" :can-manage="canEdit" />
      </section>

      <section v-if="tab === 'speakers'" aria-label="Programme speakers" class="mt-4">
        <SpeakerManager
          :event-id="id"
          :event-slug="event.slug ?? id"
          :can-manage="canManageSpeakers"
        />
      </section>

      <section v-if="tab === 'flyer'" aria-label="Event flyer" class="mt-4">
        <UAlert
          v-if="!canManageFlyer"
          color="warning"
          variant="subtle"
          title="Flyer template not available"
          description="Your role does not hold the event update grant."
        />
        <UCard v-else>
          <template #header>
            <div>
              <h2 class="text-base font-semibold">Flyer template</h2>
              <p class="mt-1 text-sm text-gray-500">
                Set the design, background and text once for this event. Registrants only
                add their photo and name.
              </p>
            </div>
          </template>
          <div class="grid gap-5 lg:grid-cols-2">
            <div class="grid gap-3">
              <UFormField label="Design">
                <USelect v-model="flyer.design" :items="flyerDesigns" class="w-full" />
              </UFormField>
              <UFormField label="Typeface" hint="Fonts the generated flyer is drawn in.">
                <USelect v-model="flyer.fontPreset" :items="flyerFonts" class="w-full" />
              </UFormField>
              <UFormField
                label="Layout"
                hint="Where the photo and details sit on the square flyer."
              >
                <USelect v-model="flyer.layout" :items="flyerLayouts" class="w-full" />
              </UFormField>
              <div
                v-if="flyer.design === 'custom'"
                class="grid gap-3 rounded-xl border border-gray-200 p-3 sm:grid-cols-3 dark:border-gray-700"
              >
                <UFormField label="Background">
                  <input
                    v-model="flyer.backgroundColor"
                    type="color"
                    class="h-9 w-full cursor-pointer rounded border border-gray-200 bg-transparent dark:border-gray-700"
                  />
                </UFormField>
                <UFormField label="Main text">
                  <input
                    v-model="flyer.inkColor"
                    type="color"
                    class="h-9 w-full cursor-pointer rounded border border-gray-200 bg-transparent dark:border-gray-700"
                  />
                </UFormField>
                <UFormField label="Accent">
                  <input
                    v-model="flyer.accentColor"
                    type="color"
                    class="h-9 w-full cursor-pointer rounded border border-gray-200 bg-transparent dark:border-gray-700"
                  />
                </UFormField>
                <p class="text-xs text-gray-500 sm:col-span-3">
                  The accent colours the title, header and registration line. Keep enough
                  contrast between the main text and the background.
                </p>
              </div>
              <UFormField
                label="Background image"
                hint="JPG, PNG or WebP, up to 10 MB. Rendered to 1080×1080."
              >
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  class="w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
                  @change="pickFlyerBackground($event.target)"
                />
                <UButton
                  v-if="flyer.backgroundUrl"
                  class="mt-2"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  label="Remove background"
                  @click="flyer.backgroundUrl = ''"
                />
              </UFormField>
              <UFormField
                label="Header line"
                hint="Sits at the top left, beside the logo."
              >
                <UInput v-model="flyer.headerText" maxlength="120" class="w-full" />
              </UFormField>
              <UFormField
                label="Logo"
                hint="PNG, JPG or WebP, up to 2 MB. Transparent PNG works best."
              >
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  class="w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
                  @change="pickFlyerLogo($event.target)"
                />
                <UButton
                  v-if="flyer.logoUrl"
                  class="mt-2"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  label="Remove logo"
                  @click="flyer.logoUrl = ''"
                />
              </UFormField>
              <div class="grid gap-2 sm:grid-cols-2">
                <UCheckbox
                  v-model="flyer.nameWrap"
                  label="Wrap long names to a second line"
                />
                <UCheckbox v-model="flyer.roleWrap" label="Wrap the role line" />
                <UCheckbox
                  v-model="flyer.showRoleField"
                  label="Show the Role or company field on the public flyer"
                />
                <UCheckbox
                  v-model="flyer.logoBackground"
                  label="White background behind the logo"
                />
              </div>
              <UFormField
                label="Role / company placeholder"
                hint="Shown in the public flyer form. Leave blank to use “Role or company”."
              >
                <UInput v-model="flyer.rolePlaceholder" maxlength="70" class="w-full" />
              </UFormField>
              <UFormField label="Headline">
                <UInput v-model="flyer.headline" maxlength="80" class="w-full" />
              </UFormField>
              <UFormField label="Title">
                <UInput v-model="flyer.title" maxlength="60" class="w-full" />
              </UFormField>
              <UFormField label="Subtitle">
                <UInput v-model="flyer.subtitle" maxlength="140" class="w-full" />
              </UFormField>
              <UFormField label="Footer line 1">
                <UInput v-model="flyer.footer1" maxlength="120" class="w-full" />
              </UFormField>
              <UFormField label="Footer line 2">
                <UInput v-model="flyer.footer2" maxlength="120" class="w-full" />
              </UFormField>
              <UFormField label="Footer line 3">
                <UInput v-model="flyer.footer3" maxlength="120" class="w-full" />
              </UFormField>
              <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                <p
                  class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500"
                >
                  Right-side event details
                </p>
                <div class="grid gap-2 sm:grid-cols-2">
                  <UCheckbox v-model="flyer.showDate" label="Show date" />
                  <UCheckbox v-model="flyer.showLocation" label="Show venue" />
                  <UCheckbox v-model="flyer.showFreeEntry" label="Show free entry" />
                  <UCheckbox v-model="flyer.showInviteLine" label="Show invite line" />
                </div>
                <UFormField v-if="flyer.showDate" label="Date text override" class="mt-2">
                  <UInput
                    v-model="flyer.dateText"
                    maxlength="80"
                    placeholder="Leave blank to use the event date"
                    class="w-full"
                  />
                </UFormField>
                <UFormField
                  v-if="flyer.showLocation"
                  label="Venue text override"
                  class="mt-2"
                >
                  <UInput
                    v-model="flyer.locationText"
                    maxlength="120"
                    placeholder="Leave blank to use the event venue"
                    class="w-full"
                  />
                </UFormField>
                <UFormField
                  v-if="flyer.showFreeEntry"
                  label="Free entry line"
                  class="mt-2"
                >
                  <UInput v-model="flyer.freeText" maxlength="80" class="w-full" />
                </UFormField>
                <UFormField v-if="flyer.showInviteLine" label="Invite line" class="mt-2">
                  <UInput v-model="flyer.inviteText" maxlength="120" class="w-full" />
                </UFormField>
              </div>
              <div class="flex items-center gap-2">
                <UButton label="Save flyer" :loading="flyerSaving" @click="saveFlyer()" />
                <span v-if="flyerNotice" class="text-sm text-green-600">{{
                  flyerNotice
                }}</span>
              </div>
              <UAlert
                v-if="flyerError"
                color="error"
                variant="subtle"
                :description="flyerError"
              />
            </div>
            <div>
              <p class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
                Preview
              </p>
              <div
                class="relative mx-auto aspect-square w-full max-w-sm overflow-hidden rounded-xl border border-gray-200"
                :style="{
                  backgroundColor: flyerPreview.bg,
                  color: flyerPreview.ink,
                  fontFamily:
                    flyer.fontPreset === 'editorial'
                      ? 'Fraunces, Georgia, serif'
                      : 'Figtree, system-ui, sans-serif',
                }"
              >
                <img
                  v-if="flyer.backgroundUrl"
                  :src="flyer.backgroundUrl"
                  alt=""
                  class="absolute inset-0 h-full w-full object-cover opacity-80"
                />
                <div
                  class="relative flex h-full flex-col p-4"
                  :class="flyer.layout === 'centred' ? 'text-center' : ''"
                >
                  <div class="flex items-start justify-between gap-2">
                    <p
                      class="text-[10px] font-semibold uppercase tracking-wide"
                      :style="{ color: flyerPreview.accent }"
                    >
                      {{ flyer.headerText }}
                    </p>
                    <img
                      v-if="flyer.logoUrl"
                      :src="flyer.logoUrl"
                      alt=""
                      class="h-8 w-auto max-w-24 shrink-0 object-contain"
                    />
                  </div>
                  <p
                    class="mt-2 text-lg font-semibold"
                    :style="{
                      fontFamily:
                        flyer.fontPreset === 'modern'
                          ? 'Figtree, system-ui, sans-serif'
                          : 'Fraunces, Georgia, serif',
                    }"
                  >
                    {{ flyer.headline }}
                  </p>
                  <p
                    class="text-2xl font-bold"
                    :style="{
                      color: flyerPreview.accent,
                      fontFamily:
                        flyer.fontPreset === 'modern'
                          ? 'Figtree, system-ui, sans-serif'
                          : 'Fraunces, Georgia, serif',
                    }"
                  >
                    {{ flyer.title }}
                  </p>
                  <p class="mt-1 text-xs" :style="{ color: flyerPreview.muted }">
                    {{ flyer.subtitle }}
                  </p>
                  <div class="mt-2 space-y-0.5 text-[10px]">
                    <p v-if="flyer.showDate" class="line-clamp-2 break-words">
                      {{ flyer.dateText || formatDay(event.start_at) }}
                    </p>
                    <p
                      v-if="flyer.showLocation"
                      class="line-clamp-2 break-words"
                      :style="{ color: flyerPreview.muted }"
                    >
                      {{
                        flyer.locationText || event.location || 'Venue to be confirmed'
                      }}
                    </p>
                    <p
                      v-if="flyer.showFreeEntry"
                      class="line-clamp-2 break-words"
                      :style="{ color: flyerPreview.accent }"
                    >
                      {{ flyer.freeText || 'Free entry' }}
                    </p>
                    <p
                      v-if="flyer.showInviteLine"
                      class="line-clamp-2 break-words"
                      :style="{ color: flyerPreview.muted }"
                    >
                      {{ flyer.inviteText || 'Come and bring a friend.' }}
                    </p>
                  </div>
                  <div class="mt-auto space-y-1">
                    <p class="text-xs">{{ flyer.footer1 }}</p>
                    <p
                      class="text-xs font-semibold"
                      :style="{ color: flyerPreview.accent }"
                    >
                      {{ flyer.footer2 }}
                    </p>
                    <p class="text-[10px]" :style="{ color: flyerPreview.muted }">
                      {{ flyer.footer3 }}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </UCard>
      </section>

      <!-- Modals (unchanged) -->
      <UModal
        :dismissible="false"
        v-model:open="showDeleteEvent"
        title="Delete event"
        :description="`This removes ${event.title} permanently. Events with registrations, money, feedback, blessings, check-ins or session summaries cannot be deleted — cancel those instead.`"
      >
        <template #body>
          <div class="space-y-4">
            <UAlert
              v-if="deleteEventError"
              color="error"
              variant="subtle"
              :description="deleteEventError"
            />
            <UFormField :label="`Type “${event.title}” to confirm`">
              <UInput v-model="deleteConfirmText" class="w-full" autocomplete="off" />
            </UFormField>
            <p class="text-xs text-gray-500">
              This cannot be undone. The schedule and budget lines created for this event
              are removed with it.
            </p>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Keep event"
              @click="showDeleteEvent = false"
            />
            <UButton
              color="error"
              label="Delete permanently"
              :loading="deletingEvent"
              :disabled="deleteConfirmText.trim() !== String(event.title).trim()"
              @click="deleteEvent()"
            />
          </div>
        </template>
      </UModal>

      <RegistrationManageModal
        v-model:open="showManageOpen"
        :registration="managingRegistration"
        :currency="event.currency"
        :payments-enabled="event.payments_enabled"
        @saved="afterRegistrationSaved()"
      />
      <RegistrationCreateModal
        v-model:open="showWalkinForm"
        :event-id="event.id"
        :branches="branches.data.value ?? []"
        :event-branch="event.branch"
        :medical-visible="medicalVisible"
        :can-check-in="canUpdateRegistrations"
        :is-residential="Boolean(event.is_residential)"
        @saved="afterRegistrationSaved($event)"
      />
      <RegistrationGroupModal
        v-model:open="showGroupForm"
        :event-id="event.id"
        :branches="branches.data.value ?? []"
        :event-branch="event.branch"
        :registered-person-ids="registeredPersonIds"
        @saved="afterRegistrationSaved()"
      />
      <EventCommsModal
        v-model:open="showComms"
        :event-id="event.id"
        :event-title="event.title"
        :registrations="event.registrations"
        :selected-ids="selectedRegistrationIds"
        @sent="afterRegistrationSaved()"
      />
      <EventInviteGapsModal
        v-model:open="showInviteGaps"
        :event-id="event.id"
        :event-title="event.title"
        @sent="afterRegistrationSaved()"
      />
      <RegistrationSendModal
        v-model:open="showSendOpen"
        :registration="sendingRegistration"
      />
      <EventFormModal
        v-model:open="showEdit"
        :event="event"
        :branches="branches.data.value ?? []"
        @saved="refresh()"
      />
      <UModal
        :dismissible="false"
        v-model:open="showExpenseForm"
        title="Record expense"
        description="Spend against this programme. The branch and zone are copied from the programme — never typed here."
      >
        <template #body>
          <form class="space-y-4" novalidate @submit.prevent="submitExpense()">
            <UAlert
              v-if="expenseError"
              color="error"
              variant="subtle"
              :description="expenseError"
            />
            <UFormField label="Category" required :error="expenseFieldErrors.category">
              <USelect
                v-model="expenseForm.category"
                :items="expenseCategoryOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-if="expenseForm.category === 'other'"
              label="Describe the expense"
              required
              :error="expenseFieldErrors.category_other_label"
            >
              <UInput v-model="expenseForm.category_other_label" class="w-full" />
            </UFormField>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField
                label="Funded by"
                required
                :error="expenseFieldErrors.funding_source"
              >
                <USelect
                  v-model="expenseForm.funding_source"
                  :items="expenseFundingOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Currency" :error="expenseFieldErrors.currency">
                <USelect
                  v-model="expenseForm.currency"
                  :items="currencyOptions"
                  class="w-full"
                />
              </UFormField>
            </div>
            <UFormField
              label="Drawn from allocation (optional)"
              hint="Team-leader funds released below — the spend cannot exceed what is left."
              :error="expenseFieldErrors.allocation_id"
            >
              <USelect
                v-model="expenseForm.allocation_id"
                :items="allocationOptions"
                class="w-full"
              />
            </UFormField>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Amount" required :error="expenseFieldErrors.amount">
                <UInput
                  v-model="expenseForm.amount"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Date spent"
                required
                :error="expenseFieldErrors.spent_on"
              >
                <UInput v-model="expenseForm.spent_on" type="date" class="w-full" />
              </UFormField>
            </div>
            <UFormField
              label="Transaction by (person)"
              hint="Leave blank to use your signed-in name."
              :error="expenseFieldErrors.transaction_by_name"
            >
              <UInput
                v-model="expenseForm.transaction_by_name"
                placeholder="Who paid / did this transaction?"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Notes" :error="expenseFieldErrors.notes">
              <UTextarea v-model="expenseForm.notes" class="w-full" :rows="3" />
            </UFormField>
            <UFormField label="Receipt (optional)" :error="expenseFieldErrors.file">
              <div
                class="rounded-xl border-2 border-dashed border-gray-200 p-4 text-center transition hover:border-primary-400 dark:border-gray-700"
                @dragover.prevent
                @drop.prevent="dropExpenseReceipt($event)"
              >
                <input
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp"
                  class="w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
                  @change="pickExpenseReceipt($event.target)"
                />
                <p class="mt-2 text-xs text-gray-500 dark:text-gray-400">
                  Drag a receipt here or choose a file. PDF, JPG, PNG or WebP, up to 10
                  MB.
                </p>
              </div>
              <p
                v-if="expenseReceiptName"
                class="mt-1 text-xs text-gray-500 dark:text-gray-400"
              >
                Attached: {{ expenseReceiptName }}
              </p>
            </UFormField>
            <div class="flex justify-end gap-2">
              <UButton
                color="neutral"
                variant="ghost"
                label="Cancel"
                @click="showExpenseForm = false"
              />
              <UButton type="submit" label="Record expense" :loading="savingExpense" />
            </div>
          </form>
        </template>
      </UModal>
      <UModal
        :dismissible="false"
        v-model:open="showExpenseEditForm"
        title="Edit expense group"
        description="Correct any detail on this expense — group, amount, funding source, allocation, date, person, notes — or replace its receipt in the table."
      >
        <template #body>
          <form class="space-y-4" novalidate @submit.prevent="submitExpenseEdit()">
            <UAlert
              v-if="expenseEditError"
              color="error"
              variant="subtle"
              :description="expenseEditError"
            />
            <UFormField
              label="Expense group (category)"
              required
              :error="expenseEditFieldErrors.category"
            >
              <USelect
                v-model="expenseEditForm.category"
                :items="expenseCategoryOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-if="expenseEditForm.category === 'other'"
              label="Describe the expense"
              required
              :error="expenseEditFieldErrors.category_other_label"
            >
              <UInput v-model="expenseEditForm.category_other_label" class="w-full" />
            </UFormField>
            <div class="grid gap-4 sm:grid-cols-2">
              <UFormField label="Amount" required :error="expenseEditFieldErrors.amount">
                <UInput
                  v-model="expenseEditForm.amount"
                  inputmode="decimal"
                  placeholder="0.00"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Date spent"
                required
                :error="expenseEditFieldErrors.spent_on"
              >
                <UInput v-model="expenseEditForm.spent_on" type="date" class="w-full" />
              </UFormField>
              <UFormField label="Currency" :error="expenseEditFieldErrors.currency">
                <USelect
                  v-model="expenseEditForm.currency"
                  :items="currencyOptions"
                  class="w-full"
                />
              </UFormField>
              <UFormField
                label="Funded by"
                required
                :error="expenseEditFieldErrors.funding_source"
              >
                <USelect
                  v-model="expenseEditForm.funding_source"
                  :items="expenseFundingOptions"
                  class="w-full"
                />
              </UFormField>
            </div>
            <UFormField
              label="Drawn from allocation (optional)"
              hint="Team-leader funds released on this event — spend cannot exceed what is left."
              :error="expenseEditFieldErrors.allocation_id"
            >
              <USelect
                v-model="expenseEditForm.allocation_id"
                :items="allocationOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Transaction by (person)"
              hint="Who actually paid / did this transaction?"
              :error="expenseEditFieldErrors.transaction_by_name"
            >
              <UInput
                v-model="expenseEditForm.transaction_by_name"
                placeholder="Person's name"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Notes" :error="expenseEditFieldErrors.notes">
              <UTextarea v-model="expenseEditForm.notes" class="w-full" :rows="3" />
            </UFormField>
            <div class="flex justify-end gap-2">
              <UButton
                color="neutral"
                variant="ghost"
                label="Cancel"
                @click="showExpenseEditForm = false"
              />
              <UButton type="submit" label="Save changes" :loading="savingExpenseEdit" />
            </div>
          </form>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        v-if="canRecordExpenses"
        v-model:open="showIncomeEditForm"
        title="Edit income"
        description="Correct any detail on this income receipt."
      >
        <template #body>
          <p v-if="incomeEditError" class="mt-1 text-xs text-red-600 dark:text-red-400">
            {{ incomeEditError }}
          </p>
          <div class="mt-2 grid gap-3 sm:grid-cols-3">
            <UFormField label="Source" :error="incomeEditFieldErrors.source">
              <USelect
                v-model="incomeEditForm.source"
                :items="expenseFundingOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-if="incomeEditForm.source === 'other'"
              label="Describe the source"
              required
              :error="incomeEditFieldErrors.source_other_label"
            >
              <UInput v-model="incomeEditForm.source_other_label" class="w-full" />
            </UFormField>
            <UFormField label="Amount received" :error="incomeEditFieldErrors.amount">
              <UInput
                v-model="incomeEditForm.amount"
                inputmode="decimal"
                placeholder="0.00"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Currency" :error="incomeEditFieldErrors.currency">
              <USelect
                v-model="incomeEditForm.currency"
                :items="currencyOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Date received" :error="incomeEditFieldErrors.received_on">
              <UInput v-model="incomeEditForm.received_on" type="date" class="w-full" />
            </UFormField>
            <UFormField label="Reference" :error="incomeEditFieldErrors.reference">
              <UInput v-model="incomeEditForm.reference" class="w-full" />
            </UFormField>
            <UFormField
              label="Transaction by (person)"
              :error="incomeEditFieldErrors.transaction_by_name"
            >
              <UInput v-model="incomeEditForm.transaction_by_name" class="w-full" />
            </UFormField>
            <UFormField label="Notes" :error="incomeEditFieldErrors.notes">
              <UInput v-model="incomeEditForm.notes" class="w-full" />
            </UFormField>
            <UFormField
              label="Replace receipt (optional)"
              class="sm:col-span-3"
              :error="incomeEditFieldErrors.receipt || incomeEditFieldErrors.file"
            >
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                class="w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
                aria-label="Replace income receipt"
                @change="pickIncomeEditReceipt($event.target)"
              />
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                PDF, JPG, PNG or WebP, up to 10 MB.
              </p>
              <p
                v-if="incomeEditReceiptName"
                class="mt-1 text-xs text-gray-600 dark:text-gray-300"
              >
                Attached: {{ incomeEditReceiptName }}
              </p>
            </UFormField>
          </div>
          <div class="mt-3 flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showIncomeEditForm = false"
            />
            <UButton
              size="sm"
              label="Save income"
              :loading="savingIncomeEdit"
              @click="submitIncomeEdit()"
            />
          </div>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        v-if="canRecordExpenses"
        v-model:open="showIncomeVoidForm"
        title="Void income"
        description="This removes the income from balances, lists and reports, but keeps an audit record of who voided it, when and why."
      >
        <template #body>
          <p v-if="incomeVoidError" class="mt-1 text-xs text-red-600 dark:text-red-400">
            {{ incomeVoidError }}
          </p>
          <p v-if="voidingIncome" class="mt-1 text-sm text-gray-600 dark:text-gray-300">
            Voiding
            <strong>
              {{
                sourceLabelOf(
                  String(voidingIncome.source),
                  voidingIncome.source_other_label,
                )
              }}
            </strong>
            — {{ formatExpenseAmount(voidingIncome) }} on
            {{ formatDay(voidingIncome.received_on) }}.
          </p>
          <UFormField label="Reason for voiding" required class="mt-3">
            <UTextarea
              v-model="incomeVoidReason"
              class="w-full"
              :rows="3"
              placeholder="e.g. Duplicate entry"
            />
          </UFormField>
          <div class="mt-3 flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showIncomeVoidForm = false"
            />
            <UButton
              color="error"
              size="sm"
              label="Void income"
              :loading="savingIncomeVoid"
              @click="submitIncomeVoid()"
            />
          </div>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        v-if="canRecordExpenses"
        v-model:open="showSettlementEditForm"
        title="Edit excess retirement"
        description="Correct where the excess went, the budget category, amount, date or person."
        :ui="{ content: 'max-w-3xl' }"
      >
        <template #body>
          <p
            v-if="settlementEditError"
            class="mt-1 text-xs text-red-600 dark:text-red-400"
          >
            {{ settlementEditError }}
          </p>
          <div class="mt-2 grid gap-3 sm:grid-cols-3">
            <UFormField label="Retired to" :error="settlementEditFieldErrors.retired_to">
              <USelect
                v-model="settlementEditForm.retired_to"
                :items="settlementDestinationOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Destination (account / office)"
              required
              :error="settlementEditFieldErrors.retired_to_label"
            >
              <UInput v-model="settlementEditForm.retired_to_label" class="w-full" />
            </UFormField>
            <UFormField
              label="Budget category (optional)"
              :error="settlementEditFieldErrors.category_key"
            >
              <USelect
                v-model="settlementEditForm.category_key"
                :items="settlementCategoryOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Amount retired" :error="settlementEditFieldErrors.amount">
              <UInput
                v-model="settlementEditForm.amount"
                inputmode="decimal"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Currency" :error="settlementEditFieldErrors.currency">
              <USelect
                v-model="settlementEditForm.currency"
                :items="currencyOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Date retired"
              :error="settlementEditFieldErrors.retired_on"
            >
              <UInput
                v-model="settlementEditForm.retired_on"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Reference" :error="settlementEditFieldErrors.reference">
              <UInput v-model="settlementEditForm.reference" class="w-full" />
            </UFormField>
            <UFormField
              label="Transaction by (person)"
              :error="settlementEditFieldErrors.transaction_by_name"
            >
              <UInput v-model="settlementEditForm.transaction_by_name" class="w-full" />
            </UFormField>
            <UFormField label="Notes" :error="settlementEditFieldErrors.notes">
              <UInput v-model="settlementEditForm.notes" class="w-full" />
            </UFormField>
          </div>
          <div class="mt-3 flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showSettlementEditForm = false"
            />
            <UButton
              size="sm"
              label="Save retirement"
              :loading="savingSettlementEdit"
              @click="submitSettlementEdit()"
            />
          </div>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        v-if="canRecordExpenses"
        v-model:open="showSettlementDeleteForm"
        title="Delete retired excess"
        description="This removes the retirement from balances, lists and reports, but keeps an audit record of who deleted it, when and why."
        :ui="{ content: 'max-w-2xl' }"
      >
        <template #body>
          <p
            v-if="settlementDeleteError"
            class="mt-1 text-xs text-red-600 dark:text-red-400"
          >
            {{ settlementDeleteError }}
          </p>
          <p
            v-if="deletingSettlement"
            class="mt-1 text-sm text-gray-600 dark:text-gray-300"
          >
            Deleting retirement of
            <strong>{{ formatExpenseAmount(deletingSettlement) }}</strong>
            to <strong>{{ deletingSettlement.retired_to_label }}</strong> on
            {{ formatDay(deletingSettlement.retired_on) }}.
          </p>
          <UFormField label="Reason for deleting" required class="mt-3">
            <UTextarea
              v-model="settlementDeleteReason"
              class="w-full"
              :rows="3"
              placeholder="e.g. Moved to departmental return income"
            />
          </UFormField>
          <div class="mt-3 flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showSettlementDeleteForm = false"
            />
            <UButton
              color="error"
              size="sm"
              label="Delete retirement"
              :loading="savingSettlementDelete"
              @click="submitSettlementDelete()"
            />
          </div>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        v-if="canRecordExpenses"
        v-model:open="showDepartmentalReturnForm"
        title="Record departmental return"
        description="Track excess returned by a department after budgeted spend. This does not change income or excess still to retire; it nets off the selected budget category's spend."
        :ui="{ content: 'max-w-3xl' }"
      >
        <template #body>
          <p
            v-if="departmentalReturnError"
            class="mt-1 text-xs text-red-600 dark:text-red-400"
          >
            {{ departmentalReturnError }}
          </p>
          <div class="mt-2 grid gap-3 sm:grid-cols-3">
            <UFormField
              label="Department"
              required
              :error="departmentalReturnFieldErrors.department_label"
            >
              <UInput
                v-model="departmentalReturnForm.department_label"
                placeholder="e.g. Feeding Department"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Budget category"
              required
              :error="departmentalReturnFieldErrors.category_key"
            >
              <USelect
                v-model="departmentalReturnForm.category_key"
                :items="expenseCategoryOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Amount returned"
              required
              :error="departmentalReturnFieldErrors.amount"
            >
              <UInput
                v-model="departmentalReturnForm.amount"
                inputmode="decimal"
                placeholder="0.00"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Currency" :error="departmentalReturnFieldErrors.currency">
              <USelect
                v-model="departmentalReturnForm.currency"
                :items="currencyOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Date returned"
              :error="departmentalReturnFieldErrors.returned_on"
            >
              <UInput
                v-model="departmentalReturnForm.returned_on"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Reference"
              :error="departmentalReturnFieldErrors.reference"
            >
              <UInput v-model="departmentalReturnForm.reference" class="w-full" />
            </UFormField>
            <UFormField
              label="Transaction by (person)"
              :error="departmentalReturnFieldErrors.transaction_by_name"
            >
              <UInput
                v-model="departmentalReturnForm.transaction_by_name"
                placeholder="Leave blank to use your name"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Notes"
              class="sm:col-span-2"
              :error="departmentalReturnFieldErrors.notes"
            >
              <UInput v-model="departmentalReturnForm.notes" class="w-full" />
            </UFormField>
            <UFormField
              label="Receipt (optional)"
              class="sm:col-span-3"
              :error="
                departmentalReturnFieldErrors.receipt ||
                departmentalReturnFieldErrors.file
              "
            >
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                class="w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
                aria-label="Attach departmental return receipt"
                @change="pickDepartmentalReturnReceipt($event.target)"
              />
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                PDF, JPG, PNG or WebP, up to 10 MB.
              </p>
              <p
                v-if="departmentalReturnReceiptName"
                class="mt-1 flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300"
              >
                Attached: {{ departmentalReturnReceiptName }}
                <button
                  type="button"
                  class="text-red-600 hover:underline"
                  @click="clearDepartmentalReturnReceipt()"
                >
                  Remove
                </button>
              </p>
            </UFormField>
          </div>
          <div class="mt-3 flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showDepartmentalReturnForm = false"
            />
            <UButton
              size="sm"
              label="Record return"
              :loading="savingDepartmentalReturn"
              @click="submitDepartmentalReturn()"
            />
          </div>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        v-if="canRecordExpenses"
        v-model:open="showDepartmentalReturnEditForm"
        title="Edit departmental return"
        description="Correct the department, budget category, amount, date or person."
        :ui="{ content: 'max-w-3xl' }"
      >
        <template #body>
          <p
            v-if="departmentalReturnEditError"
            class="mt-1 text-xs text-red-600 dark:text-red-400"
          >
            {{ departmentalReturnEditError }}
          </p>
          <div class="mt-2 grid gap-3 sm:grid-cols-3">
            <UFormField
              label="Department"
              required
              :error="departmentalReturnEditFieldErrors.department_label"
            >
              <UInput
                v-model="departmentalReturnEditForm.department_label"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Budget category"
              required
              :error="departmentalReturnEditFieldErrors.category_key"
            >
              <USelect
                v-model="departmentalReturnEditForm.category_key"
                :items="expenseCategoryOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Amount returned"
              required
              :error="departmentalReturnEditFieldErrors.amount"
            >
              <UInput
                v-model="departmentalReturnEditForm.amount"
                inputmode="decimal"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Currency"
              :error="departmentalReturnEditFieldErrors.currency"
            >
              <USelect
                v-model="departmentalReturnEditForm.currency"
                :items="currencyOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Date returned"
              :error="departmentalReturnEditFieldErrors.returned_on"
            >
              <UInput
                v-model="departmentalReturnEditForm.returned_on"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Reference"
              :error="departmentalReturnEditFieldErrors.reference"
            >
              <UInput v-model="departmentalReturnEditForm.reference" class="w-full" />
            </UFormField>
            <UFormField
              label="Transaction by (person)"
              :error="departmentalReturnEditFieldErrors.transaction_by_name"
            >
              <UInput
                v-model="departmentalReturnEditForm.transaction_by_name"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Notes"
              class="sm:col-span-2"
              :error="departmentalReturnEditFieldErrors.notes"
            >
              <UInput v-model="departmentalReturnEditForm.notes" class="w-full" />
            </UFormField>
            <UFormField
              label="Replace receipt (optional)"
              class="sm:col-span-3"
              :error="
                departmentalReturnEditFieldErrors.receipt ||
                departmentalReturnEditFieldErrors.file
              "
            >
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                class="w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
                aria-label="Replace departmental return receipt"
                @change="pickDepartmentalReturnEditReceipt($event.target)"
              />
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                PDF, JPG, PNG or WebP, up to 10 MB.
              </p>
              <p
                v-if="departmentalReturnEditReceiptName"
                class="mt-1 text-xs text-gray-600 dark:text-gray-300"
              >
                Attached: {{ departmentalReturnEditReceiptName }}
              </p>
            </UFormField>
          </div>
          <div class="mt-3 flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showDepartmentalReturnEditForm = false"
            />
            <UButton
              size="sm"
              label="Save return"
              :loading="savingDepartmentalReturnEdit"
              @click="submitDepartmentalReturnEdit()"
            />
          </div>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        v-if="canRecordExpenses"
        v-model:open="showDepartmentalReturnDeleteForm"
        title="Delete departmental return"
        description="This removes the return from lists, reports and category netting, but keeps an audit record of who deleted it, when and why."
        :ui="{ content: 'max-w-2xl' }"
      >
        <template #body>
          <p
            v-if="departmentalReturnDeleteError"
            class="mt-1 text-xs text-red-600 dark:text-red-400"
          >
            {{ departmentalReturnDeleteError }}
          </p>
          <p
            v-if="deletingDepartmentalReturn"
            class="mt-1 text-sm text-gray-600 dark:text-gray-300"
          >
            Deleting return of
            <strong>{{ formatExpenseAmount(deletingDepartmentalReturn) }}</strong>
            from <strong>{{ deletingDepartmentalReturn.department_label }}</strong> on
            {{ formatDay(deletingDepartmentalReturn.returned_on) }}.
          </p>
          <UFormField label="Reason for deleting" required class="mt-3">
            <UTextarea
              v-model="departmentalReturnDeleteReason"
              class="w-full"
              :rows="3"
              placeholder="e.g. Duplicate entry"
            />
          </UFormField>
          <div class="mt-3 flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showDepartmentalReturnDeleteForm = false"
            />
            <UButton
              color="error"
              size="sm"
              label="Delete return"
              :loading="savingDepartmentalReturnDelete"
              @click="submitDepartmentalReturnDelete()"
            />
          </div>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        v-if="canRecordExpenses"
        v-model:open="showAllocationEditForm"
        title="Edit released funds"
        description="Correct the team leader, amount, purpose, date, evidence or transaction person."
      >
        <template #body>
          <p v-if="allocationEditError" class="text-xs text-red-600 dark:text-red-400">
            {{ allocationEditError }}
          </p>
          <div class="mt-2 grid gap-3 sm:grid-cols-2">
            <UFormField
              label="Team leader name"
              required
              :error="allocationEditFieldErrors.holder_label"
            >
              <UInput v-model="allocationEditForm.holder_label" class="w-full" />
            </UFormField>
            <UFormField label="Amount released" :error="allocationEditFieldErrors.amount">
              <UInput
                v-model="allocationEditForm.amount"
                inputmode="decimal"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Currency" :error="allocationEditFieldErrors.currency">
              <USelect
                v-model="allocationEditForm.currency"
                :items="currencyOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Date released"
              :error="allocationEditFieldErrors.allocated_on"
            >
              <UInput
                v-model="allocationEditForm.allocated_on"
                type="date"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Purpose"
              required
              :error="allocationEditFieldErrors.purpose"
            >
              <UInput v-model="allocationEditForm.purpose" class="w-full" />
            </UFormField>
            <UFormField label="Reference" :error="allocationEditFieldErrors.reference">
              <UInput v-model="allocationEditForm.reference" class="w-full" />
            </UFormField>
            <UFormField
              label="Transaction by (person)"
              :error="allocationEditFieldErrors.transaction_by_name"
            >
              <UInput v-model="allocationEditForm.transaction_by_name" class="w-full" />
            </UFormField>
            <UFormField label="Notes" :error="allocationEditFieldErrors.notes">
              <UInput v-model="allocationEditForm.notes" class="w-full" />
            </UFormField>
            <UFormField
              label="Replace evidence (optional)"
              :error="allocationEditFieldErrors.attachment_id"
            >
              <UInput
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                class="w-full"
                @change="pickAllocationEditEvidence($event.target)"
              />
              <p v-if="allocationEditEvidenceName" class="mt-1 text-xs text-gray-500">
                Attached: {{ allocationEditEvidenceName }}
              </p>
              <UCheckbox
                v-if="existingAllocationEvidence && !allocationEditEvidenceName"
                v-model="removeAllocationEvidence"
                class="mt-2"
                label="Remove attached evidence"
              />
            </UFormField>
          </div>
          <div class="mt-3 flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showAllocationEditForm = false"
            />
            <UButton
              size="sm"
              label="Save released funds"
              :loading="savingAllocationEdit"
              @click="submitAllocationEdit()"
            />
          </div>
        </template>
      </UModal>
      <BlessingFormModal
        v-model:open="showBlessingForm"
        :branches="branches.data.value ?? []"
        :preset="{
          event: event.id,
          branch: event.branch,
          service_date: event.start_at.slice(0, 10),
        }"
        @saved="refresh()"
      />
    </template>
  </div>
</template>

<style scoped>
.markdown-body :deep(h1),
.markdown-body :deep(h2),
.markdown-body :deep(h3) {
  font-weight: 700;
  margin: 0.75rem 0 0.375rem;
}
.markdown-body :deep(h1) {
  font-size: 1.25rem;
}
.markdown-body :deep(h2) {
  font-size: 1.125rem;
}
.markdown-body :deep(h3) {
  font-size: 1rem;
}
.markdown-body :deep(p) {
  margin: 0.375rem 0;
}
.markdown-body :deep(ul),
.markdown-body :deep(ol) {
  margin: 0.375rem 0 0.375rem 1.25rem;
}
.markdown-body :deep(ul) {
  list-style: disc;
}
.markdown-body :deep(ol) {
  list-style: decimal;
}
.markdown-body :deep(blockquote) {
  border-left: 3px solid var(--ui-border-accented);
  padding-left: 0.75rem;
  color: var(--ui-text-muted);
  margin: 0.5rem 0;
}
.markdown-body :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 0.5rem 0;
  font-size: 0.875rem;
}
.markdown-body :deep(th),
.markdown-body :deep(td) {
  border: 1px solid var(--ui-border);
  padding: 0.375rem 0.625rem;
  text-align: left;
}
.markdown-body :deep(th) {
  font-weight: 600;
}
</style>
