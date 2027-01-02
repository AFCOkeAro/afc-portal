<script setup lang="ts">
import { BLESSING_TYPES, COLLECTIONS } from '@afc/shared'
import type { BlessingBreakdownRow, BlessingRow, BranchSummary } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const showForm = ref(false)
/** AFC-897: the Forms hub links here with ?new=1 to open the create form directly. */
onMounted(() => {
  if (route.query.new !== undefined) showForm.value = true
})

function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}

const branch = ref(queryParam('branch') ?? 'all')
const zone = ref(queryParam('zone') ?? 'all')
const blessingType = ref(queryParam('blessing_type') ?? queryParam('type') ?? 'all')
// Default window = full imported history: the backfilled blessing rows are
// 2024-2025, so a current-month default read as blank (Dec 2026 convention:
// defaults land on data).
const period = ref(queryParam('period') ?? 'custom')
const dateFrom = ref(queryParam('date_from') ?? '2024-01-01')
const dateTo = ref(queryParam('date_to') ?? '')
const sort = ref(queryParam('sort') ?? '-service_date')
const compare = ref(queryParam('compare_prior_year') === 'true')
const page = ref(1)
const limit = 25

watch([branch, zone, blessingType, period, dateFrom, dateTo, sort, compare], () => {
  page.value = 1
})

interface BlessingsCompare {
  from: string
  to: string
  total: number
  has_data: boolean
  delta_total: number
}

interface BlessingsResponse {
  data: BlessingRow[]
  meta: { total: number; page: number; limit: number }
  breakdown: BlessingBreakdownRow[]
  compare: BlessingsCompare | null
}

