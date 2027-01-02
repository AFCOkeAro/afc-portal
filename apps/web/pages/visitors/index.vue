<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { BranchSummary, Paginated, VisitorRow } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const router = useRouter()

/**
 * Tabs (AFC-895): Visitors list | Newcomer funnel. `?tab=` so each tab
 * deep-links; the old `/visitors/funnel` route redirects to `?tab=funnel`.
 */
const TABS = [
  { id: 'list', label: 'Visitors', icon: 'i-lucide-user-plus' },
  { id: 'funnel', label: 'Funnel', icon: 'i-lucide-filter' },
] as const

type TabId = (typeof TABS)[number]['id']

const tab = computed<TabId>(() => {
  const raw = route.query.tab
  const value = Array.isArray(raw) ? raw[0] : raw
  return value === 'funnel' ? 'funnel' : 'list'
})

function goTab(next: TabId): void {
  void router.replace({ query: { ...route.query, tab: next } })
}

const showForm = ref(false)
/** AFC-897: the Forms hub links here with ?new=1 to open the create form directly. */
onMounted(() => {
  if (route.query.new !== undefined) showForm.value = true
})
const searchInput = ref('')
const search = ref('')
/** Drill-down contract: dashboard/branch pages link here with ?status=&branch=. */
function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}
function queryParamArray(name: string, fallback: string[] = []): string[] {
  const value = route.query[name]
  const list = (Array.isArray(value) ? value : [value])
    .flatMap((entry) => String(entry ?? '').split(','))
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0)
  return [...new Set(list.length > 0 ? list : fallback)]
}
const statuses = ref<string[]>(queryParamArray('status', ['open']))
const branchIds = ref<string[]>(queryParamArray('branch'))
const zoneId = ref(queryParam('zone') ?? '')
const areaId = ref(queryParam('area') ?? '')
/** Event wiring (AFC-649 §F): event pages link here with ?event=. */
const eventFilter = ref(queryParam('event'))
const page = ref(1)
const limit = 25

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (value: string) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = value.trim()
  }, 300)
})

watch([statuses, branchIds, search, eventFilter], () => {
  page.value = 1
})

/** Same-page strip navigation (AFC-588): query-only link, sync the filter. */
watch(
  () => route.query,
  () => {
    const incoming = queryParamArray('status')
    if (incoming.length > 0 && incoming.join(',') !== statuses.value.join(',')) {
      statuses.value = incoming
    }
    const incomingBranches = queryParamArray('branch')
    if (incomingBranches.join(',') !== branchIds.value.join(',')) {
      branchIds.value = incomingBranches
    }
  },
)

