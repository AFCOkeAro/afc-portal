<script setup lang="ts">
import { CELEBRATION_TYPES, CELEBRATION_VISIBILITIES, COLLECTIONS } from '@afc/shared'
import type { BranchSummary, CelebrationRow, Paginated } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

/**
 * Celebrations feed (AFC-538 finding 4, US-C4 AC1, owner: CTO MediaTech).
 * The US-C4 7-day lookahead has no dedicated feed UI in this slice: the
 * lookahead reads the existing unified calendar (/calendar) and the
 * GET /api/celebrations/calendar window (date_from/date_to, approved +
 * published only). The link below presets the next 7 days so preparation
 * does not need a new endpoint or a new send path. A dedicated lookahead
 * panel is tracked against the member-role enablement work, not built here.
 */

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const router = useRouter()
const showForm = ref(false)

function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}

type CelebrationTab = 'feed' | 'birthdays' | 'anniversaries'
const TAB_IDS: CelebrationTab[] = ['feed', 'birthdays', 'anniversaries']
function queryTab(): CelebrationTab {
  const value = route.query.tab
  return typeof value === 'string' && (TAB_IDS as string[]).includes(value)
    ? (value as CelebrationTab)
    : 'feed'
}
const activeTab = ref<CelebrationTab>(queryTab())
watch(
  () => route.query,
  (next: typeof route.query) => {
    const tab = next.tab
    if (typeof tab === 'string' && (TAB_IDS as string[]).includes(tab)) {
      activeTab.value = tab as CelebrationTab
    }
  },
)
function selectTab(tab: CelebrationTab): void {
  activeTab.value = tab
  router.push({ query: { ...route.query, tab } })
}
const celebrationTabs = [
  { label: 'Feed', icon: 'i-lucide-party-popper', slot: 'feed' as const, value: 'feed' },
  {
    label: 'Birthdays',
    icon: 'i-lucide-cake',
    slot: 'birthdays' as const,
    value: 'birthdays',
  },
  {
    label: 'Anniversaries',
    icon: 'i-lucide-heart-handshake',
    slot: 'anniversaries' as const,
    value: 'anniversaries',
  },
]

interface AutoCelebrationItem {
  id: string
  item_type: string
  title: string
  date: string
  branch: string | null
  branch_name: string | null
  turning_age: number | null
  href: string | null
}
interface AutoCelebrationResponse {
  data: AutoCelebrationItem[]
  meta: { total: number; page: number; limit: number; pageCount: number }
}

const autoQuery = computed(() => ({
  kind: activeTab.value === 'anniversaries' ? 'anniversary' : 'birthday',
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
  ...(zone.value !== 'all' ? { zone: zone.value } : {}),
  page: page.value,
  limit,
}))

const {
  data: autoData,
  pending: autoPending,
  error: autoError,
} = await useAsyncData(
  'celebrations-auto',
  () =>
    api.get<AutoCelebrationResponse>('/api/celebrations/auto', {
      query: autoQuery.value,
    }),
  { watch: [autoQuery, activeTab] },
)
const autoRows = computed(() => autoData.value?.data ?? [])
const showAutoTurningColumn = computed(
  () =>
    activeTab.value === 'anniversaries' ||
    autoRows.value.some((item: AutoCelebrationItem) => item.turning_age != null),
)
const autoTotal = computed(() => autoData.value?.meta.total ?? 0)
const autoPageCount = computed(() => autoData.value?.meta.pageCount ?? 1)

const branch = ref(queryParam('branch') ?? 'all')
const zone = ref(queryParam('zone') ?? 'all')
const type = ref(queryParam('type') ?? queryParam('celebration_type') ?? 'all')
const visibility = ref(queryParam('visibility') ?? 'all')
const status = ref(queryParam('status') ?? 'all')
const month = ref(queryParam('month') ?? '')
const sort = ref(queryParam('sort') ?? '-event_date')
const page = ref(1)
const limit = 25

watch([branch, zone, type, visibility, status, month, sort], () => {
  page.value = 1
})

/** Same-page strip navigation (AFC-588): query-only link, sync the filter. */
watch(
  () => route.query,
  (next: typeof route.query) => {
    const statusNext = typeof next.status === 'string' ? next.status : null
    status.value = statusNext ?? 'all'
  },
)

interface CelebrationsResponse extends Paginated<CelebrationRow> {
  filters: Record<string, unknown>
}