const query = computed(() => ({
  page: page.value,
  limit,
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
  ...(zone.value !== 'all' ? { zone: zone.value } : {}),
  ...(blessingType.value !== 'all' ? { blessing_type: blessingType.value } : {}),
  period: period.value,
  ...(dateFrom.value ? { date_from: dateFrom.value } : {}),
  ...(dateTo.value ? { date_to: dateTo.value } : {}),
  sort: sort.value,
  ...(compare.value ? { compare_prior_year: 'true' } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'blessings-list',
  () => api.get<BlessingsResponse>('/api/blessings', { query: query.value }),
  { watch: [query] },
)

const branches = await useAsyncData('blessings-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)

const zones = await useAsyncData('blessings-zones', () =>
  api.get<Array<{ id: string; name: string }>>('/api/zones'),
)

const servicesList = await useAsyncData('blessings-services', () =>
  api.get<{
    data: Array<{
      id: string
      service_date: string
      theme: string | null
      service_type: string
    }>
  }>('/api/services', { query: { limit: 50 } }),
)

const eventsList = await useAsyncData('blessings-events', () =>
  api.get<{ data: Array<{ id: string; title: string }> }>('/api/events', {
    query: { limit: 50 },
  }),
)

const serviceOptions = computed(() =>
  (servicesList.data.value?.data ?? []).map((row) => ({
    label: `${row.service_date} · ${row.theme || row.service_type}`,
    value: String(row.id),
  })),
)

const eventOptions = computed(() =>
  (eventsList.data.value?.data ?? []).map((row) => ({
    label: row.title,
    value: String(row.id),
  })),
)

const csvHref = computed(() => {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(query.value)) {
    if (key === 'page' || key === 'limit') continue
    params.set(key, String(value))
  }
  return `/api/blessings/reports.csv?${params.toString()}`
})

const rows = computed<BlessingRow[]>(
  () => (data.value?.data as BlessingRow[] | undefined) ?? [],
)
const total = computed(() => data.value?.meta.total ?? 0)
const breakdown = computed(() => data.value?.breakdown ?? [])
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))
const grandTotal = computed(() =>
  breakdown.value.reduce(
    (sum: number, group: BlessingBreakdownRow) => sum + group.count,
    0,
  ),
)

const { data: pivotData } = await useAsyncData(
  'blessings-pivot',
  () =>
    api.get<{ data: Array<Record<string, unknown>> }>('/api/blessings', {
      query: { ...query.value, limit: 2000 },
    }),
  { watch: [query] },
)
const pivotRows = computed(() => pivotData.value?.data ?? [])

const TYPES = [
  { key: 'salvation', label: 'Salvation' },
  { key: 'sanctification', label: 'Sanctification' },
  { key: 'baptism_holy_ghost', label: 'Baptism HS' },
  { key: 'reanointing', label: 'Re-anointing' },
  { key: 'healing', label: 'Healing' },
  { key: 'other', label: 'Other' },
] as const

/** Branch pivot (board request Dec 2026): one row per branch, a column per
 * blessing type, a grand total — from the same filtered rows the CSV uses. */
interface BlessingPivotRow {
  branch: string
  counts: Record<string, number>
  total: number
}

const pivot = computed<BlessingPivotRow[]>(() => {
  const byBranch = new Map<
    string,
    { branch: string; counts: Record<string, number>; total: number }
  >()
  for (const row of pivotRows.value as Array<Record<string, unknown>>) {
    const key = String(row.branch ?? 'unassigned')
    const entry = byBranch.get(key) ?? {
      branch: String(row.branch_name ?? 'No branch'),
      counts: {},
      total: 0,
    }
    const type = String(row.blessing_type ?? 'other')
    const value = Number(row.count ?? 0)
    entry.counts[type] = (entry.counts[type] ?? 0) + value
    entry.total += value
    byBranch.set(key, entry)
  }
  return [...byBranch.values()].sort((a, b) => b.total - a.total)
})
const pivotTotal = computed(() =>
  pivot.value.reduce((sum: number, row: BlessingPivotRow) => sum + row.total, 0),
)

/** Pivot columns (board Dec 2026): toggleable per blessing type. */
const blessingPivotColumns: TableColumnDef<BlessingPivotRow>[] = [
  { key: 'branch', label: 'Branch', value: (r) => r.branch },
  ...TYPES.map((type) => ({
    key: type.key,
    label: type.label,
    value: (r: BlessingPivotRow) => r.counts[type.key] ?? 0,
  })),
  { key: 'total', label: 'Total', value: (r) => r.total },
]
const { visibleKeys: blessingPivotVisibleKeys, isVisible: blessingPivotColumnVisible } =
  useColumnVisibility('blessings-pivot', blessingPivotColumns)
const visibleBlessingTypes = computed(() =>
  TYPES.filter((type) => blessingPivotColumnVisible(type.key)),
)

const branchOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const zoneOptions = computed(() => [
  { label: 'All zones', value: 'all' },
  ...(zones.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const typeOptions = [
  { label: 'Any blessing type', value: 'all' },
  ...BLESSING_TYPES.map((value) => ({ label: value.replace(/_/g, ' '), value })),
]

const periodOptions = [
  { label: 'This week', value: 'weekly' },
  { label: 'This month', value: 'monthly' },
  { label: 'This quarter', value: 'quarterly' },
  { label: 'This year', value: 'yearly' },
  { label: 'Custom range', value: 'custom' },
]

const sortOptions = [
  { label: 'Newest first', value: '-service_date' },
  { label: 'Oldest first', value: 'service_date' },
  { label: 'Largest total', value: '-total_count' },
  { label: 'Smallest total', value: 'total_count' },
  { label: 'By type', value: 'blessing_type' },
]
</script>

<template>
  <div>
    <PageHeader
      title="Blessings"
      description="Salvation, sanctification, Holy-Ghost baptism, reanointing, healing and other blessings per service."
    >
      <template #actions>
        <ColumnVisibilityMenu
          v-model="blessingPivotVisibleKeys"
          :columns="blessingPivotColumns"
        />
        <UButton
          :to="csvHref"
          external
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
        />
        <PermissionGate :collection="COLLECTIONS.blessings" action="create">
          <UButton
            label="Record blessings"
            icon="i-lucide-plus"
            @click="showForm = true"
          />
        </PermissionGate>
      </template>
    </PageHeader>
    <SectionHubTabs group="reports" active="/blessings" />

    <CustomFormRenderer module="blessings" class="mt-4" />

    <div
      v-if="breakdown.length > 0"
      class="mb-4 grid gap-4 sm:grid-cols-3 xl:grid-cols-6"
    >
      <StatCard
        label="Total"
        :value="grandTotal"
        :hint="
          data?.compare?.has_data
            ? `Prior year: ${data.compare.total} (${data.compare.from} to ${data.compare.to}, Δ ${data.compare.delta_total >= 0 ? '+' : ''}${data.compare.delta_total})`
            : `${total} records in this filter`
        "
      />
      <StatCard
        v-for="group in breakdown"
        :key="group.blessing_type"
        :label="group.blessing_type.replace(/_/g, ' ')"
        :value="group.count"
        :hint="`${group.count} recorded`"
      />
    </div>

    <UCard>
      <div class="grid gap-3 sm:grid-cols-3 xl:grid-cols-6">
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
          v-model="blessingType"
          :items="typeOptions"
          class="w-full"
          aria-label="Filter by blessing type"
        />
        <USelect
          v-model="period"
          :items="periodOptions"
          class="w-full"
          aria-label="Filter by period"
        />
        <USelect
          v-model="sort"
          :items="sortOptions"
          class="w-full"
          aria-label="Sort blessings"
        />
        <UInput
          v-model="dateFrom"
          type="date"
          class="w-full"
          aria-label="Custom range start"
          :disabled="period !== 'custom'"
        />
        <UInput
          v-model="dateTo"
          type="date"
          class="w-full"
          aria-label="Custom range end"
          :disabled="period !== 'custom'"
        />
        <UFormField label="Compare with prior year">
          <USwitch v-model="compare" />
        </UFormField>
      </div>

      <UAlert
        v-if="error"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Could not load blessings"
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
        title="No blessings match these filters"
        description="Record the first blessing for this service."
      >
        <PermissionGate :collection="COLLECTIONS.blessings" action="create">
          <UButton class="mt-4" label="Record blessings" @click="showForm = true" />
        </PermissionGate>
      </EmptyState>

      <div v-else class="mt-4 overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <th
                v-if="blessingPivotColumnVisible('branch')"
                class="px-3 py-2 font-medium"
              >
                Branch
              </th>
              <th
                v-for="type in visibleBlessingTypes"
                :key="type.key"
                class="px-3 py-2 font-medium"
              >
                {{ type.label }}
              </th>
              <th
                v-if="blessingPivotColumnVisible('total')"
                class="px-3 py-2 font-medium"
              >
                Total
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="row in pivot"
              :key="row.branch"
              class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <td
                v-if="blessingPivotColumnVisible('branch')"
                class="px-3 py-3 font-medium text-gray-900 dark:text-white"
              >
                {{ row.branch }}
              </td>
              <td
                v-for="type in visibleBlessingTypes"
                :key="type.key"
                class="px-3 py-3 tabular-nums text-gray-600 dark:text-gray-300"
              >
                {{
                  row.counts[type.key]
                    ? row.counts[type.key].toLocaleString('en-US')
                    : '·'
                }}
              </td>
              <td
                v-if="blessingPivotColumnVisible('total')"
                class="px-3 py-3 font-semibold tabular-nums"
              >
                {{ row.total.toLocaleString('en-US') }}
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="border-t border-gray-200 font-semibold dark:border-gray-800">
              <td v-if="blessingPivotColumnVisible('branch')" class="px-3 py-2">
                All branches
              </td>
              <td
                v-for="type in visibleBlessingTypes"
                :key="type.key"
                class="px-3 py-2 tabular-nums"
              >
                {{
                  pivot
                    .reduce(
                      (sum: number, row: BlessingPivotRow) =>
                        sum + (row.counts[type.key] ?? 0),
                      0,
                    )
                    .toLocaleString('en-US')
                }}
              </td>
              <td
                v-if="blessingPivotColumnVisible('total')"
                class="px-3 py-2 tabular-nums"
              >
                {{ pivotTotal.toLocaleString('en-US') }}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>

      <div v-if="total > limit" class="mt-4 flex items-center justify-between text-sm">
        <p class="text-gray-500 dark:text-gray-400">
          {{ total }} records · page {{ page }} of {{ pageCount }}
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

    <BlessingFormModal
      v-model:open="showForm"
      :branches="branches.data.value ?? []"
      :services="serviceOptions"
      :events-list="eventOptions"
      @saved="refresh()"
    />
  </div>
</template>
