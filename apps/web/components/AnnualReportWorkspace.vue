<script setup lang="ts">
import type {
  AnnualReport,
  AnnualPeriodCard,
  AnnualMonthRow,
  AnnualQuarterRow,
  AnnualWeekRow,
} from '~/server/utils/annual-report'
import { formatInt, formatMoney } from '~/utils/format'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import TrendChart from '~/components/TrendChart.vue'
import BarChart from '~/components/BarChart.vue'

const props = defineProps<{ view: 'year' | 'quarters' | 'months' | 'weeks' | 'charts' }>()

const api = useApi()
const route = useRoute()
const pageScope = ref({ area: '', zone: '', branch: '' })
const currentYear = new Date().getUTCFullYear()
const year = ref(String(currentYear))
const service = ref('all')
const sortWeeksBy = ref('date-asc')
const weekSortOptions = [
  { label: 'Chronological (oldest first)', value: 'date-asc' },
  { label: 'Latest first', value: 'date-desc' },
  { label: 'Attendance high–low', value: 'total-desc' },
  { label: 'Attendance low–high', value: 'total-asc' },
  { label: 'WoW growth high–low', value: 'wow-desc' },
  { label: 'YoY growth high–low', value: 'yoy-desc' },
  { label: 'Newcomers high–low', value: 'newcomers-desc' },
  { label: 'Blessings high–low', value: 'blessings-desc' },
]
const yearOptions = computed(() =>
  Array.from({ length: 4 }, (_, index) => {
    const value = String(currentYear - index)
    return { label: value, value }
  }),
)

const query = computed(() => ({
  year: year.value,
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
  ...(service.value && service.value !== 'all' ? { service: service.value } : {}),
}))
const queryString = computed(() => {
  const params = new URLSearchParams()
  Object.entries(query.value).forEach(([key, value]) => {
    if (value) params.set(key, String(value))
  })
  return params.toString()
})
const docxUrl = computed(() => `/api/reports/annual-export?${queryString.value}`)

const { data, pending, error } = await useAsyncData(
  `annual-report-${props.view}`,
  () =>
    api.get<{ data: AnnualReport }>('/api/reports/annual', {
      query: query.value,
    }),
  { watch: [query] },
)
const report = computed<AnnualReport | null>(() => data.value?.data ?? null)
const warnings = computed(() => report.value?.warnings ?? [])
const serviceOptions = computed(() => [
  { label: 'All services', value: 'all' },
  ...(report.value?.serviceOptions ?? []).map(
    (option: { key: string; label: string }) => ({
      label: option.label,
      value: option.key,
    }),
  ),
])
const selectedServiceLabel = computed(() => {
  const selected = report.value?.filters.service
  if (!selected) return ''
  return (
    report.value?.serviceOptions.find(
      (option: { key: string; label: string }) => option.key === selected,
    )?.label ?? selected
  )
})
const sortedWeeks = computed(() => {
  const rows = [...(report.value?.weeks ?? [])]
  const [key, direction] = sortWeeksBy.value.split('-') as [string, 'asc' | 'desc']
  const sign = direction === 'asc' ? 1 : -1
  const valueOf = (row: (typeof rows)[number]): number | string => {
    if (key === 'date') return row.weekStart
    if (key === 'total') return row.current.attendance.total
    if (key === 'wow') return row.wowPct ?? -Infinity
    if (key === 'yoy') return row.growthPct ?? -Infinity
    if (key === 'newcomers') return row.current.newcomers
    if (key === 'blessings') return row.current.blessings.total
    return row.weekStart
  }
  return rows.sort((a, b) => {
    const av = valueOf(a)
    const bv = valueOf(b)
    if (typeof av === 'string' || typeof bv === 'string') {
      return String(av).localeCompare(String(bv)) * sign
    }
    return (av - bv) * sign
  })
})

const title = computed(() => {
  if (props.view === 'quarters') return 'Quarterly comparison report'
  if (props.view === 'months') return 'Monthly growth report'
  if (props.view === 'weeks') return 'Weekly growth report'
  if (props.view === 'charts') return 'Annual charts & trends'
  return 'Annual ministry report'
})
const description = computed(() => {
  if (props.view === 'quarters')
    return 'Q1–Q4 attendance, newcomers, blessings, programme activity and growth against the prior year.'
  if (props.view === 'months')
    return 'Month-by-month attendance, newcomers, blessings and month-over-month / year-over-year growth.'
  if (props.view === 'weeks')
    return 'Week-by-week attendance and growth, with prior-year same-week comparison.'
  if (props.view === 'charts')
    return 'Dedicated visual summary: MTD/QTD/YTD, monthly and weekly trends, branch comparison and growth.'
  return 'Year summary in the style of the branch annual compilation: service attendance, newcomers, blessings, special programmes, projects, celebrations and funerals — downloadable as a DOCX for a branch, zone or area.'
})