const query = computed(() => ({
  page: page.value,
  limit,
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
  ...(zone.value !== 'all' ? { zone: zone.value } : {}),
  ...(type.value !== 'all' ? { type: type.value } : {}),
  ...(visibility.value !== 'all' ? { visibility: visibility.value } : {}),
  ...(status.value !== 'all' ? { status: status.value } : {}),
  ...(month.value ? { month: month.value } : {}),
  sort: sort.value,
}))

const { data, pending, error, refresh } = await useAsyncData(
  'celebrations-list',
  () => api.get<CelebrationsResponse>('/api/celebrations', { query: query.value }),
  { watch: [query] },
)

const branches = await useAsyncData('celebrations-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)

const zones = await useAsyncData('celebrations-zones', () =>
  api.get<Array<{ id: string; name: string }>>('/api/zones'),
)

const csvHref = computed(() => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query.value)) {
    if (key === 'page' || key === 'limit') continue
    params.set(key, String(value))
  }
  return `/api/celebrations/reports.csv?${params.toString()}`
})

function isoDate(offsetDays: number): string {
  const date = new Date()
  date.setDate(date.getDate() + offsetDays)
  return date.toISOString().slice(0, 10)
}
const lookaheadHref = computed(
  () => `/calendar?item_type=celebration&date_from=${isoDate(0)}&date_to=${isoDate(7)}`,
)

const rows = computed(() => data.value?.data ?? [])

/** Table columns (board Dec 2026): toggleable + exported with the filters,
 *  for both the auto feed (Birthdays/Anniversaries tabs) and the records
 *  feed table. */
const autoCelebrationColumns: TableColumnDef<AutoCelebrationItem>[] = [
  { key: 'celebration', label: 'Celebration', value: (r) => r.title ?? '' },
  { key: 'date', label: 'Date', value: (r) => r.date ?? '' },
  { key: 'turning', label: 'Turning', value: (r) => r.turning_age ?? '' },
  {
    key: 'branch',
    label: 'Branch',
    value: (r) => (isLimitedBirthday(r) ? '' : (r.branch_name ?? '')),
  },
  {
    key: 'kind',
    label: 'Kind',
    defaultVisible: false,
    value: (r) => r.item_type ?? '',
  },
]
const {
  visibleKeys: autoCelebrationVisibleKeys,
  orderedVisibleColumns: autoCelebrationVisibleColumns,
  isVisible: autoCelebrationColumnVisible,
} = useColumnVisibility('celebrations-auto', autoCelebrationColumns)

const celebrationColumns: TableColumnDef<CelebrationRow>[] = [
  { key: 'celebration', label: 'Celebration', value: (r) => typeLabel(r) },
  { key: 'person', label: 'Person', value: (r) => r.person_name ?? '' },
  { key: 'date', label: 'Date', value: (r) => r.event_date ?? '' },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'visibility', label: 'Visibility', value: (r) => r.visibility ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status ?? '' },
  {
    key: 'zone',
    label: 'Zone',
    defaultVisible: false,
    value: (r) => r.zone_name ?? '',
  },
]
const {
  visibleKeys: celebrationVisibleKeys,
  orderedVisibleColumns: celebrationVisibleColumns,
  isVisible: celebrationColumnVisible,
} = useColumnVisibility('celebrations-records', celebrationColumns)

