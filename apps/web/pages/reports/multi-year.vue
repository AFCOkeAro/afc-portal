<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import { formatInt, formatMoney } from '~/utils/format'

definePageMeta({ middleware: 'staff' })

interface MetricsView {
  frequency: number
  total: number
  average: number
  peak: number
  notHeld?: number
}
interface BlessingRow {
  salvation: number
  sanctification: number
  baptismHolyGhost: number
  reanointing: number
  healing: number
  other: number
  total: number
}
interface MultiYearResponse {
  years: number[]
  scopeLabel: string
  services: Array<{
    key: string
    label: string
    byYear: Record<string, MetricsView>
  }>
  programmes: Array<{
    program: string
    label: string
    byYear: Record<string, { count: number; attendance: number; cost: number }>
  }>
  newcomers: Record<string, { total: number; quarters: number[] }>
  blessings: Record<string, BlessingRow>
  bibleStudy: {
    totals: Record<string, MetricsView>
    centres: Array<{
      id: string
      name: string
      branchName: string
      status: string | null
      byYear: Record<string, MetricsView>
    }>
  }
  warnings: string[]
}

const api = useApi()
const pageScope = ref({ area: '', zone: '', branch: '' })
const query = computed(() => ({
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
}))

const { data, pending, error } = await useAsyncData(
  'reports-multi-year',
  () =>
    api.get<{ data: MultiYearResponse }>('/api/reports/multi-year', {
      query: query.value,
    }),
  { watch: [query] },
)
const report = computed<MultiYearResponse | null>(() => data.value?.data ?? null)
const years = computed(() => report.value?.years ?? [2023, 2024, 2025, 2026])

function metricCell(
  byYear: Record<string, MetricsView>,
  year: number,
): MetricsView | null {
  return byYear[String(year)] ?? null
}
function metricNotHeld(metric: MetricsView | null): boolean {
  return Boolean(metric && metric.frequency === 0 && (metric.notHeld ?? 0) > 0)
}
function programmeCell(
  byYear: Record<string, { count: number; attendance: number; cost: number }>,
  year: number,
): { count: number; attendance: number; cost: number } | null {
  return byYear[String(year)] ?? null
}
function blessingRows(
  row: BlessingRow | undefined,
): Array<{ key: keyof BlessingRow; label: string }> {
  void row
  return [
    { key: 'salvation', label: 'Salvation' },
    { key: 'sanctification', label: 'Sanctification' },
    { key: 'baptismHolyGhost', label: 'Baptism of the Holy Ghost' },
    { key: 'reanointing', label: 'Re-anointing' },
    { key: 'healing', label: 'Healing' },
    { key: 'other', label: 'Other blessings' },
    { key: 'total', label: 'Total blessings' },
  ]
}
const blessingTypes = blessingRows(undefined)
</script>

