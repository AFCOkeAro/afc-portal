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

const { data, pending, error } = await useAsyncData(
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

    <div v-if="pending" class="mt-8 flex justify-center py-10">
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
                      >{{ programmeMetric(programme, year, 'count') }} prog.</span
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
                    {{ formatInt(centre.byYear[String(year)]?.total ?? 0) }}
                  </td>
                  <td class="px-2 py-1.5 text-right tabular-nums">
                    {{ pct(centre.growth.changePct) }}
                  </td>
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
  </div>
</template>
