<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { BranchSummary, Paginated } from '~/types/portal'
import type { FinancialRecordRow } from '~/types/finance'

/* Embedded view — chrome is owned by /finance. */

const api = useApi()
const permissions = usePermissions()
const route = useRoute()

function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}

const status = ref(queryParam('status') ?? 'all')
const branch = ref(queryParam('branch') ?? 'all')
const zoneId = ref(queryParam('zone') ?? '')
const areaId = ref(queryParam('area') ?? '')
const month = ref(queryParam('month') ?? '')
const year = ref(queryParam('year') ?? 'all')
const page = ref(1)
const limit = 25

watch([status, branch, month, year, zoneId, areaId], () => {
  page.value = 1
})

/** Same-page strip navigation (AFC-588): query-only link, sync the filters. */
watch(
  () => route.query,
  (next: typeof route.query) => {
    const statusNext = typeof next.status === 'string' ? next.status : null
    status.value = statusNext ?? 'all'
  },
)

const query = computed(() => ({
  page: page.value,
  limit,
  ...(status.value !== 'all' ? { status: status.value } : {}),
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
  ...(zoneId.value ? { zone: zoneId.value } : {}),
  ...(areaId.value ? { area: areaId.value } : {}),
  ...(month.value ? { month: month.value } : {}),
  ...(year.value !== 'all' ? { year: year.value } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'finance-records-list',
  () =>
    api.get<Paginated<FinancialRecordRow>>('/api/finance/records', {
      query: query.value,
    }),
  { watch: [query] },
)

const branches = await useAsyncData('finance-records-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)
const zones = await useAsyncData('finance-records-zones', () =>
  api.get<Array<{ id: string; name: string }>>('/api/zones'),
)
const areas = await useAsyncData('finance-records-areas', () =>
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

let recordCascadeLock = false
function withRecordCascadeLock(fn: () => void): void {
  recordCascadeLock = true
  fn()
  void nextTick(() => {
    recordCascadeLock = false
  })
}
watch(areaId, (next: string, prev: string) => {
  if (recordCascadeLock || next === prev) return
  withRecordCascadeLock(() => {
    zoneId.value = ''
    branch.value = 'all'
  })
})
watch(zoneId, (next: string, prev: string) => {
  if (recordCascadeLock || next === prev) return
  withRecordCascadeLock(() => {
    branch.value = 'all'
  })
})

const showFilters = ref(
  status.value !== 'all' ||
    branch.value !== 'all' ||
    Boolean(zoneId.value || areaId.value || month.value) ||
    year.value !== 'all',
)
const activeFilterCount = computed(
  () =>
    (status.value !== 'all' ? 1 : 0) +
    (branch.value !== 'all' ? 1 : 0) +
    (zoneId.value ? 1 : 0) +
    (areaId.value ? 1 : 0) +
    (month.value ? 1 : 0) +
    (year.value !== 'all' ? 1 : 0),
)

/** Table columns (board Dec 2026): toggleable; CSV export is server-side. */
const recordColumns: TableColumnDef<FinancialRecordRow>[] = [
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'month', label: 'Month', value: (r) => r.month ?? '' },
  { key: 'income', label: 'Income', value: (r) => r.income ?? '' },
  { key: 'intervention', label: 'Intervention', value: (r) => r.intervention ?? '' },
  { key: 'faith_city', label: 'Faith City', value: (r) => r.faith_city ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status },
]
const { visibleKeys: recordVisibleKeys, isVisible: recordColumnVisible } =
  useColumnVisibility('finance-records', recordColumns)

const rows = computed<FinancialRecordRow[]>(
  () => (data.value?.data as FinancialRecordRow[] | undefined) ?? [],
)
const total = computed(() => data.value?.meta.total ?? 0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

/* ---- Bulk selection + group actions (board request Dec 2026) ---- */
const selected = ref<Set<string>>(new Set())
const bulkBusy = ref(false)
const bulkError = ref('')
const bulkDone = ref('')
const canUpdate = computed(() =>
  permissions.can(COLLECTIONS.branchFinancialRecords, 'update'),
)
const selectableRows = computed<FinancialRecordRow[]>(() =>
  canUpdate.value
    ? rows.value.filter((row: FinancialRecordRow) => row.status !== 'confirmed')
    : [],
)
const allSelected = computed(
  () =>
    selectableRows.value.length > 0 &&
    selectableRows.value.every((row: FinancialRecordRow) => selected.value.has(row.id)),
)
function toggleRow(id: string): void {
  const next = new Set(selected.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  selected.value = next
}
function toggleAll(): void {
  if (allSelected.value) selected.value = new Set()
  else
    selected.value = new Set(
      selectableRows.value.map((row: FinancialRecordRow) => row.id),
    )
}
async function bulkTransition(status: 'submitted' | 'confirmed'): Promise<void> {
  const ids = [...selected.value]
  if (ids.length === 0 || bulkBusy.value) return
  bulkBusy.value = true
  bulkError.value = ''
  bulkDone.value = ''
  let ok = 0
  const failed: string[] = []
  for (const id of ids) {
    try {
      // The PATCH validates transitions server-side (audited actor stamp),
      // so ineligible rows surface here and are reported, never guessed.
      await api.patch(`/api/finance/records/${id}`, { status })
      ok += 1
    } catch {
      failed.push(id)
    }
  }
  selected.value = new Set(failed)
  bulkDone.value = `${ok} record${ok === 1 ? '' : 's'} ${status}.`
  if (failed.length > 0) {
    bulkError.value = `${failed.length} record${failed.length === 1 ? '' : 's'} could not move to ${status} — check their current status.`
  }
  await refresh()
  bulkBusy.value = false
}
const bulkConfirm = () => bulkTransition('confirmed')
const bulkSubmit = () => bulkTransition('submitted')

/** Dashboard strip (AFC-588): figures from list-meta counts, no new backend. */
async function countRecords(params: Record<string, string>): Promise<number> {
  const res = await api.get<Paginated<FinancialRecordRow>>('/api/finance/records', {
    query: { page: 1, limit: 1, ...params },
  })
  return res.meta.total
}

const { data: stripCounts } = await useAsyncData('finance-records-strip', () =>
  Promise.all([
    countRecords({}),
    countRecords({ status: 'draft' }),
    countRecords({ status: 'submitted' }),
    countRecords({ status: 'confirmed' }),
  ]),
)

const stripItems = computed(() => [
  {
    label: 'Records',
    value: stripCounts.value?.[0] ?? null,
    to: '/finance/records?status=all',
    hint: 'Open filtered list',
  },
  {
    label: 'Draft',
    value: stripCounts.value?.[1] ?? null,
    to: '/finance/records?status=draft',
    hint: 'Open filtered list',
  },
  {
    label: 'Submitted',
    value: stripCounts.value?.[2] ?? null,
    to: '/finance/records?status=submitted',
    hint: 'Open filtered list',
  },
  {
    label: 'Confirmed',
    value: stripCounts.value?.[3] ?? null,
    to: '/finance/records?status=confirmed',
    hint: 'Open filtered list',
  },
])

const statusOptions = [
  { label: 'All statuses', value: 'all' },
  { label: 'Draft', value: 'draft' },
  { label: 'Submitted', value: 'submitted' },
  { label: 'Confirmed', value: 'confirmed' },
]
const currentYear = new Date().getFullYear()
const yearOptions = [
  { label: 'All years', value: 'all' },
  ...[0, 1, 2, 3].map((offset) => ({
    label: String(currentYear - offset),
    value: String(currentYear - offset),
  })),
]

const branchOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const amountsVisible = computed(() =>
  permissions.isFieldVisible(COLLECTIONS.branchFinancialRecords, 'income'),
)

function formatMoney(value: string | null): string {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return '—'
  return `₦${parsed.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatMonth(value: string): string {
  return value.slice(0, 7)
}

const statusColor: Record<string, 'success' | 'warning' | 'neutral' | 'info'> = {
  draft: 'neutral',
  submitted: 'warning',
  confirmed: 'success',
}
</script>

<template>
  <div>
    <UAlert
      v-if="!amountsVisible"
      class="mb-4"
      color="warning"
      variant="subtle"
      icon="i-lucide-shield-alert"
      title="Amounts hidden on this account"
      description="Capture amounts are limited to branch, area and super administrators (data-model §11.1). This account sees statuses and its own rows."
    />

    <DashboardStrip :items="stripItems" />

    <UCard>
      <div class="flex flex-wrap items-center gap-2">
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-sliders-horizontal"
          :label="activeFilterCount > 0 ? `Filters (${activeFilterCount})` : 'Filters'"
          :aria-expanded="showFilters"
          aria-label="Toggle filters"
          @click="showFilters = !showFilters"
        />
        <ColumnVisibilityMenu v-model="recordVisibleKeys" :columns="recordColumns" />
        <UButton
          label="Export CSV"
          icon="i-lucide-download"
          color="neutral"
          variant="outline"
          :to="{ path: '/api/finance/records/export.csv', query: query }"
        />
      </div>
      <div v-if="showFilters" class="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <USelect
          v-model="status"
          :items="statusOptions"
          class="w-full"
          aria-label="Filter by status"
        />
        <EntitySelect
          v-model="branch"
          :items="branchOptions"
          placeholder="Select branch…"
          class="w-full"
          aria-label="Filter by branch"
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
        <UInput v-model="month" type="month" aria-label="Filter by month" />
        <USelect
          v-model="year"
          :items="yearOptions"
          class="w-full"
          aria-label="Filter by year"
        />
      </div>

      <UAlert
        v-if="error"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Could not load financial records"
        :description="error.message"
      />

      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="mt-8 flex justify-center py-10"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <EmptyState
        v-else-if="rows.length === 0"
        title="No financial records match these filters"
        description="Capture a month's income and allocations to open the record."
      >
        <PermissionGate :collection="COLLECTIONS.branchFinancialRecords" action="create">
          <UButton class="mt-4" label="New record" to="/finance/records/new" />
        </PermissionGate>
      </EmptyState>

      <div v-else>
        <div
          v-if="canUpdate && selected.size > 0"
          class="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm dark:border-gray-800 dark:bg-gray-900/60"
        >
          <span class="font-medium">{{ selected.size }} selected</span>
          <UButton
            size="sm"
            color="success"
            variant="outline"
            icon="i-lucide-check-check"
            label="Confirm selected"
            :loading="bulkBusy"
            @click="bulkConfirm"
          />
          <UButton
            size="sm"
            color="neutral"
            variant="outline"
            icon="i-lucide-send"
            label="Submit selected"
            :loading="bulkBusy"
            @click="bulkSubmit"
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
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th v-if="canUpdate" class="px-3 py-2 font-medium">
                  <input
                    type="checkbox"
                    aria-label="Select all eligible records on this page"
                    :checked="allSelected"
                    @change="toggleAll"
                  />
                </th>
                <th v-if="recordColumnVisible('branch')" class="px-3 py-2 font-medium">
                  Branch
                </th>
                <th v-if="recordColumnVisible('month')" class="px-3 py-2 font-medium">
                  Month
                </th>
                <th
                  v-if="amountsVisible && recordColumnVisible('income')"
                  class="px-3 py-2 font-medium"
                >
                  Income
                </th>
                <th
                  v-if="amountsVisible && recordColumnVisible('intervention')"
                  class="px-3 py-2 font-medium"
                >
                  Intervention
                </th>
                <th
                  v-if="amountsVisible && recordColumnVisible('faith_city')"
                  class="px-3 py-2 font-medium"
                >
                  Faith City
                </th>
                <th v-if="recordColumnVisible('status')" class="px-3 py-2 font-medium">
                  Status
                </th>
                <th class="px-3 py-2"><span class="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="record in rows"
                :key="record.id"
                class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
              >
                <td v-if="canUpdate" class="px-3 py-3">
                  <input
                    v-if="record.status !== 'confirmed'"
                    type="checkbox"
                    :aria-label="`Select ${record.branch_name || 'record'} ${formatMonth(record.month)}`"
                    :checked="selected.has(record.id)"
                    @change="toggleRow(record.id)"
                  />
                </td>
                <td
                  v-if="recordColumnVisible('branch')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ record.branch_name || 'No branch' }}
                </td>
                <td
                  v-if="recordColumnVisible('month')"
                  class="px-3 py-3 font-mono text-xs text-gray-600 dark:text-gray-300"
                >
                  {{ formatMonth(record.month) }}
                </td>
                <td
                  v-if="amountsVisible && recordColumnVisible('income')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ formatMoney(record.income) }}
                </td>
                <td
                  v-if="amountsVisible && recordColumnVisible('intervention')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ formatMoney(record.intervention) }}
                </td>
                <td
                  v-if="amountsVisible && recordColumnVisible('faith_city')"
                  class="px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ formatMoney(record.faith_city) }}
                </td>
                <td v-if="recordColumnVisible('status')" class="px-3 py-3">
                  <UBadge
                    :color="statusColor[record.status] ?? 'neutral'"
                    variant="subtle"
                  >
                    {{ record.status }}
                  </UBadge>
                </td>
                <td class="px-3 py-3 text-right">
                  <UButton
                    :to="`/finance/records/${record.id}`"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-chevron-right"
                    aria-label="Open record"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div v-if="pageCount > 1" class="mt-4 flex items-center justify-between">
        <p class="text-sm text-gray-500">{{ total }} records</p>
        <UPagination
          v-model:page="page"
          :total="total"
          :page-count="limit"
          @update:page="refresh"
        />
      </div>
    </UCard>
  </div>
</template>
