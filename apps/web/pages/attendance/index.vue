<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { AttendanceSessionRow, BranchSummary, Paginated } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
/**
 * Combined attendance register (AFC-831 + Dec 2026): the split-contract
 * report and the session list on one page; /attendance/report redirects in.
 */
const view = ref<'report' | 'sessions' | 'newcomers'>(
  route.query.view === 'report'
    ? 'report'
    : route.query.view === 'newcomers'
      ? 'newcomers'
      : 'sessions',
)
const showForm = ref(false)
const searchInput = ref('')
const search = ref('')
const type = ref('all')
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

watch([type, branch, search, zoneId, areaId, dateFrom, dateTo], () => {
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
  },
)

const query = computed(() => ({
  page: page.value,
  limit,
  ...(search.value ? { search: search.value } : {}),
  ...(type.value !== 'all' ? { session_type: type.value } : {}),
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
  ...(zoneId.value ? { zone: zoneId.value } : {}),
  ...(areaId.value ? { area: areaId.value } : {}),
  ...(dateFrom.value ? { date_from: dateFrom.value } : {}),
  ...(dateTo.value ? { date_to: dateTo.value } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'attendance-list',
  () =>
    api.get<Paginated<AttendanceSessionRow>>('/api/attendance', { query: query.value }),
  { watch: [query] },
)

const branches = await useAsyncData('attendance-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)
const zones = await useAsyncData('attendance-sessions-zones', () =>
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
  type.value !== 'all' || branch.value !== 'all' || Boolean(zoneId.value || areaId.value),
)
const activeSessionFilterCount = computed(
  () =>
    (type.value !== 'all' ? 1 : 0) +
    (branch.value !== 'all' ? 1 : 0) +
    (zoneId.value ? 1 : 0) +
    (areaId.value ? 1 : 0) +
    (search.value ? 1 : 0),
)

/** Session columns (board Dec 2026): toggleable + exported with filters. */
const sessionColumns: TableColumnDef<AttendanceSessionRow>[] = [
  { key: 'session', label: 'Session', value: (r) => r.session_name ?? '' },
  { key: 'date', label: 'Date', value: (r) => r.session_date ?? '' },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'men', label: 'Men', value: (r) => r.headcount_men ?? 0 },
  { key: 'women', label: 'Women', value: (r) => r.headcount_women ?? 0 },
  { key: 'children', label: 'Children', value: (r) => r.headcount_children ?? 0 },
  { key: 'total', label: 'Total', value: (r) => r.headcount_total ?? 0 },
  { key: 'checked_in', label: 'Checked in', value: (r) => r.records_count },
]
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
async function countSessions(params: Record<string, string>): Promise<number> {
  const res = await api.get<Paginated<AttendanceSessionRow>>('/api/attendance', {
    query: { page: 1, limit: 1, ...params },
  })
  return res.meta.total
}

const { data: stripCounts } = await useAsyncData('attendance-strip', () =>
  Promise.all([
    countSessions({}),
    countSessions({ session_type: 'sunday_service' }),
    countSessions({ session_type: 'midweek' }),
    countSessions({ session_type: 'event' }),
  ]),
)

/* Branch attendance kiosk (AFC-1403): mint a code for a Sunday/special
   service and optionally send it to the pastor's WhatsApp. The public page
   writes the same rows this list reads. */
const kioskBranch = ref(branch.value !== 'all' ? branch.value : '')
const kioskDate = ref(new Date().toISOString().slice(0, 10))
const kioskType = ref<'sunday' | 'special'>('sunday')
const kioskSaving = ref(false)
const kioskError = ref('')
const kioskResult = ref<{
  code: string
  link: string
  service_date: string
  service_type: string
  expires_at: string
  send: { sent: boolean; reason: string } | null
} | null>(null)
const kioskCopied = ref(false)

const kioskBranchOptions = computed(() =>
  (branches.data.value ?? []).map((row) => ({
    label: `${row.name} (${row.code})`,
    value: row.id,
  })),
)

async function createKioskCode(): Promise<void> {
  kioskSaving.value = true
  kioskError.value = ''
  kioskResult.value = null
  kioskCopied.value = false
  try {
    const response = await api.post<{ data: typeof kioskResult.value }>(
      '/api/attendance/kiosk-codes',
      {
        branch: kioskBranch.value || undefined,
        service_date: kioskDate.value,
        service_type: kioskType.value,
        send: true,
      },
    )
    kioskResult.value = response.data
  } catch (cause) {
    const error = cause as { message?: string; fields?: Record<string, string> }
    kioskError.value =
      error.fields?.service_date ??
      error.fields?.branch ??
      error.message ??
      'Could not create that kiosk code.'
  } finally {
    kioskSaving.value = false
  }
}

async function copyKioskLink(): Promise<void> {
  if (!kioskResult.value) return
  try {
    await navigator.clipboard.writeText(kioskResult.value.link)
    kioskCopied.value = true
  } catch {
    kioskCopied.value = false
  }
}

const stripItems = computed(() => [
  {
    label: 'Sessions',
    value: stripCounts.value?.[0] ?? null,
    to: '/attendance?session_type=all',
    hint: 'Open filtered list',
  },
  {
    label: 'Sunday service',
    value: stripCounts.value?.[1] ?? null,
    to: '/attendance?session_type=sunday_service',
    hint: 'Open filtered list',
  },
  {
    label: 'Midweek',
    value: stripCounts.value?.[2] ?? null,
    to: '/attendance?session_type=midweek',
    hint: 'Open filtered list',
  },
  {
    label: 'Event sessions',
    value: stripCounts.value?.[3] ?? null,
    to: '/attendance?session_type=event',
    hint: 'Open filtered list',
  },
])

const rows = computed(() => data.value?.data ?? [])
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
      description="Sunday services, midweek, camps and department sessions."
    >
      <template #actions>
        <UButton
          to="/attendance/weekly"
          icon="i-lucide-clipboard-list"
          label="Weekly sheet"
        />
        <UButton
          to="/attendance/report"
          color="neutral"
          variant="outline"
          icon="i-lucide-chart-column"
          label="Reports"
        />
        <PermissionGate :collection="COLLECTIONS.attendanceSessions" action="create">
          <UButton
            label="Capture headcount"
            icon="i-lucide-plus"
            @click="showForm = true"
          />
        </PermissionGate>
      </template>
    </PageHeader>
    <SectionHubTabs group="worship" active="/attendance" />

    <DashboardStrip v-if="view === 'sessions'" :items="stripItems" />

    <div class="mb-3 flex gap-1" role="tablist" aria-label="Report or session list">
      <UButton
        size="sm"
        :color="view === 'report' ? 'primary' : 'neutral'"
        :variant="view === 'report' ? 'solid' : 'ghost'"
        icon="i-lucide-chart-column"
        label="Report"
        role="tab"
        :aria-selected="view === 'report'"
        @click="view = 'report'"
      />
      <UButton
        size="sm"
        :color="view === 'sessions' ? 'primary' : 'neutral'"
        :variant="view === 'sessions' ? 'solid' : 'ghost'"
        icon="i-lucide-list"
        label="Session register"
        role="tab"
        :aria-selected="view === 'sessions'"
        @click="view = 'sessions'"
      />
      <UButton
        size="sm"
        :color="view === 'newcomers' ? 'primary' : 'neutral'"
        :variant="view === 'newcomers' ? 'solid' : 'ghost'"
        icon="i-lucide-user-plus"
        label="Newcomers"
        role="tab"
        :aria-selected="view === 'newcomers'"
        @click="view = 'newcomers'"
      />
    </div>

    <AttendanceReportView v-if="view === 'report'" />
    <VisitorsListView v-else-if="view === 'newcomers'" />

    <PermissionGate :collection="COLLECTIONS.sundayServices" action="create">
      <UCard v-if="view === 'sessions'" class="mb-4">
        <template #header>
          <div>
            <h2 class="text-base font-semibold">Branch attendance kiosk</h2>
            <p class="mt-1 text-sm text-gray-500">
              Create a no-login link and secret code for a Sunday or special service. The
              code works only for the branch and date you choose, and expires after 14
              days.
            </p>
          </div>
        </template>
        <div class="grid gap-3 sm:grid-cols-4">
          <UFormField label="Branch">
            <EntitySelect
              v-model="kioskBranch"
              :items="kioskBranchOptions"
              placeholder="Select branch…"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Service date">
            <UInput v-model="kioskDate" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Service">
            <USelect
              v-model="kioskType"
              :items="[
                { label: 'Sunday service', value: 'sunday' },
                { label: 'Special service', value: 'special' },
              ]"
              class="w-full"
            />
          </UFormField>
          <div class="flex items-end">
            <UButton
              block
              icon="i-lucide-key-round"
              label="Create & send code"
              :loading="kioskSaving"
              @click="createKioskCode()"
            />
          </div>
        </div>

        <UAlert
          v-if="kioskError"
          class="mt-3"
          color="error"
          variant="subtle"
          :description="kioskError"
        />

        <div
          v-if="kioskResult"
          class="mt-3 rounded-xl border border-gray-200 p-3 dark:border-gray-800"
        >
          <div class="flex flex-wrap items-center gap-3">
            <div>
              <p class="text-xs uppercase tracking-wide text-gray-500">Secret code</p>
              <p class="font-mono text-lg font-semibold tracking-[0.2em]">
                {{ kioskResult.code }}
              </p>
            </div>
            <div class="min-w-0 flex-1">
              <p class="text-xs uppercase tracking-wide text-gray-500">Kiosk link</p>
              <p class="truncate font-mono text-xs">{{ kioskResult.link }}</p>
            </div>
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              :label="kioskCopied ? 'Copied' : 'Copy link'"
              icon="i-lucide-copy"
              @click="copyKioskLink()"
            />
          </div>
          <p class="mt-2 text-xs text-gray-500">
            {{
              kioskResult.send && kioskResult.send.sent
                ? 'Sent to the pastor on WhatsApp.'
                : kioskResult.send?.reason === 'no_pastor_phone'
                  ? 'No pastor phone on file — copy the link and send it manually.'
                  : kioskResult.send?.reason === 'template_pending'
                    ? 'The WhatsApp template is awaiting Meta approval — copy the link and send it manually for now.'
                    : 'Copy the link and send it to the pastor.'
            }}
          </p>
        </div>
      </UCard>
    </PermissionGate>

    <UCard v-if="view === 'sessions'">
      <div class="flex flex-wrap items-center gap-2">
        <UInput
          v-model="searchInput"
          icon="i-lucide-search"
          placeholder="Search sessions"
          aria-label="Search attendance sessions"
          class="min-w-56 flex-1"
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

      <div v-if="pending" class="mt-8 flex justify-center py-10">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <EmptyState
        v-else-if="rows.length === 0"
        title="No attendance sessions match these filters"
        description="Capture the first headcount for this branch."
      >
        <PermissionGate :collection="COLLECTIONS.attendanceSessions" action="create">
          <UButton class="mt-4" label="Capture headcount" @click="showForm = true" />
        </PermissionGate>
      </EmptyState>

      <div v-else class="mt-4 overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <th v-if="sessionColumnVisible('session')" class="px-3 py-2 font-medium">
                Session
              </th>
              <th v-if="sessionColumnVisible('date')" class="px-3 py-2 font-medium">
                Date
              </th>
              <th v-if="sessionColumnVisible('branch')" class="px-3 py-2 font-medium">
                Branch
              </th>
              <th v-if="sessionColumnVisible('men')" class="px-3 py-2 font-medium">
                Men
              </th>
              <th v-if="sessionColumnVisible('women')" class="px-3 py-2 font-medium">
                Women
              </th>
              <th v-if="sessionColumnVisible('children')" class="px-3 py-2 font-medium">
                Children
              </th>
              <th v-if="sessionColumnVisible('total')" class="px-3 py-2 font-medium">
                Total
              </th>
              <th v-if="sessionColumnVisible('checked_in')" class="px-3 py-2 font-medium">
                Checked in
              </th>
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
              <td v-if="sessionColumnVisible('men')" class="px-3 py-3 tabular-nums">
                {{ session.headcount_men ?? 0 }}
              </td>
              <td v-if="sessionColumnVisible('women')" class="px-3 py-3 tabular-nums">
                {{ session.headcount_women ?? 0 }}
              </td>
              <td v-if="sessionColumnVisible('children')" class="px-3 py-3 tabular-nums">
                {{ session.headcount_children ?? 0 }}
              </td>
              <td
                v-if="sessionColumnVisible('total')"
                class="px-3 py-3 font-semibold tabular-nums"
              >
                {{ session.headcount_total ?? 0 }}
              </td>
              <td
                v-if="sessionColumnVisible('checked_in')"
                class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
              >
                {{ session.records_count }}
              </td>
              <td class="px-3 py-3 text-right">
                <UButton
                  :to="`/attendance/${session.id}`"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-arrow-right"
                  aria-label="Open session"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div v-if="total > limit" class="mt-4 flex items-center justify-between text-sm">
        <p class="text-gray-500 dark:text-gray-400">
          {{ total }} sessions · page {{ page }} of {{ pageCount }}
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

    <AttendanceFormModal
      v-model:open="showForm"
      :branches="branches.data.value ?? []"
      @saved="refresh()"
    />
  </div>
</template>