const periodTone: Record<AnnualPeriodCard['key'], string> = {
  mtd: 'border-sky-200 bg-sky-50 dark:border-sky-900 dark:bg-sky-950/40',
  qtd: 'border-violet-200 bg-violet-50 dark:border-violet-900 dark:bg-violet-950/40',
  ytd: 'border-emerald-200 bg-emerald-50 dark:border-emerald-900 dark:bg-emerald-950/40',
}
const periodLabelTone: Record<AnnualPeriodCard['key'], string> = {
  mtd: 'text-sky-700 dark:text-sky-300',
  qtd: 'text-violet-700 dark:text-violet-300',
  ytd: 'text-emerald-700 dark:text-emerald-300',
}

function pct(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return `${value > 0 ? '+' : ''}${value}%`
}
function freqText(metrics: { frequency: number }, notHeld: number): string {
  if (metrics.frequency === 0 && notHeld > 0) return 'Not held'
  return num(metrics.frequency)
}
function num(value: number | null | undefined): string {
  return formatInt(value ?? 0)
}
function avg(value: { average: number } | undefined | null): string {
  return value ? num(value.average) : '—'
}
function countFestival(reportValue: AnnualReport | null, key: string): number {
  if (!reportValue) return 0
  if (key === 'newBirths') return reportValue.celebrations.newBirths.length
  if (key === 'weddings') return reportValue.celebrations.weddings.length
  if (key === 'funerals') return reportValue.celebrations.funerals.length
  return reportValue.celebrations.other.length
}

const monthChart = computed(() => {
  const r = report.value
  if (!r) return { labels: [], series: [] }
  return {
    labels: r.months.map((m: AnnualMonthRow) => m.label),
    series: [
      {
        label: String(r.filters.year),
        values: r.months.map((m: AnnualMonthRow) => m.current.attendance.total),
        accent: 'blue' as const,
      },
      {
        label: String(r.filters.priorYear),
        values: r.months.map((m: AnnualMonthRow) => m.prior.attendance.total),
        accent: 'slate' as const,
        dashed: true,
      },
    ],
  }
})
const quarterChart = computed(() => {
  const r = report.value
  if (!r) return { labels: [], series: [] }
  return {
    labels: r.quarters.map((q: AnnualQuarterRow) => q.label),
    series: [
      {
        label: String(r.filters.year),
        values: r.quarters.map((q: AnnualQuarterRow) => q.current.attendance.total),
        accent: 'blue' as const,
      },
      {
        label: String(r.filters.priorYear),
        values: r.quarters.map((q: AnnualQuarterRow) => q.prior.attendance.total),
        accent: 'slate' as const,
        dashed: true,
      },
    ],
  }
})
const weekChart = computed(() => {
  const r = report.value
  if (!r) return { labels: [], series: [] }
  return {
    labels: r.weeks.map((w: AnnualWeekRow) => w.label),
    series: [
      {
        label: String(r.filters.year),
        values: r.weeks.map((w: AnnualWeekRow) => w.current.attendance.total),
        accent: 'green' as const,
      },
      {
        label: String(r.filters.priorYear),
        values: r.weeks.map((w: AnnualWeekRow) => w.prior.attendance.total),
        accent: 'slate' as const,
        dashed: true,
      },
    ],
  }
})
const newcomerQuarterChart = computed(() => {
  const r = report.value
  if (!r) return { labels: [], series: [] }
  return {
    labels: r.quarters.map((q: AnnualQuarterRow) => q.label),
    series: [
      {
        label: 'Newcomers',
        values: r.quarters.map((q: AnnualQuarterRow) => q.current.newcomers),
        accent: 'teal' as const,
      },
      {
        label: 'Blessings',
        values: r.quarters.map((q: AnnualQuarterRow) => q.current.blessings.total),
        accent: 'amber' as const,
      },
    ],
  }
})
const branchAttendanceChart = computed(() => {
  const r = report.value
  if (!r) return []
  return [...r.branches]
    .sort((a, b) => b.attendance.total - a.attendance.total)
    .slice(0, 12)
    .map((b) => ({ label: b.branchName, value: b.attendance.total }))
})
const branchNewcomerChart = computed(() => {
  const r = report.value
  if (!r) return []
  return [...r.branches]
    .sort((a, b) => b.newcomers - a.newcomers)
    .slice(0, 12)
    .map((b) => ({ label: b.branchName, value: b.newcomers }))
})
</script>

