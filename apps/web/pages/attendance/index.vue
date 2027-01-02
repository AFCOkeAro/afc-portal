<script setup lang="ts">
import {
  ATTENDANCE_SPECIAL_PROGRAMS,
  ATTENDANCE_SPECIAL_PROGRAM_LABELS,
  COLLECTIONS,
} from '@afc/shared'
import type { AttendanceSessionRow, BranchSummary, Paginated } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import { formatInt } from '~/utils/format'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const router = useRouter()
/**
 * Combined attendance register (AFC-831 + Dec 2026): the split-contract
 * report and the session list on one page; /attendance/report redirects in.
 */
type ReportTab =
  'attendance' | 'programmes' | 'special_tracking' | 'tracking' | 'services' | 'newcomers'
const reportTabs: Array<{ id: ReportTab; label: string; icon: string }> = [
  { id: 'attendance', label: 'Worship report', icon: 'i-lucide-chart-column' },
  {
    id: 'programmes',
    label: 'Special programmes report',
    icon: 'i-lucide-calendar-heart',
  },
  {
    id: 'special_tracking',
    label: 'Special programmes tracking',
    icon: 'i-lucide-calendar-check',
  },
  { id: 'tracking', label: 'Tracking dashboard', icon: 'i-lucide-activity' },
  { id: 'services', label: 'Services list', icon: 'i-lucide-list' },
  { id: 'newcomers', label: 'Newcomers', icon: 'i-lucide-user-plus' },
]
const rawTab = typeof route.query.tab === 'string' ? route.query.tab : ''
const reportTab = ref<ReportTab>(
  reportTabs.some((entry) => entry.id === rawTab) ? (rawTab as ReportTab) : 'attendance',
)
function selectReportTab(next: ReportTab): void {
  reportTab.value = next
  void router.replace({ query: { ...route.query, tab: next } })
}
watch(
  () => route.query.tab,
  (next: unknown) => {
    const value = typeof next === 'string' ? next : ''
    if (reportTabs.some((entry) => entry.id === value)) {
      reportTab.value = value as ReportTab
    }
  },
)
const recordLink = computed(() => {
  const params = new URLSearchParams({ kind: 'sunday', capture: '1', locked: '1' })
  if (branch.value !== 'all') params.set('branch', branch.value)
  return `/attendance/weekly?${params.toString()}`
})
const searchInput = ref('')
const search = ref('')
const type = ref(queryParam('session_type') ?? 'all')
const specialProgram = ref(queryParam('special_program') ?? 'all')
const includeEvent = ref(queryParam('include_event') === '1')
/** Drill-down contract: dashboard/branch pages link here with ?branch=. */
function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}
const branch = ref(queryParam('branch') ?? 'all')
const zoneId = ref(queryParam('zone') ?? '')
const areaId = ref(queryParam('area') ?? '')
const dateFrom = ref(queryParam('date_from') ?? '')
const dateTo = ref(queryParam('date_to') ?? '')
const page = ref(1)
const limit = 25

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (value: string) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = value.trim()
  }, 300)
})

watch([type, specialProgram, branch, search, zoneId, areaId, dateFrom, dateTo], () => {
  page.value = 1
})

let sessionCascadeLock = false
function withSessionCascadeLock(fn: () => void): void {
  sessionCascadeLock = true
  fn()
  void nextTick(() => {
    sessionCascadeLock = false
  })
}
watch(areaId, (next: string, prev: string) => {
  if (sessionCascadeLock || next === prev) return
  withSessionCascadeLock(() => {
    zoneId.value = ''
    branch.value = 'all'
  })
})
watch(zoneId, (next: string, prev: string) => {
  if (sessionCascadeLock || next === prev) return
  withSessionCascadeLock(() => {
    branch.value = 'all'
  })
})