const exportingAutoCelebrations = ref(false)
/** Export exactly the filtered auto feed (all pages), visible columns. */
async function exportAutoCelebrationsCsv(): Promise<void> {
  exportingAutoCelebrations.value = true
  try {
    const all = await fetchAllPages<AutoCelebrationItem>((page) =>
      api.get<AutoCelebrationResponse>('/api/celebrations/auto', {
        query: { ...autoQuery.value, page, limit: 200 },
      }),
    )
    const cols: TableColumnDef<AutoCelebrationItem>[] =
      autoCelebrationVisibleColumns.value
    downloadCsv(
      `celebrations-${activeTab.value}-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      all.map((r) => cols.map((c) => c.value?.(r) ?? '')),
    )
  } finally {
    exportingAutoCelebrations.value = false
  }
}

const exportingCelebrations = ref(false)
/** Export exactly the filtered records set (all pages), visible columns. */
async function exportCelebrationsCsv(): Promise<void> {
  exportingCelebrations.value = true
  try {
    const all = await fetchAllPages<CelebrationRow>((page) =>
      api.get<CelebrationsResponse>('/api/celebrations', {
        query: { ...query.value, page, limit: 200 },
      }),
    )
    const cols: TableColumnDef<CelebrationRow>[] = celebrationVisibleColumns.value
    downloadCsv(
      `celebrations-records-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      all.map((r) => cols.map((c) => c.value?.(r) ?? '')),
    )
  } finally {
    exportingCelebrations.value = false
  }
}
const total = computed(() => data.value?.meta.total ?? 0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

/** Dashboard strip (AFC-588): figures from list-meta counts, no new backend. */
async function countCelebrations(params: Record<string, string>): Promise<number> {
  const res = await api.get<CelebrationsResponse>('/api/celebrations', {
    query: { page: 1, limit: 1, ...params },
  })
  return res.meta.total
}

const { data: stripCounts } = await useAsyncData('celebrations-strip', () =>
  Promise.all([
    countCelebrations({}),
    countCelebrations({ status: 'approved' }),
    countCelebrations({ status: 'published' }),
    countCelebrations({ status: 'draft' }),
  ]),
)

const stripItems = computed(() => [
  {
    label: 'Celebrations',
    value: stripCounts.value?.[0] ?? null,
    to: '/celebrations?status=all',
    hint: 'Open filtered list',
  },
  {
    label: 'Approved',
    value: stripCounts.value?.[1] ?? null,
    to: '/celebrations?status=approved',
    hint: 'Open filtered list',
  },
  {
    label: 'Published',
    value: stripCounts.value?.[2] ?? null,
    to: '/celebrations?status=published',
    hint: 'Open filtered list',
  },
  {
    label: 'Draft',
    value: stripCounts.value?.[3] ?? null,
    to: '/celebrations?status=draft',
    hint: 'Open filtered list',
  },
])

const branchOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const zoneOptions = computed(() => [
  { label: 'All zones', value: 'all' },
  ...(zones.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const typeOptions = [
  { label: 'Any type', value: 'all' },
  ...CELEBRATION_TYPES.map((value) => ({
    label: value === 'new_birth' ? 'New birth' : value.replace(/_/g, ' '),
    value,
  })),
]

const visibilityOptions = [
  { label: 'Any visibility', value: 'all' },
  ...CELEBRATION_VISIBILITIES.map((value) => ({ label: value, value })),
]

const statusOptions = [
  { label: 'Any status', value: 'all' },
  { label: 'Draft', value: 'draft' },
  { label: 'Approved', value: 'approved' },
  { label: 'Published', value: 'published' },
  { label: 'Archived', value: 'archived' },
]

const monthOptions = [
  { label: 'Any month', value: '' },
  ...Array.from({ length: 12 }, (_, index) => {
    const value = String(index + 1)
    const label = new Date(2026, index, 1).toLocaleString(undefined, { month: 'long' })
    return { label: `${label} (recurring)`, value }
  }),
]

const sortOptions = [
  { label: 'Newest first', value: '-event_date' },
  { label: 'Oldest first', value: 'event_date' },
  { label: 'By type', value: 'type' },
  { label: 'By status', value: 'status' },
]

function typeLabel(row: CelebrationRow): string {
  if (row.title) return row.title
  return row.type === 'new_birth' ? 'New birth' : row.type.replace(/_/g, ' ')
}

function formatDate(value: string, recurring: boolean): string {
  // Recurring greetings celebrate a month/day every year: show "03-14",
  // not a year that never comes back.
  if (recurring && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value.slice(5)
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function birthdayWeekday(value: string): string {
  const iso = String(value).slice(0, 10)
  const date = new Date(`${iso}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString(undefined, { weekday: 'long' })
}

function isLimitedBirthday(item: AutoCelebrationItem): boolean {
  return item.item_type === 'birthday' && item.turning_age == null
}

function formatAutoDate(item: AutoCelebrationItem): string {
  return isLimitedBirthday(item)
    ? birthdayWeekday(item.date)
    : formatDate(item.date, true)
}
</script>

<template>
  <div>
    <PageHeader
      title="Celebrations"
      description="Birthdays, anniversaries and shout-outs: the feed, the lifecycle and the calendar."
    >
      <template #actions>
        <UButton
          :to="csvHref"
          external
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
        />
        <UButton
          :to="lookaheadHref"
          color="neutral"
          variant="outline"
          icon="i-lucide-calendar-days"
          label="Next 7 days"
        />
        <PermissionGate :collection="COLLECTIONS.celebrations" action="create">
          <UButton
            label="Record celebration"
            icon="i-lucide-plus"
            @click="showForm = true"
          />
        </PermissionGate>
      </template>
    </PageHeader>
    <SectionHubTabs group="welfare" active="/celebrations" />

    <UTabs
      :items="celebrationTabs"
      v-model="activeTab"
      @update:model-value="selectTab($event as CelebrationTab)"
      class="mt-4"
    >
      <template #feed>
        <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
          Manually recorded greetings and shout-outs with their approval lifecycle.
        </p>
      </template>
      <template #birthdays>
        <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
          Auto-pulled from the people register — every active member with a date of birth
          in scope. Ages are shown only to pastors and heads of department; everyone else
          sees the member's name and weekday.
        </p>
      </template>
      <template #anniversaries>
        <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
          Auto-pulled from marriage cases and household wedding dates. Years shown are
          years married at the occurrence.
        </p>
      </template>
    </UTabs>

    <template v-if="activeTab !== 'feed'">
      <UCard class="mt-4">
        <div class="grid grid-cols-2 gap-2 sm:gap-3">
          <EntitySelect
            v-model="branch"
            :items="branchOptions"
            placeholder="Select branch…"
            class="w-full"
            aria-label="Filter by branch"
          />
          <EntitySelect
            v-model="zone"
            :items="zoneOptions"
            placeholder="Select zone…"
            class="w-full"
            aria-label="Filter by zone"
          />
        </div>
        <UAlert
          v-if="autoError"
          class="mt-4"
          color="error"
          variant="subtle"
          title="Could not load celebrations"
          :description="autoError.message"
        />
        <div v-else-if="autoPending" class="mt-8 flex justify-center py-10">
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>
        <EmptyState
          v-else-if="autoRows.length === 0"
          title="No celebrations in this window"
          description="Birthdays and anniversaries appear here as their dates approach."
        />
        <div v-else class="mt-4 overflow-x-auto">
          <div class="mt-4 flex flex-wrap justify-end gap-2">
            <ColumnVisibilityMenu
              v-model="celebrationVisibleKeys"
              :columns="celebrationColumns"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-download"
              label="Export CSV"
              :loading="exportingCelebrations"
              aria-label="Export filtered celebration records as CSV"
              @click="exportCelebrationsCsv"
            />
          </div>

          <div class="mt-4 flex flex-wrap justify-end gap-2">
            <ColumnVisibilityMenu
              v-model="autoCelebrationVisibleKeys"
              :columns="autoCelebrationColumns"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-download"
              label="Export CSV"
              :loading="exportingAutoCelebrations"
              aria-label="Export filtered celebrations as CSV"
              @click="exportAutoCelebrationsCsv"
            />
          </div>

          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th
                  v-if="autoCelebrationColumnVisible('celebration')"
                  class="px-3 py-2 font-medium"
                >
                  Celebration
                </th>
                <th
                  v-if="autoCelebrationColumnVisible('date')"
                  class="px-3 py-2 font-medium"
                >
                  Date
                </th>
                <th
                  v-if="showAutoTurningColumn && autoCelebrationColumnVisible('turning')"
                  class="px-3 py-2 font-medium"
                >
                  Turning
                </th>
                <th
                  v-if="autoCelebrationColumnVisible('branch')"
                  class="px-3 py-2 font-medium"
                >
                  Branch
                </th>
                <th
                  v-if="autoCelebrationColumnVisible('kind')"
                  class="px-3 py-2 font-medium"
                >
                  Kind
                </th>
                <th class="px-3 py-2"><span class="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="item in autoRows" :key="item.id">
                <td
                  v-if="autoCelebrationColumnVisible('celebration')"
                  class="px-3 py-3 font-medium"
                >
                  {{ item.title }}
                </td>
                <td
                  v-if="autoCelebrationColumnVisible('date')"
                  class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
                >
                  {{ formatAutoDate(item) }}
                </td>
                <td
                  v-if="showAutoTurningColumn && autoCelebrationColumnVisible('turning')"
                  class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
                >
                  {{
                    item.turning_age === null || item.turning_age === undefined
                      ? '—'
                      : activeTab === 'anniversaries'
                        ? `${item.turning_age} yr${item.turning_age === 1 ? '' : 's'} married`
                        : `turns ${item.turning_age}`
                  }}
                </td>
                <td
                  v-if="autoCelebrationColumnVisible('branch')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ isLimitedBirthday(item) ? '—' : item.branch_name || '—' }}
                </td>
                <td
                  v-if="autoCelebrationColumnVisible('kind')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ item.item_type }}
                </td>
                <td class="px-3 py-3 text-right">
                  <UButton
                    v-if="item.href"
                    :to="item.href"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    icon="i-lucide-arrow-right"
                    aria-label="Open record"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div
          v-if="autoTotal > limit"
          class="mt-4 flex items-center justify-between text-sm"
        >
          <p class="text-gray-500 dark:text-gray-400">
            {{ autoTotal }} celebrations · page {{ page }} of {{ autoPageCount }}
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
              :disabled="page >= autoPageCount"
              @click="page += 1"
            />
          </div>
        </div>
      </UCard>
    </template>
    <template v-if="activeTab === 'feed'">
      <DashboardStrip :items="stripItems" />
    </template>

    <template v-if="activeTab === 'feed'">
      <UCard class="mt-4">
        <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          <EntitySelect
            v-model="branch"
            :items="branchOptions"
            placeholder="Select branch…"
            class="w-full"
            aria-label="Filter by branch"
          />
          <EntitySelect
            v-model="zone"
            :items="zoneOptions"
            placeholder="Select zone…"
            class="w-full"
            aria-label="Filter by zone"
          />
          <USelect
            v-model="type"
            :items="typeOptions"
            class="w-full"
            aria-label="Filter by celebration type"
          />
          <USelect
            v-model="visibility"
            :items="visibilityOptions"
            class="w-full"
            aria-label="Filter by visibility"
          />
          <USelect
            v-model="status"
            :items="statusOptions"
            class="w-full"
            aria-label="Filter by status"
          />
          <USelect
            v-model="month"
            :items="monthOptions"
            class="w-full"
            aria-label="Filter recurring greetings by month"
          />
          <USelect
            v-model="sort"
            :items="sortOptions"
            class="w-full"
            aria-label="Sort celebrations"
          />
        </div>

        <UAlert
          v-if="error"
          class="mt-4"
          color="error"
          variant="subtle"
          title="Could not load celebrations"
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
          title="No celebrations match these filters"
          description="Record the first greeting or shout-out."
        >
          <PermissionGate :collection="COLLECTIONS.celebrations" action="create">
            <UButton class="mt-4" label="Record celebration" @click="showForm = true" />
          </PermissionGate>
        </EmptyState>

        <div v-else class="mt-4 overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th
                  v-if="celebrationColumnVisible('celebration')"
                  class="px-3 py-2 font-medium"
                >
                  Celebration
                </th>
                <th
                  v-if="celebrationColumnVisible('person')"
                  class="px-3 py-2 font-medium"
                >
                  Person
                </th>
                <th v-if="celebrationColumnVisible('date')" class="px-3 py-2 font-medium">
                  Date
                </th>
                <th
                  v-if="celebrationColumnVisible('branch')"
                  class="px-3 py-2 font-medium"
                >
                  Branch
                </th>
                <th
                  v-if="celebrationColumnVisible('visibility')"
                  class="px-3 py-2 font-medium"
                >
                  Visibility
                </th>
                <th
                  v-if="celebrationColumnVisible('status')"
                  class="px-3 py-2 font-medium"
                >
                  Status
                </th>
                <th v-if="celebrationColumnVisible('zone')" class="px-3 py-2 font-medium">
                  Zone
                </th>
                <th class="px-3 py-2"><span class="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="row in rows"
                :key="row.id"
                class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
              >
                <td v-if="celebrationColumnVisible('celebration')" class="px-3 py-3">
                  <NuxtLink
                    :to="`/celebrations/${row.id}`"
                    class="font-medium capitalize text-gray-900 hover:text-primary-600 dark:text-white"
                  >
                    {{ typeLabel(row) }}
                  </NuxtLink>
                  <p class="text-xs capitalize text-gray-500 dark:text-gray-400">
                    {{ row.type.replace(/_/g, ' ')
                    }}{{ row.is_recurring ? ' · yearly' : '' }}
                  </p>
                </td>
                <td
                  v-if="celebrationColumnVisible('person')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ row.person_name || '—' }}
                </td>
                <td
                  v-if="celebrationColumnVisible('date')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ formatDate(row.event_date, row.is_recurring) }}
                </td>
                <td
                  v-if="celebrationColumnVisible('branch')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ row.branch_name || '—' }}
                </td>
                <td
                  v-if="celebrationColumnVisible('visibility')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ row.visibility }}
                </td>
                <td
                  v-if="celebrationColumnVisible('status')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ row.status }}
                </td>
                <td
                  v-if="celebrationColumnVisible('zone')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ row.zone_name || '—' }}
                </td>
                <td class="px-3 py-3 text-right">
                  <UButton
                    :to="`/celebrations/${row.id}`"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    icon="i-lucide-arrow-right"
                    aria-label="Open celebration"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <div v-if="total > limit" class="mt-4 flex items-center justify-between text-sm">
          <p class="text-gray-500 dark:text-gray-400">
            {{ total }} celebrations · page {{ page }} of {{ pageCount }}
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

    <CelebrationFormModal
      v-model:open="showForm"
      :branches="branches.data.value ?? []"
      @saved="refresh()"
    />
  </div>
</template>
