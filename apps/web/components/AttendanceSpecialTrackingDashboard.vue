<script setup lang="ts">
import { formatInt } from '~/utils/format'

interface SpecialTrackingRow {
  programme: string
  label: string
  submissions: number
  branches_with_data: number
  branches_missing: number
  missing_branches: string[]
  attendance_total: number
}
interface TrackingResponse {
  data: {
    month: string
    branches: Array<{ id: string; name: string }>
    special_tracking: SpecialTrackingRow[]
  }
}

const api = useApi()
const pageScope = ref({ area: '', zone: '', branch: '' })
const month = ref(new Date().toISOString().slice(0, 7))
const onlyWithData = ref(false)
const query = computed(() => ({
  month: month.value,
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
}))
const { data, pending, error, refresh } = await useAsyncData(
  'attendance-special-tracking-dashboard',
  () =>
    api.get<TrackingResponse>('/api/attendance/tracking', {
      query: query.value,
    }),
  { watch: [query] },
)
const report = computed(() => data.value?.data ?? null)
const rows = computed<SpecialTrackingRow[]>(() => {
  const list: SpecialTrackingRow[] = report.value?.special_tracking ?? []
  return onlyWithData.value
    ? list.filter((row: SpecialTrackingRow) => row.submissions > 0)
    : list
})
const trackingColumns: TableColumnDef<SpecialTrackingRow>[] = [
  { key: 'programme', label: 'Programme type', value: (r) => r.label },
  { key: 'submissions', label: 'Submissions', value: (r) => r.submissions },
  {
    key: 'branches_with_data',
    label: 'Branches with data',
    value: (r) => r.branches_with_data,
  },
  {
    key: 'branches_missing',
    label: 'Branches missing data',
    value: (r) => r.branches_missing,
  },
  {
    key: 'missing_branches',
    label: 'Missing branches',
    value: (r) => r.missing_branches.join(', '),
  },
  { key: 'attendance_total', label: 'Attendance', value: (r) => r.attendance_total },
]
const { visibleKeys: trackingVisibleKeys, isVisible: trackingColumnVisible } =
  useColumnVisibility('attendance-special-tracking', trackingColumns)
const sortKey = ref<string | null>(null)
const sortDir = ref<'asc' | 'desc'>('asc')
function toggleSort(key: string): void {
  if (sortKey.value === key) sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  else {
    sortKey.value = key
    sortDir.value = 'asc'
  }
}
function sortValue(row: SpecialTrackingRow, key: string): string | number {
  switch (key) {
    case 'programme':
      return row.label
    case 'submissions':
      return row.submissions
    case 'branches_with_data':
      return row.branches_with_data
    case 'branches_missing':
      return row.branches_missing
    case 'missing_branches':
      return row.missing_branches.join(', ')
    default:
      return row.attendance_total
  }
}
const sortedRows = computed<SpecialTrackingRow[]>(() => {
  const list = [...rows.value]
  const key = sortKey.value
  if (!key) return list
  const dir = sortDir.value === 'asc' ? 1 : -1
  return list.sort((a, b) => {
    const av = sortValue(a, key)
    const bv = sortValue(b, key)
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir
    return String(av).localeCompare(String(bv)) * dir
  })
})
const totals = computed(() => {
  const list: SpecialTrackingRow[] = report.value?.special_tracking ?? []
  return {
    programmesWithData: list.filter((row: SpecialTrackingRow) => row.submissions > 0)
      .length,
    submissions: list.reduce(
      (sum: number, row: SpecialTrackingRow) => sum + row.submissions,
      0,
    ),
    missing: list.reduce(
      (sum: number, row: SpecialTrackingRow) => sum + row.branches_missing,
      0,
    ),
    branches: report.value?.branches.length ?? 0,
  }
})
</script>