<template>
  <div>
    <PageHeader :title="title" :description="description">
      <template #actions>
        <UButton
          :to="docxUrl"
          target="_blank"
          rel="noopener"
          icon="i-lucide-file-text"
          label="Download DOCX"
        />
        <UButton
          to="/reports"
          color="neutral"
          variant="ghost"
          icon="i-lucide-arrow-left"
          label="Reports"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="reports" active="/reports/annual" />

    <nav
      aria-label="Annual report views"
      class="mb-4 flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
    >
      <UButton
        v-for="tab in [
          { label: 'Annual', to: '/reports/annual', title: 'Annual year report' },
          {
            label: 'Qtr',
            to: '/reports/quarters',
            title: 'Quarterly comparisons (Q1–Q4)',
          },
          { label: 'Mth', to: '/reports/months', title: 'Monthly growth' },
          { label: 'Wks', to: '/reports/weeks', title: 'Weekly growth' },
          { label: 'Charts', to: '/reports/charts', title: 'Charts and trends' },
        ]"
        :key="tab.to"
        :to="tab.to"
        size="sm"
        :variant="route.path === tab.to ? 'soft' : 'ghost'"
        :color="route.path === tab.to ? 'primary' : 'neutral'"
        :label="tab.label"
        :title="tab.title"
      />
    </nav>

    <UCard class="mb-4">
      <div class="grid gap-3 lg:grid-cols-[1fr_auto_auto] lg:items-end">
        <PageFilterBar v-model:scope="pageScope" />
        <UFormField label="Service type">
          <USelect
            v-model="service"
            :items="serviceOptions"
            class="w-64"
            aria-label="Filter report by service type"
          />
        </UFormField>
        <UFormField label="Report year">
          <USelect v-model="year" :items="yearOptions" class="w-32" />
        </UFormField>
      </div>
      <p v-if="report" class="mt-2 text-xs text-gray-500">
        {{ report.filters.scopeLabel }} · {{ report.filters.year }} compared with
        {{ report.filters.priorYear }}
        <template v-if="selectedServiceLabel">
          · service: {{ selectedServiceLabel }}
        </template>
        · generated {{ report.filters.generatedAt }}
      </p>
      <p v-if="report" class="mt-1 text-xs text-gray-500">
        Attendance calculation baseline: {{ report.baseline.label }}
      </p>
      <p
        v-if="report?.filters.service"
        class="mt-1 text-xs text-sky-700 dark:text-sky-300"
      >
        Service filter applies to attendance totals, growth and charts; newcomers,
        blessings, programmes and milestones remain branch-wide.
      </p>
    </UCard>

    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not build the annual report"
      :description="error.message"
    />
    <UAlert
      v-if="warnings.length > 0"
      class="mb-4"
      color="warning"
      variant="subtle"
      title="Some sections are unavailable"
      :description="warnings.join(', ')"
    />
    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else-if="report">
      <div class="mb-4 grid gap-3 sm:grid-cols-3">
        <div
          v-for="period in report.periods"
          :key="period.key"
          class="rounded-xl border p-4"
          :class="periodTone[period.key]"
        >
          <p
            class="text-xs font-semibold uppercase tracking-wide"
            :class="periodLabelTone[period.key]"
          >
            {{ period.label }}
          </p>
          <p class="mt-2 text-2xl font-bold tabular-nums">
            {{ num(period.current.attendance.total) }}
          </p>
          <p class="text-xs text-gray-600 dark:text-gray-300">
            Attendance · avg {{ avg(period.current.attendance) }} ·
            {{ pct(period.growthPct) }} YoY
          </p>
          <p class="mt-1 text-xs text-gray-600 dark:text-gray-300">
            Newcomers {{ num(period.current.newcomers) }} · Blessings
            {{ num(period.current.blessings.total) }}
          </p>
        </div>
      </div>

      <!-- YEAR VIEW -->
      <template v-if="view === 'year'">
        <div class="mb-4 grid grid-cols-2 gap-3 xl:grid-cols-4">
          <ScoreCard
            label="Total attendance"
            :value="num(report.summary.current.attendance.total)"
            accent="blue"
          />
          <ScoreCard
            label="Attendance average"
            :value="num(report.summary.current.attendance.average)"
            accent="violet"
          />
          <ScoreCard
            label="Newcomers"
            :value="num(report.summary.current.newcomers)"
            accent="teal"
          />
          <ScoreCard
            label="Blessings"
            :value="num(report.summary.current.blessings.total)"
            accent="amber"
          />
          <ScoreCard
            label="Special programmes"
            :value="String(report.summary.current.programs.count)"
            accent="rose"
          />
          <ScoreCard
            label="Programme attendance"
            :value="num(report.summary.current.programs.attendance)"
            accent="indigo"
          />
          <ScoreCard
            label="Programme cost"
            :value="formatMoney(report.summary.current.programs.cost)"
            accent="blue"
          />
          <ScoreCard
            label="Child dedications"
            :value="num(report.summary.current.childDedications)"
            accent="green"
          />
        </div>

        <UCard class="mb-4">
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h3 class="text-sm font-semibold">
                Attendance by service — {{ report.filters.year }} vs
                {{ report.filters.priorYear }}
              </h3>
              <UButton
                :to="docxUrl"
                target="_blank"
                rel="noopener"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-download"
                label="DOCX"
              />
            </div>
          </template>
          <div class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Service</th>
                  <th class="px-2 py-2 text-right font-medium">
                    {{ report.filters.year }} Freq
                  </th>
                  <th class="px-2 py-2 text-right font-medium">Total</th>
                  <th class="px-2 py-2 text-right font-medium">Average</th>
                  <th class="px-2 py-2 text-right font-medium">Peak</th>
                  <th class="px-2 py-2 text-right font-medium">
                    {{ report.filters.priorYear }} Freq
                  </th>
                  <th class="px-2 py-2 text-right font-medium">Total</th>
                  <th class="px-2 py-2 text-right font-medium">Average</th>
                  <th class="px-2 py-2 text-right font-medium">Growth</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="row in report.services" :key="row.key">
                  <td class="px-2 py-2 font-medium">{{ row.label }}</td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ freqText(row.current, row.notHeld?.current ?? 0) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.current.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.current.average) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.current.peak) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ freqText(row.prior, row.notHeld?.prior ?? 0) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.prior.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.prior.average) }}
                  </td>
                  <td
                    class="px-2 py-2 text-right tabular-nums"
                    :class="
                      (row.growthPct ?? 0) < 0
                        ? 'text-red-600'
                        : 'text-emerald-700 dark:text-emerald-300'
                    "
                  >
                    {{ pct(row.growthPct) }}
                  </td>
                </tr>
                <tr v-if="report.services.length === 0">
                  <td colspan="9" class="px-2 py-4 text-gray-500">
                    No attendance sessions found for this scope/year.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p class="mt-2 text-xs text-gray-500">
            For a branch, Average = total ÷ frequency and Peak = highest weekly
            attendance. For a zone/area total, Average and Peak are the sum of each
            branch's own average and peak, matching the branch annual compilation.
          </p>
        </UCard>

        <div class="mb-4 grid gap-4 xl:grid-cols-2">
          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">
                Newcomers & blessings by quarter
              </h3></template
            >
            <div class="overflow-x-auto">
              <table v-table-standard class="min-w-full text-left text-sm">
                <thead>
                  <tr
                    class="border-b text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                  >
                    <th class="px-2 py-2 font-medium">Quarter</th>
                    <th class="px-2 py-2 text-right font-medium">Newcomers</th>
                    <th class="px-2 py-2 text-right font-medium">Sal.</th>
                    <th class="px-2 py-2 text-right font-medium">San.</th>
                    <th class="px-2 py-2 text-right font-medium">Bapt.</th>
                    <th class="px-2 py-2 text-right font-medium">Rean.</th>
                    <th class="px-2 py-2 text-right font-medium">Heal.</th>
                    <th class="px-2 py-2 text-right font-medium">Other</th>
                    <th class="px-2 py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr v-for="q in report.quarters" :key="q.label">
                    <td class="px-2 py-2 font-medium">{{ q.label }}</td>
                    <td class="px-2 py-2 text-right tabular-nums">
                      {{ num(q.current.newcomers) }}
                    </td>
                    <td class="px-2 py-2 text-right tabular-nums">
                      {{ num(q.current.blessings.salvation) }}
                    </td>
                    <td class="px-2 py-2 text-right tabular-nums">
                      {{ num(q.current.blessings.sanctification) }}
                    </td>
                    <td class="px-2 py-2 text-right tabular-nums">
                      {{ num(q.current.blessings.baptismHolyGhost) }}
                    </td>
                    <td class="px-2 py-2 text-right tabular-nums">
                      {{ num(q.current.blessings.reanointing) }}
                    </td>
                    <td class="px-2 py-2 text-right tabular-nums">
                      {{ num(q.current.blessings.healing) }}
                    </td>
                    <td class="px-2 py-2 text-right tabular-nums">
                      {{ num(q.current.blessings.other) }}
                    </td>
                    <td class="px-2 py-2 text-right font-semibold tabular-nums">
                      {{ num(q.current.blessings.total) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UCard>

          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">Quarterly attendance trend</h3></template
            >
            <TrendChart
              :labels="quarterChart.labels"
              :series="quarterChart.series"
              :height="190"
            />
          </UCard>
        </div>

        <UCard class="mb-4">
          <template #header
            ><h3 class="text-sm font-semibold">
              Special programmes — {{ report.filters.year }} vs
              {{ report.filters.priorYear }}
            </h3></template
          >
          <div class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Programme</th>
                  <th class="px-2 py-2 text-right font-medium">
                    {{ report.filters.year }} count
                  </th>
                  <th class="px-2 py-2 text-right font-medium">Attendance</th>
                  <th class="px-2 py-2 text-right font-medium">Cost</th>
                  <th class="px-2 py-2 text-right font-medium">
                    {{ report.filters.priorYear }} count
                  </th>
                  <th class="px-2 py-2 text-right font-medium">Attendance</th>
                  <th class="px-2 py-2 text-right font-medium">Cost</th>
                  <th class="px-2 py-2 text-right font-medium">Growth</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="row in report.programmes" :key="row.program">
                  <td class="px-2 py-2 font-medium">{{ row.label }}</td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.current.count) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.current.attendance) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    ₦{{ formatMoney(row.current.cost) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.prior.count) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.prior.attendance) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    ₦{{ formatMoney(row.prior.cost) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ pct(row.growthPct) }}
                  </td>
                </tr>
                <tr v-if="report.programmes.length === 0">
                  <td colspan="8" class="px-2 py-4 text-gray-500">
                    No special programmes recorded.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>

        <UCard v-if="report.branches.length > 1" class="mb-4">
          <template #header
            ><h3 class="text-sm font-semibold">Branch comparison</h3></template
          >
          <div class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Branch</th>
                  <th class="px-2 py-2 text-right font-medium">Attendance</th>
                  <th class="px-2 py-2 text-right font-medium">Avg</th>
                  <th class="px-2 py-2 text-right font-medium">Growth</th>
                  <th class="px-2 py-2 text-right font-medium">Newcomers</th>
                  <th class="px-2 py-2 text-right font-medium">Blessings</th>
                  <th class="px-2 py-2 text-right font-medium">Programmes</th>
                  <th class="px-2 py-2 text-right font-medium">Projects</th>
                  <th class="px-2 py-2 text-right font-medium">Weddings</th>
                  <th class="px-2 py-2 text-right font-medium">Funerals</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="row in report.branches" :key="row.branchId">
                  <td class="px-2 py-2 font-medium">{{ row.branchName }}</td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.attendance.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.attendance.average) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ pct(row.growthPct) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.newcomers) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.blessings.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.programs.count) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.projects) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.weddings) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(row.funerals) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>

        <div class="mb-4 grid gap-4 xl:grid-cols-2">
          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">
                Branch projects, infrastructure & quarterly highlights
              </h3></template
            >
            <p v-if="report.projects.length === 0" class="text-sm text-gray-500">
              No quarterly branch reports recorded for this year.
            </p>
            <div v-else class="space-y-3">
              <div
                v-for="p in report.projects"
                :key="p.id"
                class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
              >
                <p class="font-medium">{{ p.branchName }} · {{ p.quarter }}</p>
                <p
                  v-if="p.infrastructureStatus"
                  class="mt-1 text-xs text-gray-600 dark:text-gray-300"
                >
                  <strong>Infrastructure:</strong> {{ p.infrastructureStatus }}
                </p>
                <p
                  v-if="p.ongoingProjects"
                  class="mt-1 text-xs text-gray-600 dark:text-gray-300"
                >
                  <strong>Ongoing projects:</strong> {{ p.ongoingProjects }}
                </p>
                <p
                  v-if="p.recentProjects"
                  class="mt-1 text-xs text-gray-600 dark:text-gray-300"
                >
                  <strong>Recent projects:</strong> {{ p.recentProjects }}
                </p>
                <p
                  v-if="p.challenges"
                  class="mt-1 text-xs text-gray-600 dark:text-gray-300"
                >
                  <strong>Challenges:</strong> {{ p.challenges }}
                </p>
                <p
                  v-if="p.testimony"
                  class="mt-1 text-xs text-gray-600 dark:text-gray-300"
                >
                  <strong>Testimony:</strong> {{ p.testimony }}
                </p>
                <p
                  v-if="p.nextQuarterPlan"
                  class="mt-1 text-xs text-gray-600 dark:text-gray-300"
                >
                  <strong>Next quarter:</strong> {{ p.nextQuarterPlan }}
                </p>
              </div>
            </div>
          </UCard>

          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">
                Celebrations & pastoral milestones
              </h3></template
            >
            <div class="space-y-4 text-sm">
              <div>
                <h4 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  New babies ({{ report.celebrations.newBirths.length }})
                </h4>
                <p
                  v-if="report.celebrations.newBirths.length === 0"
                  class="text-xs text-gray-500"
                >
                  None recorded.
                </p>
                <ul v-else class="mt-1 space-y-1 text-xs">
                  <li v-for="item in report.celebrations.newBirths" :key="item.id">
                    {{ item.date }} · {{ item.branchName }} · {{ item.personName || '—' }}
                    {{ item.title ? `— ${item.title}` : '' }}
                  </li>
                </ul>
              </div>
              <div>
                <h4 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Weddings ({{ report.celebrations.weddings.length }})
                </h4>
                <p
                  v-if="report.celebrations.weddings.length === 0"
                  class="text-xs text-gray-500"
                >
                  None recorded.
                </p>
                <ul v-else class="mt-1 space-y-1 text-xs">
                  <li v-for="item in report.celebrations.weddings" :key="item.id">
                    {{ item.date }} · {{ item.branchName }} · {{ item.personName || '—' }}
                  </li>
                </ul>
              </div>
              <div>
                <h4 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Funerals ({{ report.celebrations.funerals.length }})
                </h4>
                <p
                  v-if="report.celebrations.funerals.length === 0"
                  class="text-xs text-gray-500"
                >
                  None recorded.
                </p>
                <ul v-else class="mt-1 space-y-1 text-xs">
                  <li v-for="item in report.celebrations.funerals" :key="item.id">
                    {{ item.date }} · {{ item.branchName }} ·
                    {{ item.personName || 'Deceased' }}
                  </li>
                </ul>
              </div>
              <div>
                <h4 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Other celebrations ({{ report.celebrations.other.length }})
                </h4>
                <ul
                  v-if="report.celebrations.other.length > 0"
                  class="mt-1 space-y-1 text-xs"
                >
                  <li v-for="item in report.celebrations.other" :key="item.id">
                    {{ item.date }} · {{ item.branchName }} ·
                    {{ item.personName || '—' }} — {{ item.type }}
                  </li>
                </ul>
                <p v-else class="text-xs text-gray-500">None recorded.</p>
              </div>
            </div>
          </UCard>
        </div>
      </template>

      <!-- QUARTERS VIEW -->
      <template v-else-if="view === 'quarters'">
        <UCard class="mb-4">
          <template #header
            ><h3 class="text-sm font-semibold">
              Q1–Q4 comparison — {{ report.filters.year }} vs
              {{ report.filters.priorYear }}
            </h3></template
          >
          <div class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Quarter</th>
                  <th class="px-2 py-2 text-right font-medium">Freq</th>
                  <th class="px-2 py-2 text-right font-medium">Attendance</th>
                  <th class="px-2 py-2 text-right font-medium">Peak</th>
                  <th class="px-2 py-2 text-right font-medium">Average</th>
                  <th class="px-2 py-2 text-right font-medium">Newcomers</th>
                  <th class="px-2 py-2 text-right font-medium">Blessings</th>
                  <th class="px-2 py-2 text-right font-medium">
                    {{ report.filters.priorYear }} Attendance
                  </th>
                  <th class="px-2 py-2 text-right font-medium">YoY</th>
                  <th class="px-2 py-2 text-right font-medium">QoQ</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="q in report.quarters" :key="q.label">
                  <td class="px-2 py-2 font-medium">{{ q.label }}</td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(q.current.attendance.frequency) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(q.current.attendance.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(q.current.attendance.peak) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(q.current.attendance.average) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(q.current.newcomers) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(q.current.blessings.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(q.prior.attendance.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ pct(q.growthPct) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">{{ pct(q.qoqPct) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>

        <div class="mb-4 grid gap-4 xl:grid-cols-2">
          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">Quarterly attendance trend</h3></template
            >
            <TrendChart
              :labels="quarterChart.labels"
              :series="quarterChart.series"
              :height="210"
            />
          </UCard>
          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">
                Newcomers and blessings by quarter
              </h3></template
            >
            <TrendChart
              :labels="newcomerQuarterChart.labels"
              :series="newcomerQuarterChart.series"
              :height="210"
            />
          </UCard>
        </div>

        <UCard v-if="report.branches.length > 1">
          <template #header
            ><h3 class="text-sm font-semibold">Branch quarterly snapshot</h3></template
          >
          <div class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Branch</th>
                  <th class="px-2 py-2 text-right font-medium">YTD attendance</th>
                  <th class="px-2 py-2 text-right font-medium">Avg</th>
                  <th class="px-2 py-2 text-right font-medium">Growth</th>
                  <th class="px-2 py-2 text-right font-medium">Newcomers</th>
                  <th class="px-2 py-2 text-right font-medium">Blessings</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="b in report.branches" :key="b.branchId">
                  <td class="px-2 py-2 font-medium">{{ b.branchName }}</td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(b.attendance.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(b.attendance.average) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ pct(b.growthPct) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(b.newcomers) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(b.blessings.total) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </template>

      <!-- MONTHS VIEW -->
      <template v-else-if="view === 'months'">
        <UCard class="mb-4">
          <template #header
            ><h3 class="text-sm font-semibold">Monthly attendance trend</h3></template
          >
          <TrendChart
            :labels="monthChart.labels"
            :series="monthChart.series"
            :height="240"
          />
        </UCard>
        <UCard class="mb-4">
          <template #header
            ><h3 class="text-sm font-semibold">
              Monthly growth — {{ report.filters.year }} vs {{ report.filters.priorYear }}
            </h3></template
          >
          <div class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Month</th>
                  <th class="px-2 py-2 text-right font-medium">Freq</th>
                  <th class="px-2 py-2 text-right font-medium">Attendance</th>
                  <th class="px-2 py-2 text-right font-medium">Peak</th>
                  <th class="px-2 py-2 text-right font-medium">Average</th>
                  <th class="px-2 py-2 text-right font-medium">Newcomers</th>
                  <th class="px-2 py-2 text-right font-medium">Blessings</th>
                  <th class="px-2 py-2 text-right font-medium">
                    {{ report.filters.priorYear }} Attendance
                  </th>
                  <th class="px-2 py-2 text-right font-medium">YoY</th>
                  <th class="px-2 py-2 text-right font-medium">MoM</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="m in report.months" :key="m.month">
                  <td class="px-2 py-2 font-medium">{{ m.label }}</td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(m.current.attendance.frequency) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(m.current.attendance.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(m.current.attendance.peak) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(m.current.attendance.average) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(m.current.newcomers) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(m.current.blessings.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(m.prior.attendance.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ pct(m.growthPct) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">{{ pct(m.momPct) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </template>

      <!-- WEEKS VIEW -->
      <template v-else-if="view === 'weeks'">
        <UCard class="mb-4">
          <template #header
            ><h3 class="text-sm font-semibold">Weekly attendance trend</h3></template
          >
          <TrendChart
            :labels="weekChart.labels"
            :series="weekChart.series"
            :height="240"
          />
        </UCard>
        <UCard class="mb-4">
          <template #header>
            <div class="flex flex-wrap items-end justify-between gap-2">
              <h3 class="text-sm font-semibold">
                Weekly growth — {{ report.filters.year }} vs
                {{ report.filters.priorYear }}
              </h3>
              <UFormField label="Sort weeks by">
                <USelect v-model="sortWeeksBy" :items="weekSortOptions" class="w-60" />
              </UFormField>
            </div>
          </template>
          <div class="max-h-[34rem] overflow-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead class="sticky top-0 bg-white dark:bg-gray-900">
                <tr
                  class="border-b text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-2 py-2 font-medium">Week starting</th>
                  <th class="px-2 py-2 text-right font-medium">Freq</th>
                  <th class="px-2 py-2 text-right font-medium">Attendance</th>
                  <th class="px-2 py-2 text-right font-medium">Average</th>
                  <th class="px-2 py-2 text-right font-medium">Newcomers</th>
                  <th class="px-2 py-2 text-right font-medium">Blessings</th>
                  <th class="px-2 py-2 text-right font-medium">WoW</th>
                  <th class="px-2 py-2 text-right font-medium">YoY</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="w in sortedWeeks" :key="w.weekStart">
                  <td class="px-2 py-2 font-medium">{{ w.label }}</td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(w.current.attendance.frequency) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(w.current.attendance.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(w.current.attendance.average) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(w.current.newcomers) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ num(w.current.blessings.total) }}
                  </td>
                  <td class="px-2 py-2 text-right tabular-nums">{{ pct(w.wowPct) }}</td>
                  <td class="px-2 py-2 text-right tabular-nums">
                    {{ pct(w.growthPct) }}
                  </td>
                </tr>
                <tr v-if="report.weeks.length === 0">
                  <td colspan="8" class="px-2 py-4 text-gray-500">
                    No weekly attendance found for this scope/year.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </template>

      <!-- CHARTS VIEW -->
      <template v-else-if="view === 'charts'">
        <div class="mb-4 grid gap-4 xl:grid-cols-2">
          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">
                Monthly attendance — {{ report.filters.year }} vs
                {{ report.filters.priorYear }}
              </h3></template
            >
            <TrendChart
              :labels="monthChart.labels"
              :series="monthChart.series"
              :height="230"
            />
          </UCard>
          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">
                Weekly attendance — {{ report.filters.year }} vs
                {{ report.filters.priorYear }}
              </h3></template
            >
            <TrendChart
              :labels="weekChart.labels"
              :series="weekChart.series"
              :height="230"
            />
          </UCard>
          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">
                Quarterly attendance & growth context
              </h3></template
            >
            <TrendChart
              :labels="quarterChart.labels"
              :series="quarterChart.series"
              :height="230"
            />
          </UCard>
          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">
                Newcomers and blessings by quarter
              </h3></template
            >
            <TrendChart
              :labels="newcomerQuarterChart.labels"
              :series="newcomerQuarterChart.series"
              :height="230"
            />
          </UCard>
        </div>
        <div class="mb-4 grid gap-4 xl:grid-cols-2">
          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">Top branches by attendance</h3></template
            >
            <BarChart
              :items="branchAttendanceChart"
              :height="230"
              :format="(value: number) => num(value)"
            />
          </UCard>
          <UCard>
            <template #header
              ><h3 class="text-sm font-semibold">Top branches by newcomers</h3></template
            >
            <BarChart
              :items="branchNewcomerChart"
              :height="230"
              :format="(value: number) => num(value)"
            />
          </UCard>
        </div>
        <UCard>
          <template #header
            ><h3 class="text-sm font-semibold">
              Milestones & programme snapshot
            </h3></template
          >
          <div class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
            <div class="rounded-xl bg-rose-50 p-3 dark:bg-rose-950/40">
              <p class="text-2xl font-bold tabular-nums">
                {{ countFestival(report, 'newBirths') }}
              </p>
              <p class="text-xs text-rose-700 dark:text-rose-300">New babies</p>
            </div>
            <div class="rounded-xl bg-violet-50 p-3 dark:bg-violet-950/40">
              <p class="text-2xl font-bold tabular-nums">
                {{ countFestival(report, 'weddings') }}
              </p>
              <p class="text-xs text-violet-700 dark:text-violet-300">Weddings</p>
            </div>
            <div class="rounded-xl bg-slate-100 p-3 dark:bg-slate-900">
              <p class="text-2xl font-bold tabular-nums">
                {{ countFestival(report, 'funerals') }}
              </p>
              <p class="text-xs text-slate-700 dark:text-slate-300">Funerals</p>
            </div>
            <div class="rounded-xl bg-amber-50 p-3 dark:bg-amber-950/40">
              <p class="text-2xl font-bold tabular-nums">
                {{ num(report.summary.current.programs.count) }}
              </p>
              <p class="text-xs text-amber-700 dark:text-amber-300">Special programmes</p>
            </div>
          </div>
        </UCard>
      </template>
    </template>
  </div>
</template>
