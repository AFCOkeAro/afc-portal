<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import { formatInt, formatMoney } from '~/utils/format'
import type { ChurchGrowthReport } from '~/server/utils/church-growth'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const pageScope = ref({ area: '', zone: '', branch: '' })
const query = computed(() => ({
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'reports-church-growth',
  () =>
    api.get<{ data: ChurchGrowthReport }>('/api/reports/church-growth', {
      query: query.value,
    }),
  { watch: [query] },
)
const report = computed<ChurchGrowthReport | null>(() => data.value?.data ?? null)
const years = computed(() => report.value?.years ?? [])

function exportUrl(format: 'xlsx' | 'csv'): string {
  const params = new URLSearchParams({ format, ...query.value })
  return `/api/reports/church-growth-export?${params.toString()}`
}
function download(format: 'xlsx' | 'csv'): void {
  if (typeof window !== 'undefined') window.location.href = exportUrl(format)
}
function pct(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'n/a'
  return `${value >= 0 ? '+' : ''}${value}%`
}
function trendClass(trend: string): string {
  if (trend === 'growing') return 'text-emerald-700 dark:text-emerald-300'
  if (trend === 'declining') return 'text-red-600 dark:text-red-300'
  return 'text-gray-500'
}
function trendLabel(trend: string): string {
  if (trend === 'growing') return 'Growing'
  if (trend === 'declining') return 'Declining'
  if (trend === 'stable') return 'Stable'
  return 'No data'
}
function insightClass(tone: string): string {
  if (tone === 'positive')
    return 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/30'
  if (tone === 'warning')
    return 'border-amber-200 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30'
  return 'border-gray-200 bg-gray-50 dark:border-gray-800 dark:bg-gray-900/50'
}
function serviceMetric(
  service: ChurchGrowthReport['services'][number],
  year: number,
  key: 'total' | 'average' | 'frequency',
) {
  return service.byYear[String(year)]?.[key] ?? 0
}
function programmeMetric(
  programme: ChurchGrowthReport['programmes'][number],
  year: number,
  key: 'attendance' | 'count' | 'cost',
) {
  return programme.byYear[String(year)]?.[key] ?? 0
}
function branchMetric(
  branch: ChurchGrowthReport['branches'][number],
  year: number,
  key: 'attendance' | 'newcomers' | 'blessings',
) {
  return branch.byYear[String(year)]?.[key] ?? 0
}
const attendanceSeries = computed(() =>
  (report.value?.yearly ?? []).map(
    (row: ChurchGrowthReport['yearly'][number]) => row.attendance,
  ),
)
const newcomerSeries = computed(() =>
  (report.value?.yearly ?? []).map(
    (row: ChurchGrowthReport['yearly'][number]) => row.newcomers,
  ),
)
const blessingSeries = computed(() =>
  (report.value?.yearly ?? []).map(
    (row: ChurchGrowthReport['yearly'][number]) => row.blessings,
  ),
)
function monthAverage(month: ChurchGrowthReport['months'][number]): number {
  const total = years.value.reduce(
    (sum: number, year: number) => sum + (month.byYear[String(year)]?.attendance ?? 0),
    0,
  )
  return Math.round(total / Math.max(1, years.value.length))
}
function blessingSourceTotal(
  year: number,
  source: 'services' | 'specialPrograms' | 'total',
): number {
  return report.value?.blessings.byYear[String(year)]?.[source]?.total ?? 0
}

type TargetRow = ChurchGrowthReport['targetComparisons'][number]
const targetColumns: TableColumnDef<TargetRow>[] = [
  { key: 'branch', label: 'Branch', value: (row) => row.branchName },
  { key: 'zone', label: 'Zone', value: (row) => row.zoneName ?? '—' },
  { key: 'year', label: 'Year', value: (row) => row.year },
  {
    key: 'attendance',
    label: 'Attendance (actual / target · % · variance)',
    value: (row) =>
      targetMetricText(
        row.attendance_actual,
        row.attendance_target,
        row.attendance_variance,
        row.attendance_pct,
      ),
  },
  {
    key: 'newcomers',
    label: 'Newcomers (actual / target · % · variance)',
    value: (row) =>
      targetMetricText(
        row.newcomers_actual,
        row.newcomers_target,
        row.newcomers_variance,
        row.newcomers_pct,
      ),
  },
  {
    key: 'blessings',
    label: 'Blessings (actual / target · % · variance)',
    value: (row) =>
      targetMetricText(
        row.blessings_actual,
        row.blessings_target,
        row.blessings_variance,
        row.blessings_pct,
      ),
  },
  {
    key: 'special',
    label: 'Special programme (actual / target · % · variance)',
    value: (row) =>
      targetMetricText(
        row.special_program_attendance_actual,
        row.special_program_attendance_target,
        row.special_program_attendance_variance,
        row.special_program_attendance_pct,
      ),
  },
  {
    key: 'achievement',
    label: 'Achievement %',
    value: (row) => (row.achievement_pct === null ? '—' : `${row.achievement_pct}%`),
  },
  {
    key: 'status',
    label: 'Status',
    value: (row) => targetStatusLabel(row.status),
  },
]
const { visibleKeys: targetVisibleKeys, orderedVisibleColumns: visibleTargetColumns } =
  useColumnVisibility('reports-church-growth-targets', targetColumns)

const targetModalOpen = ref(false)
const targetEditing = ref(false)
const targetSaving = ref(false)
const targetMessage = ref('')
const targetError = ref('')
const targetSearch = ref('')
const targetYearFilter = ref('')
const targetSortKey = ref('year')
const targetSortDir = ref<'asc' | 'desc'>('desc')
const targetForm = reactive({
  branch: '',
  year: 0,
  attendance_target: 0,
  newcomers_target: 0,
  blessings_target: 0,
  special_program_attendance_target: 0,
})

const digestSending = ref(false)
const digestMessage = ref('')
const digestError = ref('')

function targetMetricText(
  actual: number,
  target: number,
  variance: number,
  achievementPctValue: number | null,
): string {
  const achievementLabel = achievementPctValue === null ? '—' : `${achievementPctValue}%`
  const varianceLabel = `${variance >= 0 ? '+' : ''}${formatInt(variance)}`
  return `${formatInt(actual)} / ${formatInt(target)} · ${achievementLabel} · var ${varianceLabel}`
}
function targetStatusLabel(status: string): string {
  if (status === 'met') return 'Met'
  if (status === 'near') return 'Near'
  if (status === 'below') return 'Below'
  return 'No target'
}
function targetStatusClass(status: string): string {
  if (status === 'met') return 'text-emerald-700 dark:text-emerald-300'
  if (status === 'near') return 'text-amber-700 dark:text-amber-300'
  if (status === 'below') return 'text-red-600 dark:text-red-300'
  return 'text-gray-500'
}
function targetCellValue(
  column: TableColumnDef<TargetRow>,
  row: TargetRow,
): string | number {
  if (column.key === 'branch') return row.branchName
  if (column.key === 'zone') return row.zoneName ?? '—'
  if (column.key === 'year') return row.year
  if (column.key === 'attendance')
    return targetMetricText(
      row.attendance_actual,
      row.attendance_target,
      row.attendance_variance,
      row.attendance_pct,
    )
  if (column.key === 'newcomers')
    return targetMetricText(
      row.newcomers_actual,
      row.newcomers_target,
      row.newcomers_variance,
      row.newcomers_pct,
    )
  if (column.key === 'blessings')
    return targetMetricText(
      row.blessings_actual,
      row.blessings_target,
      row.blessings_variance,
      row.blessings_pct,
    )
  if (column.key === 'special')
    return targetMetricText(
      row.special_program_attendance_actual,
      row.special_program_attendance_target,
      row.special_program_attendance_variance,
      row.special_program_attendance_pct,
    )
  if (column.key === 'achievement')
    return row.achievement_pct === null ? '—' : `${row.achievement_pct}%`
  if (column.key === 'status') return targetStatusLabel(row.status)
  return ''
}
const targetYearOptions = computed(() => [
  { label: 'All years', value: '' },
  ...years.value.map((year: number) => ({ label: String(year), value: String(year) })),
])
const branchTargetOptions = computed(() =>
  (report.value?.branches ?? []).map(
    (branch: ChurchGrowthReport['branches'][number]) => ({
      label: branch.branchName,
      value: branch.branchId,
    }),
  ),
)
const targetYearSelectOptions = computed(() =>
  years.value.map((year: number) => ({ label: String(year), value: year })),
)
const targetRows = computed<TargetRow[]>(() => report.value?.targetComparisons ?? [])
const filteredTargets = computed<TargetRow[]>(() => {
  const term = targetSearch.value.trim().toLowerCase()
  const year = targetYearFilter.value
  const rows = targetRows.value.filter((row: TargetRow) => {
    if (year && String(row.year) !== year) return false
    if (!term) return true
    return `${row.branchName} ${row.zoneName ?? ''}`.toLowerCase().includes(term)
  })
  const key = targetSortKey.value
  const dir = targetSortDir.value === 'asc' ? 1 : -1
  return [...rows].sort((a: TargetRow, b: TargetRow) => {
    const aValue = targetSortValue(a, key)
    const bValue = targetSortValue(b, key)
    const cmp =
      typeof aValue === 'number' && typeof bValue === 'number'
        ? aValue - bValue
        : String(aValue).localeCompare(String(bValue))
    return cmp * dir
  })
})
function targetSortValue(row: TargetRow, key: string): string | number {
  if (key === 'branch') return row.branchName.toLowerCase()
  if (key === 'zone') return (row.zoneName ?? '').toLowerCase()
  if (key === 'year') return row.year
  if (key === 'attendance') return row.attendance_pct ?? -1
  if (key === 'newcomers') return row.newcomers_pct ?? -1
  if (key === 'blessings') return row.blessings_pct ?? -1
  if (key === 'special') return row.special_program_attendance_pct ?? -1
  if (key === 'achievement') return row.achievement_pct ?? -1
  if (key === 'status') {
    const order: Record<string, number> = { met: 4, near: 3, below: 2, no_target: 1 }
    return order[row.status] ?? 0
  }
  return ''
}
function sortTargets(key: string): void {
  if (targetSortKey.value === key) {
    targetSortDir.value = targetSortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    targetSortKey.value = key
    targetSortDir.value = key === 'year' ? 'desc' : 'asc'
  }
}
function exportTargetsCsv(): void {
  const columns: TableColumnDef<TargetRow>[] = visibleTargetColumns.value
  downloadCsv(
    `church-growth-targets-${new Date().toISOString().slice(0, 10)}.csv`,
    columns.map((column: TableColumnDef<TargetRow>) => column.label),
    filteredTargets.value.map((row: TargetRow) =>
      columns.map((column: TableColumnDef<TargetRow>) => targetCellValue(column, row)),
    ),
  )
}
function openTargetEditor(row?: TargetRow): void {
  targetError.value = ''
  targetMessage.value = ''
  targetEditing.value = Boolean(row)
  const fallbackYear = years.value[years.value.length - 1] ?? new Date().getFullYear()
  Object.assign(targetForm, {
    branch: row?.branchId ?? report.value?.branches[0]?.branchId ?? '',
    year: row?.year ?? fallbackYear,
    attendance_target: row?.attendance_target ?? 0,
    newcomers_target: row?.newcomers_target ?? 0,
    blessings_target: row?.blessings_target ?? 0,
    special_program_attendance_target: row?.special_program_attendance_target ?? 0,
  })
  targetModalOpen.value = true
}
async function saveTarget(): Promise<void> {
  targetSaving.value = true
  targetError.value = ''
  targetMessage.value = ''
  try {
    await api.put('/api/reports/church-growth-targets', {
      branch: targetForm.branch,
      year: Number(targetForm.year),
      attendance_target: Number(targetForm.attendance_target || 0),
      newcomers_target: Number(targetForm.newcomers_target || 0),
      blessings_target: Number(targetForm.blessings_target || 0),
      special_program_attendance_target: Number(
        targetForm.special_program_attendance_target || 0,
      ),
    })
    targetModalOpen.value = false
    targetMessage.value = 'Branch growth targets saved.'
    await refresh()
  } catch (cause) {
    targetError.value =
      (cause as { message?: string })?.message ?? 'Could not save branch targets.'
  } finally {
    targetSaving.value = false
  }
}
function openPrintReport(): void {
  if (typeof window === 'undefined') return
  const params = new URLSearchParams({
    ...query.value,
    years: years.value.join(','),
    autoprint: '1',
  })
  window.open(`/reports/church-growth-print?${params.toString()}`, '_blank', 'noopener')
}
async function sendGrowthDigest(): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    !window.confirm(
      'Send the Church growth digest to area, zone and branch leaders in this scope?',
    )
  ) {
    return
  }
  digestSending.value = true
  digestMessage.value = ''
  digestError.value = ''
  try {
    const res = await api.post<{
      data: {
        recipients: number
        telegram_sent: number
        email_sent: number
        failed: unknown[]
      }
    }>('/api/reports/church-growth-digest', {
      ...query.value,
      years: years.value.join(','),
    })
    const result = res.data
    digestMessage.value = `Digest processed for ${result.recipients} leader(s): ${result.telegram_sent} Telegram, ${result.email_sent} email${result.failed.length > 0 ? `, ${result.failed.length} failed` : ''}.`
  } catch (cause) {
    digestError.value =
      (cause as { message?: string })?.message ?? 'Could not send the growth digest.'
  } finally {
    digestSending.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Church growth analytics"
      description="Detailed 2023–2026 growth analysis across attendance, services, special programmes, branches, newcomers, blessings and Bible Study centres — with growth rates, CAGR, seasonality and downloadable workbook."
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-printer"
          label="Print / PDF"
          :disabled="!report"
          @click="openPrintReport"
        />
        <UButton
          v-if="report?.capabilities.canSendDigest"
          color="neutral"
          variant="outline"
          icon="i-lucide-send"
          label="Send digest now"
          :loading="digestSending"
          :disabled="!report"
          @click="sendGrowthDigest"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Download Excel"
          :disabled="!report"
          @click="download('xlsx')"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-file-down"
          label="Download CSV"
          :disabled="!report"
          @click="download('csv')"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="reports" active="/reports/church-growth" />
    <PageFilterBar v-model:scope="pageScope" class="mt-4" />

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="mt-8 flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <UAlert
      v-else-if="error"
      class="mt-4"
      color="error"
      variant="subtle"
      title="Could not build church growth analytics"
      :description="error.message"
    />
    <template v-else-if="report">
      <p class="mt-4 text-sm text-gray-500">
        Scope:
        <strong class="text-gray-700 dark:text-gray-200">{{ report.scopeLabel }}</strong>
        · Years: {{ years.join(', ') }} · Generated
        {{ new Date(report.generatedAt).toLocaleString() }}
      </p>

      <UAlert
        v-if="report.warnings.length > 0"
        class="mt-4"
        color="warning"
        variant="subtle"
        title="Some report data was unavailable"
        :description="report.warnings.join(', ')"
      />
      <UAlert
        v-if="digestMessage"
        class="mt-4"
        color="success"
        variant="subtle"
        title="Church growth digest"
        :description="digestMessage"
      />
      <UAlert
        v-if="digestError"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Could not send the church growth digest"
        :description="digestError"
      />

      <div
        v-if="report.insights.length > 0"
        class="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3"
      >
        <div
          v-for="insight in report.insights"
          :key="insight.title"
          class="rounded-xl border p-3 text-sm"
          :class="insightClass(insight.tone)"
        >
          <p class="font-semibold">{{ insight.title }}</p>
          <p class="mt-1 text-xs text-gray-600 dark:text-gray-300">
            {{ insight.detail }}
          </p>
        </div>
      </div>

      <div class="mt-4 grid gap-4 lg:grid-cols-3">
        <UCard>
          <template #header><h2 class="font-semibold">Attendance trend</h2></template>
          <TrendChart
            :labels="years.map(String)"
            :series="[{ label: 'Attendance', values: attendanceSeries, accent: 'blue' }]"
            :height="170"
          />
        </UCard>
        <UCard>
          <template #header><h2 class="font-semibold">Newcomers trend</h2></template>
          <TrendChart
            :labels="years.map(String)"
            :series="[{ label: 'Newcomers', values: newcomerSeries, accent: 'green' }]"
            :height="170"
          />
        </UCard>
        <UCard>
          <template #header><h2 class="font-semibold">Blessings trend</h2></template>
          <TrendChart
            :labels="years.map(String)"
            :series="[{ label: 'Blessings', values: blessingSeries, accent: 'amber' }]"
            :height="170"
          />
        </UCard>
      </div>

      <UCard class="mt-4">
        <template #header>
          <div>
            <h2 class="font-semibold">Growth scorecard</h2>
            <p class="text-xs text-gray-500">
              First-to-last year change, compound annual growth rate (CAGR) and trend.
            </p>
          </div>
        </template>
        <div class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr
                class="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
              >
                <th class="px-3 py-2 font-medium">Metric</th>
                <th
                  v-for="year in years"
                  :key="year"
                  class="px-3 py-2 text-right font-medium"
                >
                  {{ year }}
                </th>
                <th class="px-3 py-2 text-right font-medium">Change</th>
                <th class="px-3 py-2 text-right font-medium">Change %</th>
                <th class="px-3 py-2 text-right font-medium">CAGR %</th>
                <th class="px-3 py-2 font-medium">Trend</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in report.scorecard" :key="row.key">
                <td class="px-3 py-2 font-medium">{{ row.label }}</td>
                <td
                  v-for="year in years"
                  :key="year"
                  class="px-3 py-2 text-right tabular-nums"
                >
                  {{
                    row.unit === 'currency'
                      ? formatMoney(row.byYear[String(year)] ?? 0)
                      : formatInt(row.byYear[String(year)] ?? 0)
                  }}
                </td>
                <td class="px-3 py-2 text-right tabular-nums">
                  {{ formatInt(row.change) }}
                </td>
                <td class="px-3 py-2 text-right tabular-nums">
                  {{ pct(row.changePct) }}
                </td>
                <td class="px-3 py-2 text-right tabular-nums">{{ pct(row.cagrPct) }}</td>
                <td class="px-3 py-2 font-medium" :class="trendClass(row.trend)">
                  {{ trendLabel(row.trend) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard class="mt-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-semibold">Branch yearly targets</h2>
              <p class="text-xs text-gray-500">
                Set yearly targets per branch and compare actual attendance, newcomers,
                blessings and special-programme attendance against target.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <ColumnVisibilityMenu
                v-model="targetVisibleKeys"
                :columns="targetColumns"
              />
              <UButton
                color="neutral"
                variant="outline"
                icon="i-lucide-download"
                label="Export CSV"
                @click="exportTargetsCsv"
              />
              <UButton
                v-if="report.capabilities.canManageTargets"
                icon="i-lucide-plus"
                label="Set targets"
                @click="openTargetEditor()"
              />
            </div>
          </div>
        </template>
        <UAlert
          v-if="targetMessage"
          class="mb-3"
          color="success"
          variant="subtle"
          :title="targetMessage"
        />
        <UAlert
          v-if="targetError"
          class="mb-3"
          color="error"
          variant="subtle"
          :title="targetError"
        />
        <div class="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          <UFormField label="Search" class="lg:col-span-2">
            <UInput
              v-model="targetSearch"
              icon="i-lucide-search"
              placeholder="Branch or zone…"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Year">
            <USelect
              v-model="targetYearFilter"
              :items="targetYearOptions"
              class="w-full"
              aria-label="Filter targets by year"
            />
          </UFormField>
          <div class="flex items-end text-xs text-gray-500">
            {{ filteredTargets.length }} target row(s)
          </div>
        </div>
        <div v-if="filteredTargets.length === 0" class="py-4 text-sm text-gray-500">
          No branch targets recorded for this selection.
        </div>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                <SortableTh
                  v-for="column in visibleTargetColumns"
                  :key="column.key"
                  :label="column.label"
                  :column-key="column.key"
                  :sort-key="targetSortKey"
                  :sort-dir="targetSortDir"
                  @sort="sortTargets"
                />
                <th class="px-3 py-2 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in filteredTargets" :key="`${row.branchId}-${row.year}`">
                <td
                  v-for="column in visibleTargetColumns"
                  :key="column.key"
                  class="px-3 py-2"
                  :class="column.key === 'status' ? targetStatusClass(row.status) : ''"
                >
                  {{ targetCellValue(column, row) }}
                </td>
                <td class="px-3 py-2 text-right">
                  <UButton
                    v-if="report.capabilities.canManageTargets"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    label="Edit"
                    @click="openTargetEditor(row)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard class="mt-4">
        <template #header>
          <div>
            <h2 class="font-semibold">Attendance by service</h2>
            <p class="text-xs text-gray-500">
              Total attendance, average per session and share of latest-year attendance.
            </p>
          </div>
        </template>
        <div class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr
                class="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
              >
                <th class="px-3 py-2 font-medium">Service</th>
                <th
                  v-for="year in years"
                  :key="year"
                  class="px-3 py-2 text-right font-medium"
                >
                  {{ year }}
                </th>
                <th class="px-3 py-2 text-right font-medium">Share</th>
                <th class="px-3 py-2 text-right font-medium">Change %</th>
                <th class="px-3 py-2 text-right font-medium">CAGR %</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="service in report.services" :key="service.key">
                <td class="px-3 py-2 font-medium">{{ service.label }}</td>
                <td
                  v-for="year in years"
                  :key="year"
                  class="px-3 py-2 text-right tabular-nums"
                >
                  <span class="font-semibold">{{
                    formatInt(serviceMetric(service, year, 'total'))
                  }}</span>
                  <span class="block text-[11px] text-gray-500">
                    avg {{ serviceMetric(service, year, 'average') }} ·
                    {{ serviceMetric(service, year, 'frequency') }} session(s)
                  </span>
                </td>
                <td class="px-3 py-2 text-right tabular-nums">
                  {{ service.sharePctLastYear ?? 0 }}%
                </td>
                <td class="px-3 py-2 text-right tabular-nums">
                  {{ pct(service.changePct) }}
                </td>
                <td class="px-3 py-2 text-right tabular-nums">
                  {{ pct(service.cagrPct) }}
                </td>
              </tr>
              <tr v-if="report.services.length === 0">
                <td
                  :colspan="years.length + 4"
                  class="px-3 py-6 text-center text-gray-500"
                >
                  No service attendance recorded.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <div class="mt-4 grid gap-4 xl:grid-cols-2">
        <UCard>
          <template #header>
            <div>
              <h2 class="font-semibold">Quarterly breakdown</h2>
              <p class="text-xs text-gray-500">
                Attendance, newcomers, blessings and special programmes by quarter.
              </p>
            </div>
          </template>
          <div class="max-h-96 overflow-auto">
            <table class="min-w-full text-left text-xs">
              <thead class="sticky top-0 bg-white dark:bg-gray-900">
                <tr
                  class="border-b border-gray-200 uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Year</th>
                  <th class="px-2 py-2 font-medium">Qtr</th>
                  <th class="px-2 py-2 text-right font-medium">Attendance</th>
                  <th class="px-2 py-2 text-right font-medium">Newcomers</th>
                  <th class="px-2 py-2 text-right font-medium">Blessings</th>
                  <th class="px-2 py-2 text-right font-medium">Programmes</th>
                  <th class="px-2 py-2 text-right font-medium">SP attendance</th>
                  <th class="px-2 py-2 text-right font-medium">Dedications</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <template v-for="year in years" :key="year">
                  <tr
                    v-for="quarter in report.quarters[String(year)] ?? []"
                    :key="`${year}-${quarter.quarter}`"
                  >
                    <td class="px-2 py-1.5">{{ year }}</td>
                    <td class="px-2 py-1.5">{{ quarter.label }}</td>
                    <td class="px-2 py-1.5 text-right tabular-nums">
                      {{ formatInt(quarter.attendance) }}
                    </td>
                    <td class="px-2 py-1.5 text-right tabular-nums">
                      {{ formatInt(quarter.newcomers) }}
                    </td>
                    <td class="px-2 py-1.5 text-right tabular-nums">
                      {{ formatInt(quarter.blessings) }}
                    </td>
                    <td class="px-2 py-1.5 text-right tabular-nums">
                      {{ formatInt(quarter.specialPrograms) }}
                    </td>
                    <td class="px-2 py-1.5 text-right tabular-nums">
                      {{ formatInt(quarter.specialProgramAttendance) }}
                    </td>
                    <td class="px-2 py-1.5 text-right tabular-nums">
                      {{ formatInt(quarter.childDedications) }}
                    </td>
                  </tr>
                </template>
              </tbody>
            </table>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <div>
              <h2 class="font-semibold">Monthly attendance seasonality</h2>
              <p class="text-xs text-gray-500">
                Attendance by month across {{ years.join(', ') }}.
              </p>
            </div>
          </template>
          <div class="max-h-96 overflow-auto">
            <table class="min-w-full text-left text-xs">
              <thead class="sticky top-0 bg-white dark:bg-gray-900">
                <tr
                  class="border-b border-gray-200 uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Month</th>
                  <th
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-2 text-right font-medium"
                  >
                    {{ year }}
                  </th>
                  <th class="px-2 py-2 text-right font-medium">Average</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="month in report.months" :key="month.month">
                  <td class="px-2 py-1.5 font-medium">{{ month.label }}</td>
                  <td
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-1.5 text-right tabular-nums"
                  >
                    {{ formatInt(month.byYear[String(year)]?.attendance ?? 0) }}
                  </td>
                  <td class="px-2 py-1.5 text-right tabular-nums">
                    {{ formatInt(monthAverage(month)) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </div>

      <UCard class="mt-4">
        <template #header>
          <div>
            <h2 class="font-semibold">Branch growth leaderboard</h2>
            <p class="text-xs text-gray-500">
              Attendance by branch with newcomers and blessings growth.
            </p>
          </div>
        </template>
        <div class="overflow-x-auto">
          <table class="min-w-full text-left text-xs">
            <thead>
              <tr
                class="border-b border-gray-200 uppercase tracking-wide text-gray-500 dark:border-gray-800"
              >
                <th class="px-2 py-2 font-medium">#</th>
                <th class="px-2 py-2 font-medium">Branch</th>
                <th class="px-2 py-2 font-medium">Zone</th>
                <th
                  v-for="year in years"
                  :key="year"
                  class="px-2 py-2 text-right font-medium"
                >
                  {{ year }}
                </th>
                <th class="px-2 py-2 text-right font-medium">Change %</th>
                <th class="px-2 py-2 text-right font-medium">CAGR %</th>
                <th class="px-2 py-2 text-right font-medium">Newcomer %</th>
                <th class="px-2 py-2 text-right font-medium">Blessing %</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="branch in report.branches" :key="branch.branchId">
                <td class="px-2 py-1.5">{{ branch.rankLastYear }}</td>
                <td class="px-2 py-1.5 font-medium">{{ branch.branchName }}</td>
                <td class="px-2 py-1.5">{{ branch.zoneName ?? '—' }}</td>
                <td
                  v-for="year in years"
                  :key="year"
                  class="px-2 py-1.5 text-right tabular-nums"
                >
                  {{ formatInt(branchMetric(branch, year, 'attendance')) }}
                </td>
                <td class="px-2 py-1.5 text-right tabular-nums">
                  {{ pct(branch.attendance.changePct) }}
                </td>
                <td class="px-2 py-1.5 text-right tabular-nums">
                  {{ pct(branch.attendance.cagrPct) }}
                </td>
                <td class="px-2 py-1.5 text-right tabular-nums">
                  {{ pct(branch.newcomers.changePct) }}
                </td>
                <td class="px-2 py-1.5 text-right tabular-nums">
                  {{ pct(branch.blessings.changePct) }}
                </td>
              </tr>
              <tr v-if="report.branches.length === 0">
                <td
                  :colspan="years.length + 7"
                  class="px-3 py-6 text-center text-gray-500"
                >
                  No branch data recorded.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <div class="mt-4 grid gap-4 xl:grid-cols-2">
        <UCard>
          <template #header>
            <div>
              <h2 class="font-semibold">Special programmes</h2>
              <p class="text-xs text-gray-500">
                Attendance, count and latest cost per attendee by programme type.
              </p>
            </div>
          </template>
          <div class="max-h-96 overflow-auto">
            <table class="min-w-full text-left text-xs">
              <thead class="sticky top-0 bg-white dark:bg-gray-900">
                <tr
                  class="border-b border-gray-200 uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Programme</th>
                  <th
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-2 text-right font-medium"
                  >
                    {{ year }}
                  </th>
                  <th class="px-2 py-2 text-right font-medium">Change %</th>
                  <th class="px-2 py-2 text-right font-medium">Cost / attendee</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="programme in report.programmes" :key="programme.program">
                  <td class="px-2 py-1.5 font-medium">{{ programme.label }}</td>
                  <td
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-1.5 text-right tabular-nums"
                  >
                    <span class="font-semibold">{{
                      formatInt(programmeMetric(programme, year, 'attendance'))
                    }}</span>
                    <span class="block text-[10px] text-gray-500"
                      >{{ programmeMetric(programme, year, 'count') }} prog. ·
                      {{ formatMoney(programmeMetric(programme, year, 'cost')) }}</span
                    >
                  </td>
                  <td class="px-2 py-1.5 text-right tabular-nums">
                    {{ pct(programme.changePct) }}
                  </td>
                  <td class="px-2 py-1.5 text-right tabular-nums">
                    {{
                      programme.costPerAttendeeLast === null
                        ? '—'
                        : formatMoney(programme.costPerAttendeeLast)
                    }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <div>
              <h2 class="font-semibold">Blessings breakdown</h2>
              <p class="text-xs text-gray-500">
                All blessing types by year, plus services versus special programmes.
              </p>
            </div>
          </template>
          <div class="overflow-x-auto">
            <table class="min-w-full text-left text-xs">
              <thead>
                <tr
                  class="border-b border-gray-200 uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Blessing</th>
                  <th
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-2 text-right font-medium"
                  >
                    {{ year }}
                  </th>
                  <th class="px-2 py-2 text-right font-medium">Change %</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr
                  v-for="type in report.blessings.types"
                  :key="type.key"
                  :class="
                    type.key === 'total'
                      ? 'bg-gray-50 font-semibold dark:bg-gray-900'
                      : ''
                  "
                >
                  <td class="px-2 py-1.5">{{ type.label }}</td>
                  <td
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-1.5 text-right tabular-nums"
                  >
                    {{ formatInt(type.byYear[String(year)] ?? 0) }}
                  </td>
                  <td class="px-2 py-1.5 text-right tabular-nums">
                    {{ pct(type.changePct) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="mt-4 overflow-x-auto">
            <table class="min-w-full text-left text-xs">
              <thead>
                <tr
                  class="border-b border-gray-200 uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Source</th>
                  <th
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-2 text-right font-medium"
                  >
                    {{ year }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr
                  v-for="source in ['services', 'specialPrograms', 'total']"
                  :key="source"
                >
                  <td class="px-2 py-1.5 capitalize">
                    {{ source === 'specialPrograms' ? 'Special programmes' : source }}
                  </td>
                  <td
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-1.5 text-right tabular-nums"
                  >
                    {{
                      formatInt(
                        blessingSourceTotal(
                          year,
                          source as 'services' | 'specialPrograms' | 'total',
                        ),
                      )
                    }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </div>

      <div class="mt-4 grid gap-4 xl:grid-cols-2">
        <UCard>
          <template #header><h2 class="font-semibold">Newcomers by quarter</h2></template>
          <div class="overflow-x-auto">
            <table class="min-w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Period</th>
                  <th
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-2 text-right font-medium"
                  >
                    {{ year }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="(label, index) in ['Q1', 'Q2', 'Q3', 'Q4']" :key="label">
                  <td class="px-2 py-1.5 font-medium">{{ label }}</td>
                  <td
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-1.5 text-right tabular-nums"
                  >
                    {{
                      formatInt(
                        report.newcomers.byYear[String(year)]?.quarters[index] ?? 0,
                      )
                    }}
                  </td>
                </tr>
                <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                  <td class="px-2 py-1.5">Total</td>
                  <td
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-1.5 text-right tabular-nums"
                  >
                    {{ formatInt(report.newcomers.byYear[String(year)]?.total ?? 0) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <div>
              <h2 class="font-semibold">Bible Study centres</h2>
              <p class="text-xs text-gray-500">Attendance by centre with growth.</p>
            </div>
          </template>
          <div class="max-h-96 overflow-auto">
            <table class="min-w-full text-left text-xs">
              <thead class="sticky top-0 bg-white dark:bg-gray-900">
                <tr
                  class="border-b border-gray-200 uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Centre</th>
                  <th
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-2 text-right font-medium"
                  >
                    {{ year }}
                  </th>
                  <th class="px-2 py-2 text-right font-medium">Change %</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="centre in report.bibleStudy.centres" :key="centre.id">
                  <td class="px-2 py-1.5">
                    <span class="font-medium">{{ centre.name }}</span>
                    <span class="block text-gray-500">{{ centre.branchName }}</span>
                  </td>
                  <td
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-1.5 text-right tabular-nums"
                  >
                    <span class="font-semibold">{{
                      formatInt(centre.byYear[String(year)]?.total ?? 0)
                    }}</span>
                    <span class="block text-[10px] text-gray-500">
                      avg {{ centre.byYear[String(year)]?.average ?? 0 }} ·
                      {{ centre.byYear[String(year)]?.frequency ?? 0 }} session(s)
                    </span>
                  </td>
                  <td class="px-2 py-1.5 text-right tabular-nums">
                    {{ pct(centre.growth.changePct) }}
                  </td>
                </tr>
                <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                  <td class="px-2 py-1.5">All Bible Study centres</td>
                  <td
                    v-for="year in years"
                    :key="year"
                    class="px-2 py-1.5 text-right tabular-nums"
                  >
                    {{ formatInt(report.bibleStudy.totals[String(year)]?.total ?? 0) }}
                  </td>
                  <td class="px-2 py-1.5" />
                </tr>
                <tr v-if="report.bibleStudy.centres.length === 0">
                  <td
                    :colspan="years.length + 2"
                    class="px-3 py-6 text-center text-gray-500"
                  >
                    No Bible Study centre attendance recorded.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </div>

      <UCard v-if="report.programmeDetails.length > 0" class="mt-4">
        <template #header>
          <div>
            <h2 class="font-semibold">Recent special programme details</h2>
            <p class="text-xs text-gray-500">
              {{ report.programmeDetails.length }} recorded programme(s); full detail is
              included in the download.
            </p>
          </div>
        </template>
        <div class="max-h-96 overflow-auto">
          <table class="min-w-full text-left text-xs">
            <thead class="sticky top-0 bg-white dark:bg-gray-900">
              <tr
                class="border-b border-gray-200 uppercase tracking-wide text-gray-500 dark:border-gray-800"
              >
                <th class="px-2 py-2 font-medium">Date</th>
                <th class="px-2 py-2 font-medium">Branch</th>
                <th class="px-2 py-2 font-medium">Programme</th>
                <th class="px-2 py-2 font-medium">Type</th>
                <th class="px-2 py-2 text-right font-medium">Attendance</th>
                <th class="px-2 py-2 text-right font-medium">Cost</th>
                <th class="px-2 py-2 text-right font-medium">Blessings</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="row in report.programmeDetails.slice(0, 100)"
                :key="`${row.year}-${row.id}`"
              >
                <td class="px-2 py-1.5 whitespace-nowrap">{{ row.date }}</td>
                <td class="px-2 py-1.5">{{ row.branchName }}</td>
                <td class="px-2 py-1.5">{{ row.programme }}</td>
                <td class="px-2 py-1.5">{{ row.label }}</td>
                <td class="px-2 py-1.5 text-right tabular-nums">
                  {{ formatInt(row.attendance) }}
                </td>
                <td class="px-2 py-1.5 text-right tabular-nums">
                  {{ formatMoney(row.cost) }}
                </td>
                <td class="px-2 py-1.5 text-right tabular-nums">
                  {{ formatInt(row.blessings) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </template>

    <UModal
      :dismissible="false"
      v-model:open="targetModalOpen"
      :title="targetEditing ? 'Edit branch growth targets' : 'Set branch growth targets'"
    >
      <template #body>
        <div class="space-y-4">
          <UAlert
            v-if="targetError"
            color="error"
            variant="subtle"
            :title="targetError"
          />
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Branch" required>
              <USelect
                v-model="targetForm.branch"
                :items="branchTargetOptions"
                :disabled="targetEditing"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Year" required>
              <USelect
                v-model="targetForm.year"
                :items="targetYearSelectOptions"
                :disabled="targetEditing"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Attendance target">
              <UInput
                v-model.number="targetForm.attendance_target"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Newcomers target">
              <UInput
                v-model.number="targetForm.newcomers_target"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Blessings target">
              <UInput
                v-model.number="targetForm.blessings_target"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Special programme attendance target">
              <UInput
                v-model.number="targetForm.special_program_attendance_target"
                type="number"
                min="0"
                class="w-full"
              />
            </UFormField>
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            :disabled="targetSaving"
            @click="targetModalOpen = false"
          />
          <UButton label="Save targets" :loading="targetSaving" @click="saveTarget" />
        </div>
      </template>
    </UModal>
  </div>
</template>