<template>
  <div>
    <UCard class="mb-4">
      <PageFilterBar v-model:scope="pageScope" class="mb-3" />
      <div class="flex flex-wrap items-end gap-3">
        <UFormField label="Month">
          <UInput v-model="month" type="month" class="w-48" />
        </UFormField>
        <label class="flex items-center gap-2 pb-2 text-sm">
          <UCheckbox v-model="onlyWithData" />
          Only programme types with data
        </label>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          :loading="pending"
          @click="refresh()"
        />
      </div>
    </UCard>

    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not load special programmes tracking"
      :description="error.message"
    />

    <div
      v-if="pending && !report"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else-if="report">
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <ScoreCard
          label="Branches in scope"
          :value="formatInt(totals.branches)"
          accent="blue"
        />
        <ScoreCard
          label="Programme types with data"
          :value="formatInt(totals.programmesWithData)"
          accent="green"
        />
        <ScoreCard
          label="Special submissions"
          :value="formatInt(totals.submissions)"
          accent="teal"
        />
        <ScoreCard
          label="Missing branch entries"
          :value="formatInt(totals.missing)"
          accent="amber"
        />
      </div>

      <UCard class="mt-4">
        <template #header>
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold">
                Special programmes tracking — {{ report.month }} — grouped by programme
                type
              </h2>
              <p class="text-xs text-gray-500">
                Branch coverage per special programme type. Missing branches are branches
                in scope with no submission for that programme type this month.
              </p>
            </div>
            <ColumnVisibilityMenu
              v-model="trackingVisibleKeys"
              :columns="trackingColumns"
            />
          </div>
        </template>
        <div class="overflow-x-auto">
          <table v-table-standard class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <SortableTh
                  v-if="trackingColumnVisible('programme')"
                  label="Programme type"
                  column-key="programme"
                  :sort-key="sortKey"
                  :sort-dir="sortDir"
                  @sort="toggleSort"
                />
                <SortableTh
                  v-if="trackingColumnVisible('submissions')"
                  label="Submissions"
                  column-key="submissions"
                  :sort-key="sortKey"
                  :sort-dir="sortDir"
                  @sort="toggleSort"
                />
                <SortableTh
                  v-if="trackingColumnVisible('branches_with_data')"
                  label="Branches with data"
                  column-key="branches_with_data"
                  :sort-key="sortKey"
                  :sort-dir="sortDir"
                  @sort="toggleSort"
                />
                <SortableTh
                  v-if="trackingColumnVisible('branches_missing')"
                  label="Branches missing data"
                  column-key="branches_missing"
                  :sort-key="sortKey"
                  :sort-dir="sortDir"
                  @sort="toggleSort"
                />
                <SortableTh
                  v-if="trackingColumnVisible('missing_branches')"
                  label="Missing branches"
                  column-key="missing_branches"
                  :sort-key="sortKey"
                  :sort-dir="sortDir"
                  @sort="toggleSort"
                />
                <SortableTh
                  v-if="trackingColumnVisible('attendance_total')"
                  label="Attendance"
                  column-key="attendance_total"
                  :sort-key="sortKey"
                  :sort-dir="sortDir"
                  @sort="toggleSort"
                />
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in sortedRows" :key="row.programme">
                <td
                  v-if="trackingColumnVisible('programme')"
                  class="px-2 py-2 font-medium"
                >
                  {{ row.label }}
                </td>
                <td
                  v-if="trackingColumnVisible('submissions')"
                  class="px-2 py-2 text-right tabular-nums"
                >
                  {{ formatInt(row.submissions) }}
                </td>
                <td
                  v-if="trackingColumnVisible('branches_with_data')"
                  class="px-2 py-2 text-right tabular-nums"
                >
                  {{ formatInt(row.branches_with_data) }}
                </td>
                <td
                  v-if="trackingColumnVisible('branches_missing')"
                  class="px-2 py-2 text-right tabular-nums"
                >
                  <UBadge
                    :color="row.branches_missing === 0 ? 'success' : 'warning'"
                    variant="subtle"
                    size="xs"
                  >
                    {{ formatInt(row.branches_missing) }}
                  </UBadge>
                </td>
                <td
                  v-if="trackingColumnVisible('missing_branches')"
                  class="max-w-md px-2 py-2 text-xs text-gray-600 dark:text-gray-300"
                >
                  <template v-if="row.missing_branches.length === 0">
                    All branches have data.
                  </template>
                  <template v-else>
                    {{ row.missing_branches.join(', ') }}
                  </template>
                </td>
                <td
                  v-if="trackingColumnVisible('attendance_total')"
                  class="px-2 py-2 text-right tabular-nums"
                >
                  {{ formatInt(row.attendance_total) }}
                </td>
              </tr>
            </tbody>
          </table>
          <p v-if="rows.length === 0" class="mt-3 text-sm text-gray-500">
            No special programme types match this view.
          </p>
        </div>
      </UCard>
    </template>
  </div>
</template>
