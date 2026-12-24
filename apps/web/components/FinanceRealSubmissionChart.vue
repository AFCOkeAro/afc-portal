<script setup lang="ts">
interface ChartWeek {
  week_no: number
  week_date: string
  state: string
  row_id: string | null
}
interface ChartMonth {
  month: string
  label: string
  weeks: ChartWeek[]
}
interface ChartBranch {
  branch: string
  branch_name: string
  zone: string | null
  zone_name: string | null
  months: ChartMonth[]
}
interface ChartPayload {
  year: number
  months: Array<{ month: string; label: string; full_label: string; sundays: string[] }>
  branches: ChartBranch[]
}

const api = useApi()
const route = useRoute()
const now = new Date()
const year = ref(Number(route.query.year) || now.getFullYear())
const zone = ref('')
const area = ref('')
const branch = ref('all')
const pendingOnly = ref(false)
const { branchOptions } = useBranchOptions()
const { data: zonesData } = await useAsyncData('finance-submission-zones', () =>
  api.get<Array<{ id: string; name: string }>>('/api/zones').catch(() => []),
)
const { data: areasData } = await useAsyncData('finance-submission-areas', () =>
  api.get<Array<{ id: string; name: string }>>('/api/areas').catch(() => []),
)
const zoneOptions = computed(() => [
  { label: 'All zones', value: '' },
  ...(zonesData.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])
const areaOptions = computed(() => [
  { label: 'All areas', value: '' },
  ...(areasData.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])
const branchFilterOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...branchOptions.value,
])
const query = computed(() => ({
  year: String(year.value),
  ...(zone.value ? { zone: zone.value } : {}),
  ...(area.value ? { area: area.value } : {}),
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
}))
const { data, pending, error, refresh } = await useAsyncData(
  'finance-submission-chart-matrix',
  () =>
    api.get<{ data: ChartPayload }>('/api/finance/submission-chart', {
      query: query.value,
    }),
  { watch: [query] },
)
const payload = computed<ChartPayload | null>(() => data.value?.data ?? null)
const months = computed(() => payload.value?.months ?? [])
const branches = computed(() => {
  const rows = payload.value?.branches ?? []
  if (!pendingOnly.value) return rows
  return rows.filter((row: ChartBranch) =>
    row.months.some((month: ChartMonth) =>
      month.weeks.some((week: ChartWeek) =>
        ['missing', 'submitted', 'draft', 'pending_approval', 'rejected'].includes(
          week.state,
        ),
      ),
    ),
  )
})
const legend = [
  { state: 'confirmed', label: 'Confirmed', cls: 'bg-emerald-500' },
  { state: 'submitted', label: 'Submitted', cls: 'bg-amber-400' },
  { state: 'missing', label: 'Missing / no remittance', cls: 'bg-red-300' },
  { state: 'no_entry', label: 'No entry', cls: 'bg-slate-400' },
  { state: 'pending_approval', label: 'Pending approval', cls: 'bg-violet-500' },
  { state: 'upcoming', label: 'Upcoming / not due', cls: 'bg-gray-200' },
]
function weekClass(state: string): string {
  switch (state) {
    case 'confirmed':
      return 'bg-emerald-500'
    case 'submitted':
      return 'bg-amber-400'
    case 'draft':
      return 'bg-yellow-200'
    case 'pending_approval':
      return 'bg-violet-500'
    case 'rejected':
      return 'bg-rose-400'
    case 'no_entry':
      return 'bg-slate-400'
    case 'upcoming':
    case 'not_due':
      return 'bg-gray-200 dark:bg-gray-700'
    default:
      return 'bg-red-300 dark:bg-red-900/60'
  }
}
function weekTitle(week: ChartWeek): string {
  return `Week ${week.week_no} · ${week.week_date.slice(0, 10)} · ${week.state.replace(/_/g, ' ')}`
}
</script>

<template>
  <div class="grid gap-4">
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load submission chart"
      :description="error.message"
    />
    <UCard>
      <div class="flex flex-wrap items-end gap-2">
        <UFormField label="Year">
          <UInput
            v-model.number="year"
            type="number"
            min="2000"
            max="2100"
            class="w-28"
          />
        </UFormField>
        <UFormField label="Zone">
          <USelect v-model="zone" :items="zoneOptions" class="w-48" />
        </UFormField>
        <UFormField label="Area">
          <USelect v-model="area" :items="areaOptions" class="w-48" />
        </UFormField>
        <UFormField label="Branch">
          <USelect v-model="branch" :items="branchFilterOptions" class="w-48" />
        </UFormField>
        <label class="mb-1 flex cursor-pointer items-center gap-2 text-xs">
          <input
            v-model="pendingOnly"
            type="checkbox"
            class="size-4 accent-primary-600"
          />
          Pending only
        </label>
        <UButton
          label="Refresh"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          @click="refresh()"
        />
      </div>
      <div class="mt-3 flex flex-wrap items-center gap-3 text-xs text-gray-500">
        <span
          v-for="item in legend"
          :key="item.state"
          class="inline-flex items-center gap-1.5"
        >
          <span class="inline-block size-3.5 rounded-sm" :class="item.cls" />
          {{ item.label }}
        </span>
      </div>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold">Submission chart — branch by month</h2>
            <p class="text-xs text-gray-500">
              Each month shows 5 equal week boxes. Missing weeks have no weekly remittance
              submitted.
            </p>
          </div>
          <span class="text-xs text-gray-500">{{ branches.length }} branch(es)</span>
        </div>
      </template>
      <div v-if="pending" class="flex justify-center py-8">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <EmptyState
        v-else-if="branches.length === 0"
        title="No branches in this submission chart"
        description="Change the year, zone, area or branch filters."
      />
      <div v-else class="overflow-x-auto">
        <table class="min-w-max text-left text-xs">
          <thead>
            <tr class="uppercase tracking-wide text-gray-500">
              <th
                class="sticky left-0 z-10 bg-white px-2 py-2 font-medium dark:bg-gray-900"
              >
                Branch
              </th>
              <th
                v-for="month in months"
                :key="month.month"
                class="min-w-28 px-1.5 py-2 text-center font-medium"
              >
                {{ month.label }}
              </th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in branches" :key="row.branch">
              <td
                class="sticky left-0 z-10 bg-white px-2 py-2 align-top dark:bg-gray-900"
              >
                <span class="block font-medium">{{ row.branch_name }}</span>
                <span class="block text-[11px] text-gray-500">{{
                  row.zone_name || '—'
                }}</span>
              </td>
              <td
                v-for="month in row.months"
                :key="month.month"
                class="px-1 py-2 align-top"
              >
                <div class="mx-auto flex w-24 gap-0.5">
                  <span
                    v-for="week in month.weeks"
                    :key="week.week_no"
                    class="h-6 flex-1 rounded-sm"
                    :class="weekClass(week.state)"
                    :title="weekTitle(week)"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