const query = computed(() => ({
  page: page.value,
  limit,
  ...(statuses.value.length > 0 ? { status: statuses.value.join(',') } : {}),
  ...(search.value ? { search: search.value } : {}),
  ...(branchIds.value.length > 0 ? { branch: branchIds.value.join(',') } : {}),
  ...(zoneId.value ? { zone: zoneId.value } : {}),
  ...(areaId.value ? { area: areaId.value } : {}),
  ...(eventFilter.value ? { event: eventFilter.value } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'visitors-list',
  () => api.get<Paginated<VisitorRow>>('/api/visitors', { query: query.value }),
  { watch: [query] },
)

let visitorCascadeLock = false
function withVisitorCascadeLock(fn: () => void): void {
  visitorCascadeLock = true
  fn()
  void nextTick(() => {
    visitorCascadeLock = false
  })
}
watch(areaId, (next: string, prev: string) => {
  if (visitorCascadeLock || next === prev) return
  withVisitorCascadeLock(() => {
    zoneId.value = ''
    branchIds.value = []
  })
})
watch(zoneId, (next: string, prev: string) => {
  if (visitorCascadeLock || next === prev) return
  withVisitorCascadeLock(() => {
    branchIds.value = []
  })
})

const showFilters = ref(
  statuses.value.length > 0 &&
    !(statuses.value.length === 1 && statuses.value[0] === 'open'),
)
const activeFilterCount = computed(
  () =>
    (statuses.value.length > 0 &&
    !(statuses.value.length === 1 && statuses.value[0] === 'open')
      ? 1
      : 0) +
    (branchIds.value.length > 0 ? 1 : 0) +
    (zoneId.value ? 1 : 0) +
    (areaId.value ? 1 : 0) +
    (search.value ? 1 : 0),
)

/** Table columns (board Dec 2026): toggleable + exported with the filters. */
function zoneNameForVisitor(visitor: VisitorRow): string {
  if (!visitor.branch) return ''
  const branch = branches.data.value?.find((b) => b.id === visitor.branch)
  if (!branch?.zone) return ''
  return zones.data.value?.find((z) => z.id === branch.zone)?.name ?? ''
}

const visitorColumns: TableColumnDef<VisitorRow>[] = [
  { key: 'visitor', label: 'Visitor', value: (r) => name(r) },
  {
    key: 'phone',
    label: 'Phone',
    defaultVisible: false,
    value: (r) => r.phone ?? '',
  },
  {
    key: 'email',
    label: 'Email',
    defaultVisible: false,
    value: (r) => r.email ?? '',
  },
  { key: 'visit', label: 'Visit date', value: (r) => r.visit_date ?? '' },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  {
    key: 'zone',
    label: 'Zone',
    defaultVisible: false,
    value: (r) => zoneNameForVisitor(r),
  },
  { key: 'age_group', label: 'Age group', value: (r) => r.age_group ?? '' },
  {
    key: 'follow_up',
    label: 'Next follow-up',
    value: (r) => [r.next_follow_up_date, r.follow_up_owner].filter(Boolean).join(' · '),
  },
  { key: 'status', label: 'Status', value: (r) => r.status },
]
const {
  visibleKeys: visitorVisibleKeys,
  orderedVisibleColumns: visitorVisibleColumns,
  isVisible: visitorColumnVisible,
} = useColumnVisibility('visitors', visitorColumns)

const exportingVisitors = ref(false)
/** Export exactly the filtered set (all pages) with the visible columns. */
async function exportVisitorsCsv(): Promise<void> {
  exportingVisitors.value = true
  try {
    const all = await fetchAllPages<VisitorRow>((page) =>
      api.get<Paginated<VisitorRow>>('/api/visitors', {
        query: { ...query.value, page, limit: 200 },
      }),
    )
    const cols: TableColumnDef<VisitorRow>[] = visitorVisibleColumns.value
    downloadCsv(
      `visitors-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      all.map((r) => cols.map((c) => c.value?.(r) ?? '')),
    )
  } finally {
    exportingVisitors.value = false
  }
}

const branches = await useAsyncData('visitors-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)

/** Dashboard strip (AFC-588): figures from list-meta counts, no new backend. */
async function countVisitors(params: Record<string, string>): Promise<number> {
  const res = await api.get<Paginated<VisitorRow>>('/api/visitors', {
    query: { page: 1, limit: 1, ...params },
  })
  return res.meta.total
}

const { data: stripCounts } = await useAsyncData('visitors-strip', () =>
  Promise.all([
    countVisitors({ status: 'open' }),
    countVisitors({ status: 'new' }),
    countVisitors({ status: 'follow_up' }),
    countVisitors({ status: 'converted' }),
  ]),
)

const stripItems = computed(() => [
  {
    label: 'Open follow-ups',
    value: stripCounts.value?.[0] ?? null,
    to: '/visitors?status=open',
    hint: 'New + follow-up',
  },
  {
    label: 'New',
    value: stripCounts.value?.[1] ?? null,
    to: '/visitors?status=new',
    hint: 'Open filtered list',
  },
  {
    label: 'Follow-up',
    value: stripCounts.value?.[2] ?? null,
    to: '/visitors?status=follow_up',
    hint: 'Open filtered list',
  },
  {
    label: 'Converted',
    value: stripCounts.value?.[3] ?? null,
    to: '/visitors?status=converted',
    hint: 'Open filtered list',
  },
])

const permissions = usePermissions()
const rows = computed<VisitorRow[]>(
  () => (data.value?.data as VisitorRow[] | undefined) ?? [],
)

/* ---- Bulk selection + status moves (board request Dec 2026): one PATCH
 * per row through the audited status fast path; ineligible rows report. ---- */
const selected = ref<Set<string>>(new Set())
const bulkBusy = ref(false)
const bulkError = ref('')
const bulkDone = ref('')
const canUpdateVisitors = computed(() => permissions.can('visitors', 'update'))
const selectableRows = computed<VisitorRow[]>(() =>
  canUpdateVisitors.value ? rows.value : [],
)
const allSelected = computed(
  () =>
    selectableRows.value.length > 0 &&
    selectableRows.value.every((row: VisitorRow) => selected.value.has(row.id)),
)
function toggleVisitor(id: string): void {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}
function toggleAllVisitors(): void {
  if (allSelected.value) selected.value = new Set()
  else selected.value = new Set(selectableRows.value.map((row: VisitorRow) => row.id))
}
async function bulkStatus(status: string): Promise<void> {
  const ids = [...selected.value]
  if (ids.length === 0 || bulkBusy.value) return
  bulkBusy.value = true
  bulkError.value = ''
  bulkDone.value = ''
  let ok = 0
  const failed: string[] = []
  for (const id of ids) {
    try {
      await api.patch(`/api/visitors/${id}`, { status })
      ok += 1
    } catch {
      failed.push(id)
    }
  }
  selected.value = new Set(failed)
  bulkDone.value = `${ok} visitor${ok === 1 ? '' : 's'} moved to ${status.replace(/_/g, ' ')}.`
  if (failed.length > 0) {
    bulkError.value = `${failed.length} could not be updated — open them to check.`
  }
  await refresh()
  bulkBusy.value = false
}
const total = computed(() => data.value?.meta.total ?? 0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

const sortKey = ref('visit_date')
const sortDir = ref<'asc' | 'desc'>('desc')

function toggleSort(key: string): void {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortDir.value = 'asc'
  }
}

const sortOptions = [
  { label: 'Visit date (newest)', value: 'visit_date:desc' },
  { label: 'Visit date (oldest)', value: 'visit_date:asc' },
  { label: 'Name A–Z', value: 'name:asc' },
  { label: 'Name Z–A', value: 'name:desc' },
  { label: 'Branch A–Z', value: 'branch:asc' },
  { label: 'Follow-up due first', value: 'follow_up:asc' },
  { label: 'Status', value: 'status:asc' },
]
const sortSelect = computed({
  get: () => `${sortKey.value}:${sortDir.value}`,
  set: (value: string) => {
    const [key, dir] = value.split(':')
    sortKey.value = key
    sortDir.value = dir === 'desc' ? 'desc' : 'asc'
  },
})

const sortedRows = computed(() => {
  const dir = sortDir.value === 'asc' ? 1 : -1
  const value = (row: VisitorRow): string => {
    switch (sortKey.value) {
      case 'name':
        return name(row).toLowerCase()
      case 'branch':
        return (row.branch_name ?? '').toLowerCase()
      case 'age_group':
        return String(row.age_group ?? '')
      case 'follow_up':
        return row.next_follow_up_date ?? ''
      case 'status':
        return String(row.status ?? '')
      default:
        return row.visit_date ?? ''
    }
  }
  return [...rows.value].sort(
    (a: VisitorRow, b: VisitorRow) => value(a).localeCompare(value(b)) * dir,
  )
})

const statusOptions = [
  { label: 'Open follow-ups', value: 'open' },
  { label: 'New', value: 'new' },
  { label: 'Follow up', value: 'follow_up' },
  { label: 'Converted', value: 'converted' },
  { label: 'Closed', value: 'closed' },
  { label: 'Declined', value: 'declined' },
]

const branchOptions = computed(() => [
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const zones = await useAsyncData('visitors-zones', () =>
  api.get<Array<{ id: string; name: string }>>('/api/zones'),
)
const areas = await useAsyncData('visitors-areas', () =>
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

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function name(row: VisitorRow): string {
  return [row.visitor_first_name, row.visitor_last_name].filter(Boolean).join(' ')
}

const statusColor: Record<string, 'success' | 'warning' | 'neutral' | 'error'> = {
  new: 'warning',
  follow_up: 'warning',
  converted: 'success',
  closed: 'neutral',
  declined: 'error',
}
</script>

<template>
  <div>
    <PageHeader
      title="Visitors"
      description="First-time attenders, follow-ups and newcomers in the journey."
    >
      <template #actions>
        <PermissionGate :collection="COLLECTIONS.visitors" action="create">
          <UButton
            label="Record intake"
            icon="i-lucide-user-plus"
            @click="showForm = true"
          />
        </PermissionGate>
      </template>
    </PageHeader>
    <SectionHubTabs group="welfare" active="/visitors" />

    <CustomFormRenderer module="visitors" class="mt-4" />

    <nav aria-label="Visitors sections" class="mb-4">
      <div class="flex gap-1 overflow-x-auto">
        <button
          v-for="entry in TABS"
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

    <section v-if="tab === 'list'" aria-label="Visitor list">
      <DashboardStrip :items="stripItems" />

      <UCard>
        <div class="flex flex-wrap items-center gap-2">
          <SearchInput
            v-model="searchInput"
            placeholder="Search visitors"
            aria-label="Search visitors"
            class="min-w-56 flex-1"
          />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-sliders-horizontal"
            :label="activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'"
            :aria-expanded="showFilters"
            aria-label="Toggle filters"
            @click="showFilters = !showFilters"
          />
          <ColumnVisibilityMenu v-model="visitorVisibleKeys" :columns="visitorColumns" />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-download"
            label="Export CSV"
            :loading="exportingVisitors"
            aria-label="Export filtered visitors as CSV"
            @click="exportVisitorsCsv"
          />
        </div>
        <div v-if="showFilters" class="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <USelectMenu
            v-model="statuses"
            :items="statusOptions"
            value-key="value"
            multiple
            placeholder="All statuses"
            class="w-full"
            aria-label="Filter by status"
          />
          <EntitySelect
            v-model="branchIds"
            :items="branchOptions"
            multiple
            placeholder="All branches"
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
          <USelect
            v-model="sortSelect"
            :items="sortOptions"
            class="w-full"
            aria-label="Sort visitors"
          />
        </div>
        <div v-if="eventFilter" class="mt-3">
          <UBadge color="neutral" variant="subtle">
            Event: {{ eventFilter }}
            <UButton
              size="xs"
              color="neutral"
              variant="ghost"
              icon="i-lucide-x"
              aria-label="Clear event filter"
              @click="eventFilter = null"
            />
          </UBadge>
        </div>

        <UAlert
          v-if="error"
          class="mt-4"
          color="error"
          variant="subtle"
          title="Could not load visitors"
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
          title="No visitors match these filters"
          description="Record an intake after a first visit, or clear the status filter."
        >
          <PermissionGate :collection="COLLECTIONS.visitors" action="create">
            <UButton class="mt-4" label="Record intake" @click="showForm = true" />
          </PermissionGate>
        </EmptyState>

        <div v-else>
          <div
            v-if="canUpdateVisitors && selected.size > 0"
            class="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm dark:border-gray-800 dark:bg-gray-900/60"
          >
            <span class="font-medium">{{ selected.size }} selected</span>
            <UButton
              size="sm"
              color="success"
              variant="outline"
              label="Mark followed up"
              :loading="bulkBusy"
              @click="bulkStatus('follow_up')"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              label="Mark converted"
              :loading="bulkBusy"
              @click="bulkStatus('converted')"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              label="Close selected"
              :loading="bulkBusy"
              @click="bulkStatus('closed')"
            />
            <UButton
              size="sm"
              color="neutral"
              variant="ghost"
              label="Clear selection"
              @click="selected = new Set()"
            />
          </div>
          <UAlert
            v-if="bulkError"
            class="mb-3"
            color="warning"
            variant="subtle"
            :description="bulkError"
          />
          <p v-if="bulkDone" class="mb-3 text-xs text-green-700 dark:text-green-400">
            {{ bulkDone }}
          </p>
          <div class="overflow-x-auto">
            <table
              class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
            >
              <thead>
                <tr
                  class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
                >
                  <th v-if="canUpdateVisitors" class="px-3 py-2">
                    <input
                      type="checkbox"
                      aria-label="Select all visitors on this page"
                      :checked="allSelected"
                      @change="toggleAllVisitors"
                    />
                  </th>
                  <SortableTh
                    v-if="visitorColumnVisible('visitor')"
                    label="Visitor"
                    column-key="name"
                    :sort-key="sortKey"
                    :sort-dir="sortDir"
                    @sort="toggleSort"
                  />
                  <th v-if="visitorColumnVisible('phone')" class="px-3 py-2 font-medium">
                    Phone
                  </th>
                  <th v-if="visitorColumnVisible('email')" class="px-3 py-2 font-medium">
                    Email
                  </th>
                  <SortableTh
                    v-if="visitorColumnVisible('visit')"
                    label="Visit"
                    column-key="visit_date"
                    :sort-key="sortKey"
                    :sort-dir="sortDir"
                    @sort="toggleSort"
                  />
                  <SortableTh
                    v-if="visitorColumnVisible('branch')"
                    label="Branch"
                    column-key="branch"
                    :sort-key="sortKey"
                    :sort-dir="sortDir"
                    @sort="toggleSort"
                  />
                  <th v-if="visitorColumnVisible('zone')" class="px-3 py-2 font-medium">
                    Zone
                  </th>
                  <SortableTh
                    v-if="visitorColumnVisible('age_group')"
                    label="Age group"
                    column-key="age_group"
                    :sort-key="sortKey"
                    :sort-dir="sortDir"
                    @sort="toggleSort"
                  />
                  <SortableTh
                    v-if="visitorColumnVisible('follow_up')"
                    label="Follow-up"
                    column-key="follow_up"
                    :sort-key="sortKey"
                    :sort-dir="sortDir"
                    @sort="toggleSort"
                  />
                  <SortableTh
                    v-if="visitorColumnVisible('status')"
                    label="Status"
                    column-key="status"
                    :sort-key="sortKey"
                    :sort-dir="sortDir"
                    @sort="toggleSort"
                  />
                  <th class="px-3 py-2"><span class="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr
                  v-for="visitor in sortedRows"
                  :key="visitor.id"
                  class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
                >
                  <td v-if="canUpdateVisitors" class="px-3 py-3">
                    <input
                      type="checkbox"
                      :aria-label="`Select ${name(visitor)}`"
                      :checked="selected.has(visitor.id)"
                      @change="toggleVisitor(visitor.id)"
                    />
                  </td>
                  <td v-if="visitorColumnVisible('visitor')" class="px-3 py-3">
                    <NuxtLink
                      :to="`/visitors/${visitor.id}`"
                      class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                    >
                      {{ name(visitor) }}
                    </NuxtLink>
                    <p class="text-xs text-gray-500 dark:text-gray-400">
                      {{ visitor.phone || visitor.email || 'No contact' }}
                    </p>
                  </td>
                  <td
                    v-if="visitorColumnVisible('phone')"
                    class="px-3 py-3 whitespace-nowrap text-gray-600 dark:text-gray-300"
                  >
                    <ContactLinks :phone="visitor.phone" />
                  </td>
                  <td
                    v-if="visitorColumnVisible('email')"
                    class="px-3 py-3 text-gray-600 dark:text-gray-300"
                  >
                    <a
                      v-if="visitor.email"
                      :href="`mailto:${visitor.email}`"
                      class="underline-offset-2 hover:underline"
                    >
                      {{ visitor.email }}
                    </a>
                    <span v-else>—</span>
                  </td>
                  <td
                    v-if="visitorColumnVisible('visit')"
                    class="px-3 py-3 text-gray-600 dark:text-gray-300"
                  >
                    {{ formatDate(visitor.visit_date) }}
                  </td>
                  <td
                    v-if="visitorColumnVisible('branch')"
                    class="px-3 py-3 text-gray-600 dark:text-gray-300"
                  >
                    {{ visitor.branch_name || '—' }}
                  </td>
                  <td
                    v-if="visitorColumnVisible('zone')"
                    class="px-3 py-3 text-gray-600 dark:text-gray-300"
                  >
                    {{ zoneNameForVisitor(visitor) || '—' }}
                  </td>
                  <td
                    v-if="visitorColumnVisible('age_group')"
                    class="px-3 py-3 capitalize text-gray-600 dark:text-gray-300"
                  >
                    {{ visitor.age_group }}
                  </td>
                  <td
                    v-if="visitorColumnVisible('follow_up')"
                    class="px-3 py-3 text-gray-600 dark:text-gray-300"
                  >
                    <p>{{ formatDate(visitor.next_follow_up_date) }}</p>
                    <p class="text-xs text-gray-500 dark:text-gray-400">
                      {{ visitor.follow_up_owner || 'Unassigned' }}
                    </p>
                    <UBadge
                      v-if="visitor.is_cross_branch_visit"
                      color="warning"
                      variant="subtle"
                      title="Member of another branch visiting for the first time"
                      class="mt-1"
                    >
                      Cross-branch visit
                    </UBadge>
                  </td>
                  <td v-if="visitorColumnVisible('status')" class="px-3 py-3">
                    <UBadge
                      :color="statusColor[visitor.status] ?? 'neutral'"
                      variant="subtle"
                    >
                      {{ visitor.status.replace(/_/g, ' ') }}
                    </UBadge>
                  </td>
                  <td class="px-3 py-3 text-right">
                    <UButton
                      :to="`/visitors/${visitor.id}`"
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      icon="i-lucide-arrow-right"
                      aria-label="Open visitor"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div v-if="total > limit" class="mt-4 flex items-center justify-between text-sm">
          <p class="text-gray-500 dark:text-gray-400">
            {{ total }} visitors · page {{ page }} of {{ pageCount }}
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
    </section>

    <section v-if="tab === 'funnel'" aria-label="Newcomer funnel">
      <VisitorFunnelPanel />
    </section>

    <VisitorFormModal
      v-model:open="showForm"
      :branches="branches.data.value ?? []"
      @saved="refresh()"
    />
  </div>
</template>