/** Same-page strip navigation (AFC-588): query-only link, sync the filter. */
watch(
  () => route.query,
  (next: typeof route.query) => {
    const typeNext = typeof next.session_type === 'string' ? next.session_type : null
    type.value = typeNext ?? 'all'
    const programNext =
      typeof next.special_program === 'string' ? next.special_program : null
    specialProgram.value = programNext ?? 'all'
    includeEvent.value =
      typeof next.include_event === 'string' && next.include_event === '1'
  },
)

const query = computed(() => ({
  page: page.value,
  limit,
  ...(search.value ? { search: search.value } : {}),
  ...(type.value !== 'all' ? { session_type: type.value } : {}),
  ...(specialProgram.value !== 'all' ? { special_program: specialProgram.value } : {}),
  ...(includeEvent.value ? { include_event: '1' } : {}),
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
  ...(zoneId.value ? { zone: zoneId.value } : {}),
  ...(areaId.value ? { area: areaId.value } : {}),
  ...(dateFrom.value ? { date_from: dateFrom.value } : {}),
  ...(dateTo.value ? { date_to: dateTo.value } : {}),
}))

const { data, pending, error } = await useAsyncData(
  'attendance-list',
  () =>
    api.get<Paginated<AttendanceSessionRow>>('/api/attendance', { query: query.value }),
  { watch: [query] },
)

