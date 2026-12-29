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

    <div v-if="pending && !report" class="flex justify-center py-10">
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
          <div>
            <h2 class="text-sm font-semibold">
              Special programmes tracking — {{ report.month }} — grouped by programme type
            </h2>
            <p class="text-xs text-gray-500">
              Branch coverage per special programme type. Missing branches are branches in
              scope with no submission for that programme type this month.
            </p>
          </div>
        </template>
        <div class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th class="px-2 py-2 font-medium">Programme type</th>
                <th class="px-2 py-2 text-right font-medium">Submissions</th>
                <th class="px-2 py-2 text-right font-medium">Branches with data</th>
                <th class="px-2 py-2 text-right font-medium">Branches missing data</th>
                <th class="px-2 py-2 font-medium">Missing branches</th>
                <th class="px-2 py-2 text-right font-medium">Attendance</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in rows" :key="row.programme">
                <td class="px-2 py-2 font-medium">{{ row.label }}</td>
                <td class="px-2 py-2 text-right tabular-nums">
                  {{ formatInt(row.submissions) }}
                </td>
                <td class="px-2 py-2 text-right tabular-nums">
                  {{ formatInt(row.branches_with_data) }}
                </td>
                <td class="px-2 py-2 text-right tabular-nums">
                  <UBadge
                    :color="row.branches_missing === 0 ? 'success' : 'warning'"
                    variant="subtle"
                    size="xs"
                  >
                    {{ formatInt(row.branches_missing) }}
                  </UBadge>
                </td>
                <td class="max-w-md px-2 py-2 text-xs text-gray-600 dark:text-gray-300">
                  <template v-if="row.missing_branches.length === 0">
                    All branches have data.
                  </template>
                  <template v-else>
                    {{ row.missing_branches.join(', ') }}
                  </template>
                </td>
                <td class="px-2 py-2 text-right tabular-nums">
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