<template>
  <div>
    <PageHeader
      title="Multi-year comparison"
      description="2023–2026 side-by-side attendance by service, special programmes, newcomers, blessings by type and Bible Study centres — same figures as the annual report."
    />
    <SectionHubTabs group="reports" active="/reports/multi-year" />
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
      title="Could not build the multi-year comparison"
      :description="error.message"
    />
    <template v-else-if="report">
      <p class="mt-4 text-sm text-gray-500">
        Scope:
        <strong class="text-gray-700 dark:text-gray-200">{{ report.scopeLabel }}</strong>
        · Years: {{ years.join(', ') }}
      </p>

      <UCard class="mt-4">
        <template #header>
          <div>
            <h2 class="font-semibold">
              Attendance by service — {{ years[0] }} to {{ years.at(-1) }}
            </h2>
            <p class="text-xs text-gray-500">
              Total attendance per year (average per held session in brackets). “Not held”
              appears where only not-held records exist.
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
                  <template
                    v-if="
                      metricCell(service.byYear, year) &&
                      !metricNotHeld(metricCell(service.byYear, year))
                    "
                  >
                    <span class="font-semibold">
                      {{ formatInt(metricCell(service.byYear, year)?.total ?? 0) }}
                    </span>
                    <span class="block text-[11px] text-gray-500">
                      avg {{ metricCell(service.byYear, year)?.average ?? 0 }} ·
                      {{ metricCell(service.byYear, year)?.frequency ?? 0 }} session(s)
                    </span>
                  </template>
                  <span
                    v-else-if="metricNotHeld(metricCell(service.byYear, year))"
                    class="text-xs text-gray-500"
                    >Not held</span
                  >
                  <span v-else class="text-gray-400">—</span>
                </td>
              </tr>
              <tr v-if="report.services.length === 0">
                <td
                  :colspan="years.length + 1"
                  class="px-3 py-6 text-center text-gray-500"
                >
                  No service attendance recorded in these years.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard class="mt-4">
        <template #header>
          <div>
            <h2 class="font-semibold">Special programmes</h2>
            <p class="text-xs text-gray-500">
              Attendance, number of programmes and cost per programme type.
            </p>
          </div>
        </template>
        <div class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr
                class="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
              >
                <th class="px-3 py-2 font-medium">Programme</th>
                <th
                  v-for="year in years"
                  :key="year"
                  class="px-3 py-2 text-right font-medium"
                >
                  {{ year }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="programme in report.programmes" :key="programme.program">
                <td class="px-3 py-2 font-medium">{{ programme.label }}</td>
                <td
                  v-for="year in years"
                  :key="year"
                  class="px-3 py-2 text-right tabular-nums"
                >
                  <template v-if="programmeCell(programme.byYear, year)">
                    <span class="font-semibold">
                      {{
                        formatInt(programmeCell(programme.byYear, year)?.attendance ?? 0)
                      }}
                    </span>
                    <span class="block text-[11px] text-gray-500">
                      {{ programmeCell(programme.byYear, year)?.count ?? 0 }} programme(s)
                      ·
                      {{ formatMoney(programmeCell(programme.byYear, year)?.cost ?? 0) }}
                    </span>
                  </template>
                  <span v-else class="text-gray-400">—</span>
                </td>
              </tr>
              <tr v-if="report.programmes.length === 0">
                <td
                  :colspan="years.length + 1"
                  class="px-3 py-6 text-center text-gray-500"
                >
                  No special programmes recorded in these years.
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
              <h2 class="font-semibold">Newcomers</h2>
              <p class="text-xs text-gray-500">
                Total newcomers per year with the quarterly split.
              </p>
            </div>
          </template>
          <div class="overflow-x-auto">
            <table class="min-w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-3 py-2 font-medium">Period</th>
                  <th
                    v-for="year in years"
                    :key="year"
                    class="px-3 py-2 text-right font-medium"
                  >
                    {{ year }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="(label, index) in ['Q1', 'Q2', 'Q3', 'Q4']" :key="label">
                  <td class="px-3 py-2 font-medium">{{ label }}</td>
                  <td
                    v-for="year in years"
                    :key="year"
                    class="px-3 py-2 text-right tabular-nums"
                  >
                    {{ formatInt(report.newcomers[String(year)]?.quarters[index] ?? 0) }}
                  </td>
                </tr>
                <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                  <td class="px-3 py-2">Total</td>
                  <td
                    v-for="year in years"
                    :key="year"
                    class="px-3 py-2 text-right tabular-nums"
                  >
                    {{ formatInt(report.newcomers[String(year)]?.total ?? 0) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <div>
              <h2 class="font-semibold">Blessings by type</h2>
              <p class="text-xs text-gray-500">
                Salvation, sanctification, Holy Ghost baptism and other blessings.
              </p>
            </div>
          </template>
          <div class="overflow-x-auto">
            <table class="min-w-full text-left text-sm">
              <thead>
                <tr
                  class="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
                >
                  <th class="px-3 py-2 font-medium">Blessing</th>
                  <th
                    v-for="year in years"
                    :key="year"
                    class="px-3 py-2 text-right font-medium"
                  >
                    {{ year }}
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr
                  v-for="type in blessingTypes"
                  :key="type.key"
                  :class="
                    type.key === 'total'
                      ? 'bg-gray-50 font-semibold dark:bg-gray-900'
                      : ''
                  "
                >
                  <td class="px-3 py-2">{{ type.label }}</td>
                  <td
                    v-for="year in years"
                    :key="year"
                    class="px-3 py-2 text-right tabular-nums"
                  >
                    {{ formatInt(report.blessings[String(year)]?.[type.key] ?? 0) }}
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
            <h2 class="font-semibold">Bible Study centres</h2>
            <p class="text-xs text-gray-500">
              Attendance per Bible Study centre (Church main centre included where data
              exists).
            </p>
          </div>
        </template>
        <div class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr
                class="border-b border-gray-200 text-xs uppercase tracking-wide text-gray-500 dark:border-gray-800"
              >
                <th class="px-3 py-2 font-medium">Centre</th>
                <th
                  v-for="year in years"
                  :key="year"
                  class="px-3 py-2 text-right font-medium"
                >
                  {{ year }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="centre in report.bibleStudy.centres" :key="centre.id">
                <td class="px-3 py-2">
                  <span class="font-medium">{{ centre.name }}</span>
                  <span class="block text-[11px] text-gray-500">
                    {{ centre.branchName
                    }}<template v-if="centre.status && centre.status !== 'active'">
                      · {{ centre.status }}</template
                    >
                  </span>
                </td>
                <td
                  v-for="year in years"
                  :key="year"
                  class="px-3 py-2 text-right tabular-nums"
                >
                  <template v-if="metricCell(centre.byYear, year)">
                    <span class="font-semibold">
                      {{ formatInt(metricCell(centre.byYear, year)?.total ?? 0) }}
                    </span>
                    <span class="block text-[11px] text-gray-500">
                      avg {{ metricCell(centre.byYear, year)?.average ?? 0 }} ·
                      {{ metricCell(centre.byYear, year)?.frequency ?? 0 }} session(s)
                    </span>
                  </template>
                  <span v-else class="text-gray-400">—</span>
                </td>
              </tr>
              <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                <td class="px-3 py-2">All Bible Study centres</td>
                <td
                  v-for="year in years"
                  :key="year"
                  class="px-3 py-2 text-right tabular-nums"
                >
                  {{ formatInt(report.bibleStudy.totals[String(year)]?.total ?? 0) }}
                </td>
              </tr>
              <tr v-if="report.bibleStudy.centres.length === 0">
                <td
                  :colspan="years.length + 1"
                  class="px-3 py-6 text-center text-gray-500"
                >
                  No Bible Study centre attendance recorded in these years.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UAlert
        v-if="report.warnings.length > 0"
        class="mt-4"
        color="warning"
        variant="subtle"
        title="Some report sections were unavailable"
        :description="report.warnings.join(', ')"
      />
    </template>
  </div>
</template>