const branches = await useAsyncData('attendance-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)
const zones = await useAsyncData('service-attendance-zones', () =>
  api.get<Array<{ id: string; name: string }>>('/api/zones'),
)
const areas = await useAsyncData('attendance-sessions-areas', () =>
  api.get<Array<{ id: string; name: string }>>('/api/areas'),
)
const zoneOptions = computed(() => [
  { label: 'All zones', value: '' },
  ...(zones.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])
const areaOptions = computed(() => [
  { label: 'All areas', value: '' },
  ...(areas.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const showSessionFilters = ref(
  type.value !== 'all' ||
    specialProgram.value !== 'all' ||
    branch.value !== 'all' ||
    Boolean(zoneId.value || areaId.value),
)
const activeSessionFilterCount = computed(
  () =>
    (type.value !== 'all' ? 1 : 0) +
    (specialProgram.value !== 'all' ? 1 : 0) +
    (branch.value !== 'all' ? 1 : 0) +
    (zoneId.value ? 1 : 0) +
    (areaId.value ? 1 : 0) +
    (search.value ? 1 : 0),
)

function programTypeLabel(row: AttendanceSessionRow): string {
  if (row.special_program) {
    return ATTENDANCE_SPECIAL_PROGRAM_LABELS[row.special_program] ?? row.special_program
  }
  return row.program_type ? row.program_type.replace(/_/g, ' ') : '—'
}

/** Session columns (board Dec 2026): toggleable + exported with filters. */
const sessionColumns: TableColumnDef<AttendanceSessionRow>[] = [
  { key: 'session', label: 'Service', value: (r) => r.session_name ?? '' },
  { key: 'date', label: 'Date', value: (r) => r.session_date ?? '' },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'program_type', label: 'Program type', value: (r) => programTypeLabel(r) },
  { key: 'men', label: 'Men', value: (r) => r.headcount_men ?? 0 },
  { key: 'women', label: 'Women', value: (r) => r.headcount_women ?? 0 },
  { key: 'children', label: 'Children', value: (r) => r.headcount_children ?? 0 },
  { key: 'total', label: 'Total', value: (r) => r.headcount_total ?? 0 },
  { key: 'checked_in', label: 'Checked in', value: (r) => r.records_count },
  {
    key: 'newcomers',
    label: 'Newcomers',
    defaultVisible: false,
    value: (r) => r.newcomers_count ?? 0,
  },
  {
    key: 'blessings',
    label: 'Blessings',
    defaultVisible: false,
    value: (r) => r.blessings_count ?? 0,
  },
  {
    key: 'conference',
    label: 'Conference Centre',
    defaultVisible: false,
    value: (r) => (r.conference_centres ?? []).join(', '),
  },
  {
    key: 'bsc',
    label: 'Bible Study Centre',
    defaultVisible: false,
    value: (r) => r.bsc_name ?? '',
  },
]

/** Page footer sums (comma-separated in the table). */
function pageSum(key: string): number {
  const rowsNow = rows.value
  switch (key) {
    case 'men':
      return rowsNow.reduce(
        (sum: number, r: AttendanceSessionRow) => sum + Number(r.headcount_men ?? 0),
        0,
      )
    case 'women':
      return rowsNow.reduce(
        (sum: number, r: AttendanceSessionRow) => sum + Number(r.headcount_women ?? 0),
        0,
      )
    case 'children':
      return rowsNow.reduce(
        (sum: number, r: AttendanceSessionRow) => sum + Number(r.headcount_children ?? 0),
        0,
      )
    case 'total':
      return rowsNow.reduce(
        (sum: number, r: AttendanceSessionRow) => sum + Number(r.headcount_total ?? 0),
        0,
      )
    case 'checked_in':
      return rowsNow.reduce(
        (sum: number, r: AttendanceSessionRow) => sum + Number(r.records_count ?? 0),
        0,
      )
    case 'newcomers':
      return rowsNow.reduce(
        (sum: number, r: AttendanceSessionRow) => sum + Number(r.newcomers_count ?? 0),
        0,
      )
    case 'blessings':
      return rowsNow.reduce(
        (sum: number, r: AttendanceSessionRow) => sum + Number(r.blessings_count ?? 0),
        0,
      )
    default:
      return 0
  }
}
const {
  visibleKeys: sessionVisibleKeys,
  orderedVisibleColumns: sessionVisibleColumns,
  isVisible: sessionColumnVisible,
} = useColumnVisibility('attendance-sessions', sessionColumns)

const exportingSessions = ref(false)
/** Export exactly the filtered set (all pages) with the visible columns. */
async function exportSessionsCsv(): Promise<void> {
  exportingSessions.value = true
  try {
    const all = await fetchAllPages<AttendanceSessionRow>((page) =>
      api.get<Paginated<AttendanceSessionRow>>('/api/attendance', {
        query: { ...query.value, page, limit: 200 },
      }),
    )
    const cols: TableColumnDef<AttendanceSessionRow>[] = sessionVisibleColumns.value
    downloadCsv(
      `attendance-sessions-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      all.map((r) => cols.map((c) => c.value?.(r) ?? '')),
    )
  } finally {
    exportingSessions.value = false
  }
}

/** Dashboard strip (AFC-588): figures from list-meta counts, no new backend. */
function stripFilterParams(): Record<string, string> {
  return {
    ...(branch.value !== 'all' ? { branch: branch.value } : {}),
    ...(zoneId.value ? { zone: zoneId.value } : {}),
    ...(areaId.value ? { area: areaId.value } : {}),
    ...(search.value ? { search: search.value } : {}),
    ...(type.value !== 'all' ? { session_type: type.value } : {}),
    ...(specialProgram.value !== 'all' ? { special_program: specialProgram.value } : {}),
    ...(dateFrom.value ? { date_from: dateFrom.value } : {}),
    ...(dateTo.value ? { date_to: dateTo.value } : {}),
  }
}

async function countSessions(params: Record<string, string>): Promise<number> {
  const res = await api.get<Paginated<AttendanceSessionRow>>('/api/attendance', {
    query: { page: 1, limit: 1, ...stripFilterParams(), ...params },
  })
  return res.meta.total
}

const { data: stripCounts } = await useAsyncData(
  'attendance-strip',
  () =>
    Promise.all([
      countSessions({}),
      countSessions({ session_type: 'sunday_service' }),
      countSessions({ session_type: 'midweek' }),
      countSessions({ session_type: 'event', include_event: '1' }),
    ]),
  { watch: [branch, zoneId, areaId, search, dateFrom, dateTo] },
)

const stripItems = computed(() => [
  {
    label: 'Total attendance',
    value: aggregates.value ? formatInt(aggregates.value.total) : null,
    to: servicesLink({}),
    hint: aggregates.value
      ? `\u2642 ${formatInt(aggregates.value.men)} \u00b7 \u2640 ${formatInt(aggregates.value.women)} \u00b7 ${formatInt(rows.value.length)} shown`
      : 'Open filtered list',
  },
  {
    label: 'Services',
    value: stripCounts.value?.[0] ?? null,
    to: servicesLink({}),
    hint: 'Open filtered list',
  },
  {
    label: 'Sunday service',
    value: stripCounts.value?.[1] ?? null,
    to: servicesLink({ session_type: 'sunday_service' }),
    hint: 'Open filtered list',
  },
  {
    label: 'Midweek',
    value: stripCounts.value?.[2] ?? null,
    to: servicesLink({ session_type: 'midweek' }),
    hint: 'Open filtered list',
  },
  {
    label: 'Event sessions',
    value: stripCounts.value?.[3] ?? null,
    to: servicesLink({ session_type: 'event', include_event: '1' }),
    hint: 'Open filtered list',
  },
])

const sessionSortKey = ref<string | null>(null)
const sessionSortDir = ref<'asc' | 'desc'>('asc')
function toggleSessionSort(key: string): void {
  if (sessionSortKey.value === key) {
    sessionSortDir.value = sessionSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sessionSortKey.value = key
    sessionSortDir.value = 'asc'
  }
}
function sessionSortValue(row: AttendanceSessionRow, key: string): string | number {
  switch (key) {
    case 'session':
      return row.session_name ?? ''
    case 'date':
      return row.session_date ?? ''
    case 'branch':
      return row.branch_name ?? ''
    case 'program_type':
      return programTypeLabel(row)
    case 'men':
      return Number(row.headcount_men ?? 0)
    case 'women':
      return Number(row.headcount_women ?? 0)
    case 'children':
      return Number(row.headcount_children ?? 0)
    case 'total':
      return Number(row.headcount_total ?? 0)
    case 'checked_in':
      return Number(row.records_count ?? 0)
    case 'newcomers':
      return Number(row.newcomers_count ?? 0)
    case 'blessings':
      return Number(row.blessings_count ?? 0)
    case 'conference':
      return (row.conference_centres ?? []).join(', ')
    case 'bsc':
      return row.bsc_name ?? ''
    default:
      return ''
  }
}
const rows = computed(() => {
  const list = [...(data.value?.data ?? [])]
  const key = sessionSortKey.value
  if (!key) return list
  const dir = sessionSortDir.value === 'asc' ? 1 : -1
  return list.sort((a, b) => {
    const av = sessionSortValue(a, key)
    const bv = sessionSortValue(b, key)
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir
    return String(av).localeCompare(String(bv)) * dir
  })
})
const aggregates = computed(
  () =>
    (
      data.value as {
        aggregates?: { total: number; men: number; women: number; children: number }
      } | null
    )?.aggregates ?? null,
)
function servicesLink(params: Record<string, string>): string {
  const searchParams = new URLSearchParams({
    view: 'report',
    tab: 'services',
    ...stripFilterParams(),
    ...params,
  })
  return `/attendance?${searchParams.toString()}`
}
const total = computed(() => data.value?.meta.total ?? 0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

const typeOptions = [
  { label: 'Any session type', value: 'all' },
  { label: 'Devotional', value: 'devotional' },
  { label: 'Evening (Revival)', value: 'revival_service' },
  { label: 'Sunday School', value: 'sunday_school' },
  { label: 'Elementary', value: 'elementary' },
  { label: 'Youth service', value: 'youth_service' },
  { label: 'Sunday service', value: 'sunday_service' },
  { label: 'Midweek', value: 'midweek' },
  { label: 'Event', value: 'event' },
  { label: 'Camp', value: 'camp' },
  { label: 'Department', value: 'department' },
  { label: 'Special', value: 'special' },
  { label: 'Bible Study', value: 'bible_study' },
  { label: 'Prayer Room', value: 'prayer_room' },
  { label: 'Conference Centre (Prayer / AVS / Conference)', value: 'conference_centre' },
  { label: 'Meal (breakfast / lunch / dinner)', value: 'meal' },
]

const branchOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

function formatDate(value: string): string {
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function typeLabel(value: string): string {
  return value.replace(/_/g, ' ')
}
</script>

<template>
  <div>
    <PageHeader
      title="Attendance"
      description="View worship, special programmes and submission tracking reports. Record attendance opens the full non-embedded capture page."
    >
      <template #actions>
        <UButton
          to="/attendance/weekly/print"
          color="neutral"
          variant="outline"
          icon="i-lucide-printer"
          label="Print weekly Sunday sheet"
        />
        <UButton
          to="/attendance/report"
          color="neutral"
          variant="ghost"
          icon="i-lucide-chart-column"
          label="Reports"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="reports" active="/attendance" />

    <AttendanceAccessLinksPanel class="mt-4" />

    <div class="mb-3 flex gap-1" role="tablist" aria-label="Report or Record">
      <UButton
        size="sm"
        color="primary"
        variant="solid"
        icon="i-lucide-chart-column"
        label="Report"
        role="tab"
        :aria-selected="true"
      />
      <UButton
        :to="recordLink"
        size="sm"
        color="neutral"
        variant="ghost"
        icon="i-lucide-clipboard-plus"
        label="Record"
        role="tab"
        :aria-selected="false"
      />
    </div>

    <nav aria-label="Report sections" class="mb-4">
      <div
        class="flex gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
      >
        <button
          v-for="entry in reportTabs"
          :key="entry.id"
          type="button"
          :aria-current="reportTab === entry.id ? 'page' : undefined"
          :class="[
            'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm',
            reportTab === entry.id
              ? 'bg-primary-950 font-medium text-white'
              : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
          ]"
          @click="selectReportTab(entry.id)"
        >
          <UIcon :name="entry.icon" class="size-4" />{{ entry.label }}
        </button>
      </div>
    </nav>

    <AttendanceReportView v-if="reportTab === 'attendance'" />
    <ProgrammeReportView v-else-if="reportTab === 'programmes'" />
    <AttendanceSpecialTrackingDashboard v-else-if="reportTab === 'special_tracking'" />
    <AttendanceTrackingDashboard v-else-if="reportTab === 'tracking'" />
    <VisitorsListView v-else-if="reportTab === 'newcomers'" embedded />
    <template v-else-if="reportTab === 'services'">
      <DashboardStrip :items="stripItems" />
      <UCard>
        <div class="flex flex-wrap items-center gap-2">
          <UInput
            v-model="searchInput"
            icon="i-lucide-search"
            placeholder="Search services"
            aria-label="Search services"
            class="min-w-56 flex-1"
          />
          <USelect
            v-model="specialProgram"
            :items="[
              { label: 'All program types', value: 'all' },
              ...ATTENDANCE_SPECIAL_PROGRAMS.map((value: string) => ({
                label: ATTENDANCE_SPECIAL_PROGRAM_LABELS[value] ?? value,
                value,
              })),
            ]"
            class="w-56"
            aria-label="Filter by program type"
          />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-sliders-horizontal"
            :label="
              activeSessionFilterCount > 0
                ? `Filters (${activeSessionFilterCount})`
                : 'Filters'
            "
            :aria-expanded="showSessionFilters"
            aria-label="Toggle filters"
            @click="showSessionFilters = !showSessionFilters"
          />
          <ColumnVisibilityMenu v-model="sessionVisibleKeys" :columns="sessionColumns" />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-download"
            label="Export CSV"
            :loading="exportingSessions"
            aria-label="Export filtered attendance sessions as CSV"
            @click="exportSessionsCsv"
          />
        </div>
        <div v-if="showSessionFilters" class="mt-3 grid gap-3 sm:grid-cols-3">
          <USelect v-model="type" :items="typeOptions" class="w-full" />

          <EntitySelect
            v-model="branch"
            :items="branchOptions"
            placeholder="Select branch…"
            class="w-full"
          />
          <EntitySelect
            v-model="zoneId"
            :items="zoneOptions"
            placeholder="All zones"
            class="w-full"
            aria-label="Filter by zone"
          />
          <EntitySelect
            v-model="areaId"
            :items="areaOptions"
            placeholder="All areas"
            class="w-full"
            aria-label="Filter by area"
          />
          <UFormField label="From">
            <UInput
              v-model="dateFrom"
              type="date"
              class="w-full"
              aria-label="Sessions from date"
            />
          </UFormField>
          <UFormField label="To">
            <UInput
              v-model="dateTo"
              type="date"
              class="w-full"
              aria-label="Sessions to date"
            />
          </UFormField>
        </div>

        <UAlert
          v-if="error"
          class="mt-4"
          color="error"
          variant="subtle"
          title="Could not load attendance"
          :description="error.message"
        />

        <div
          v-if="pending"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="mt-8 flex justify-center py-10"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>

        <EmptyState
          v-else-if="rows.length === 0"
          title="No services match these filters"
          description="Capture the first headcount for this branch."
        >
          <PermissionGate :collection="COLLECTIONS.attendanceSessions" action="create">
            <UButton class="mt-4" :to="recordLink" label="Record attendance" />
          </PermissionGate>
        </EmptyState>

        <div v-else class="relative mt-4 overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <SortableTh
                  v-if="sessionColumnVisible('session')"
                  label="Service"
                  column-key="session"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('date')"
                  label="Date"
                  column-key="date"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('branch')"
                  label="Branch"
                  column-key="branch"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('program_type')"
                  label="Program type"
                  column-key="program_type"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('men')"
                  label="Men"
                  column-key="men"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('women')"
                  label="Women"
                  column-key="women"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('children')"
                  label="Children"
                  column-key="children"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('total')"
                  label="Total"
                  column-key="total"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('checked_in')"
                  label="Checked in"
                  column-key="checked_in"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('newcomers')"
                  label="Newcomers"
                  column-key="newcomers"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('blessings')"
                  label="Blessings"
                  column-key="blessings"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('conference')"
                  label="Conference Centre"
                  column-key="conference"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <SortableTh
                  v-if="sessionColumnVisible('bsc')"
                  label="Bible Study Centre"
                  column-key="bsc"
                  :sort-key="sessionSortKey"
                  :sort-dir="sessionSortDir"
                  @sort="toggleSessionSort"
                />
                <th class="px-3 py-2"><span class="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="session in rows"
                :key="session.id"
                class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
              >
                <td v-if="sessionColumnVisible('session')" class="px-3 py-3">
                  <NuxtLink
                    :to="`/attendance/${session.id}`"
                    class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                  >
                    {{ session.session_name }}
                  </NuxtLink>
                  <p class="text-xs capitalize text-gray-500 dark:text-gray-400">
                    {{ typeLabel(session.session_type) }}
                  </p>
                </td>
                <td
                  v-if="sessionColumnVisible('date')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ formatDate(session.session_date) }}
                </td>
                <td
                  v-if="sessionColumnVisible('branch')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ session.branch_name || '—' }}
                </td>
                <td
                  v-if="sessionColumnVisible('program_type')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ programTypeLabel(session) }}
                </td>
                <td v-if="sessionColumnVisible('men')" class="px-3 py-3 tabular-nums">
                  {{ formatInt(session.headcount_men ?? 0) }}
                </td>
                <td v-if="sessionColumnVisible('women')" class="px-3 py-3 tabular-nums">
                  {{ formatInt(session.headcount_women ?? 0) }}
                </td>
                <td
                  v-if="sessionColumnVisible('children')"
                  class="px-3 py-3 tabular-nums"
                >
                  {{ formatInt(session.headcount_children ?? 0) }}
                </td>
                <td
                  v-if="sessionColumnVisible('total')"
                  class="px-3 py-3 font-semibold tabular-nums"
                >
                  {{ formatInt(session.headcount_total ?? 0) }}
                </td>
                <td
                  v-if="sessionColumnVisible('checked_in')"
                  class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
                >
                  {{ formatInt(session.records_count ?? 0) }}
                </td>
                <td
                  v-if="sessionColumnVisible('newcomers')"
                  class="px-3 py-3 tabular-nums"
                >
                  {{ formatInt(session.newcomers_count ?? 0) }}
                </td>
                <td
                  v-if="sessionColumnVisible('blessings')"
                  class="px-3 py-3 tabular-nums"
                >
                  {{ formatInt(session.blessings_count ?? 0) }}
                </td>
                <td
                  v-if="sessionColumnVisible('conference')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ (session.conference_centres ?? []).join(', ') || '—' }}
                </td>
                <td
                  v-if="sessionColumnVisible('bsc')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ session.bsc_name || '—' }}
                </td>
                <td class="px-3 py-3 text-right">
                  <UButton
                    :to="`/attendance/${session.id}`"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    icon="i-lucide-arrow-right"
                    aria-label="Open service"
                  />
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="border-t border-gray-200 font-semibold dark:border-gray-700">
                <td v-if="sessionColumnVisible('session')" class="px-3 py-2">
                  Page total
                </td>
                <td v-if="sessionColumnVisible('date')" />
                <td v-if="sessionColumnVisible('branch')" />
                <td v-if="sessionColumnVisible('program_type')" />
                <td v-if="sessionColumnVisible('men')" class="px-3 py-2 tabular-nums">
                  {{ formatInt(pageSum('men')) }}
                </td>
                <td v-if="sessionColumnVisible('women')" class="px-3 py-2 tabular-nums">
                  {{ formatInt(pageSum('women')) }}
                </td>
                <td
                  v-if="sessionColumnVisible('children')"
                  class="px-3 py-2 tabular-nums"
                >
                  {{ formatInt(pageSum('children')) }}
                </td>
                <td v-if="sessionColumnVisible('total')" class="px-3 py-2 tabular-nums">
                  {{ formatInt(pageSum('total')) }}
                </td>
                <td
                  v-if="sessionColumnVisible('checked_in')"
                  class="px-3 py-2 tabular-nums"
                >
                  {{ formatInt(pageSum('checked_in')) }}
                </td>
                <td
                  v-if="sessionColumnVisible('newcomers')"
                  class="px-3 py-2 tabular-nums"
                >
                  {{ formatInt(pageSum('newcomers')) }}
                </td>
                <td
                  v-if="sessionColumnVisible('blessings')"
                  class="px-3 py-2 tabular-nums"
                >
                  {{ formatInt(pageSum('blessings')) }}
                </td>
                <td v-if="sessionColumnVisible('conference')" />
                <td v-if="sessionColumnVisible('bsc')" />
                <td />
              </tr>
            </tfoot>
          </table>
        </div>

        <div v-if="total > limit" class="mt-4 flex items-center justify-between text-sm">
          <p class="text-gray-500 dark:text-gray-400">
            {{ total }} services · page {{ page }} of {{ pageCount }}
          </p>
          <div class="flex gap-2">
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              label="Previous"
              :disabled="page <= 1"
              @click="page -= 1"
            />
            <UButton
              color="neutral"
              variant="outline"
              size="sm"
              label="Next"
              :disabled="page >= pageCount"
              @click="page += 1"
            />
          </div>
        </div>
      </UCard>
    </template>
  </div>
</template>
