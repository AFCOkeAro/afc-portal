<script setup lang="ts">
import { formatInt, formatMoney } from '~/utils/format'
import type { ChurchGrowthReport } from '~/server/utils/church-growth'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()

const query = computed(() => ({
  ...(typeof route.query.area === 'string' && route.query.area
    ? { area: route.query.area }
    : {}),
  ...(typeof route.query.zone === 'string' && route.query.zone
    ? { zone: route.query.zone }
    : {}),
  ...(typeof route.query.branch === 'string' && route.query.branch
    ? { branch: route.query.branch }
    : {}),
  ...(typeof route.query.years === 'string' && route.query.years
    ? { years: route.query.years }
    : {}),
}))

const { data, pending, error } = await useAsyncData('reports-church-growth-print', () =>
  api.get<{ data: ChurchGrowthReport }>('/api/reports/church-growth', {
    query: query.value,
  }),
)
const report = computed<ChurchGrowthReport | null>(() => data.value?.data ?? null)
const years = computed(() => report.value?.years ?? [])

function pct(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'n/a'
  return `${value >= 0 ? '+' : ''}${value}%`
}
function trendLabel(trend: string): string {
  if (trend === 'growing') return 'Growing'
  if (trend === 'declining') return 'Declining'
  if (trend === 'stable') return 'Stable'
  return 'No data'
}
function printPage(): void {
  if (typeof window !== 'undefined') window.print()
}

onMounted(() => {
  if (typeof window !== 'undefined' && route.query.autoprint === '1' && report.value) {
    window.setTimeout(() => window.print(), 500)
  }
})
</script>

<template>
  <div class="mx-auto max-w-5xl bg-white p-4 text-gray-900 print:p-0">
    <div class="mb-4 flex items-center justify-between gap-2 print:hidden">
      <NuxtLink
        to="/reports/church-growth"
        class="text-sm font-medium text-primary-700 hover:underline"
      >
        ← Back to Church growth analytics
      </NuxtLink>
      <UButton
        icon="i-lucide-printer"
        label="Print / Save as PDF"
        :disabled="!report"
        @click="printPage"
      />
    </div>

    <div v-if="pending" class="py-10 text-center text-sm text-gray-500">
      Building report…
    </div>
    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      title="Could not build church growth analytics"
      :description="error.message"
    />
    <template v-else-if="report">
      <header class="border-b border-gray-300 pb-3">
        <h1 class="text-2xl font-bold">AFC Church Growth Report</h1>
        <p class="mt-1 text-sm text-gray-600">
          Scope: <strong>{{ report.scopeLabel }}</strong> · Years:
          {{ years.join(', ') }} · Generated
          {{ new Date(report.generatedAt).toLocaleString() }}
        </p>
      </header>

      <section class="mt-5">
        <h2 class="text-base font-semibold">Growth scorecard</h2>
        <table v-table-standard class="mt-2 w-full border-collapse text-left text-xs">
          <thead>
            <tr class="border-b border-gray-300">
              <th class="py-1.5 pr-2">Metric</th>
              <th v-for="year in years" :key="year" class="py-1.5 px-2 text-right">
                {{ year }}
              </th>
              <th class="py-1.5 px-2 text-right">Change</th>
              <th class="py-1.5 px-2 text-right">Change %</th>
              <th class="py-1.5 px-2 text-right">CAGR %</th>
              <th class="py-1.5 pl-2">Trend</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in report.scorecard"
              :key="row.key"
              class="border-b border-gray-100"
            >
              <td class="py-1.5 pr-2 font-medium">{{ row.label }}</td>
              <td
                v-for="year in years"
                :key="year"
                class="py-1.5 px-2 text-right tabular-nums"
              >
                {{
                  row.unit === 'currency'
                    ? formatMoney(row.byYear[String(year)] ?? 0)
                    : formatInt(row.byYear[String(year)] ?? 0)
                }}
              </td>
              <td class="py-1.5 px-2 text-right tabular-nums">
                {{ formatInt(row.change) }}
              </td>
              <td class="py-1.5 px-2 text-right tabular-nums">
                {{ pct(row.changePct) }}
              </td>
              <td class="py-1.5 px-2 text-right tabular-nums">
                {{ pct(row.cagrPct) }}
              </td>
              <td class="py-1.5 pl-2">{{ trendLabel(row.trend) }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section v-if="report.insights.length > 0" class="mt-5">
        <h2 class="text-base font-semibold">Key insights</h2>
        <ul class="mt-2 space-y-1 text-xs">
          <li v-for="insight in report.insights" :key="insight.title">
            <strong>{{ insight.title }}:</strong> {{ insight.detail }}
          </li>
        </ul>
      </section>

      <section v-if="report.targetComparisons.length > 0" class="mt-5">
        <h2 class="text-base font-semibold">Branch yearly targets</h2>
        <table v-table-standard class="mt-2 w-full border-collapse text-left text-xs">
          <thead>
            <tr class="border-b border-gray-300">
              <th class="py-1.5 pr-2">Branch</th>
              <th class="py-1.5 px-2">Year</th>
              <th class="py-1.5 px-2 text-right">Attendance</th>
              <th class="py-1.5 px-2 text-right">Newcomers</th>
              <th class="py-1.5 px-2 text-right">Blessings</th>
              <th class="py-1.5 px-2 text-right">Special programme</th>
              <th class="py-1.5 pl-2">Status</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="row in report.targetComparisons"
              :key="`${row.branchId}-${row.year}`"
              class="border-b border-gray-100"
            >
              <td class="py-1.5 pr-2 font-medium">
                {{ row.branchName }}
                <span v-if="row.zoneName" class="text-gray-500">
                  ({{ row.zoneName }})
                </span>
              </td>
              <td class="py-1.5 px-2">{{ row.year }}</td>
              <td class="py-1.5 px-2 text-right tabular-nums">
                {{ formatInt(row.attendance_actual) }} /
                {{ formatInt(row.attendance_target) }}
                <span class="block text-[10px] text-gray-500">
                  {{ pct(row.attendance_pct) }}
                </span>
              </td>
              <td class="py-1.5 px-2 text-right tabular-nums">
                {{ formatInt(row.newcomers_actual) }} /
                {{ formatInt(row.newcomers_target) }}
                <span class="block text-[10px] text-gray-500">
                  {{ pct(row.newcomers_pct) }}
                </span>
              </td>
              <td class="py-1.5 px-2 text-right tabular-nums">
                {{ formatInt(row.blessings_actual) }} /
                {{ formatInt(row.blessings_target) }}
                <span class="block text-[10px] text-gray-500">
                  {{ pct(row.blessings_pct) }}
                </span>
              </td>
              <td class="py-1.5 px-2 text-right tabular-nums">
                {{ formatInt(row.special_program_attendance_actual) }} /
                {{ formatInt(row.special_program_attendance_target) }}
                <span class="block text-[10px] text-gray-500">
                  {{ pct(row.special_program_attendance_pct) }}
                </span>
              </td>
              <td class="py-1.5 pl-2 capitalize">{{ row.status }}</td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="mt-5">
        <h2 class="text-base font-semibold">Attendance by service</h2>
        <table v-table-standard class="mt-2 w-full border-collapse text-left text-xs">
          <thead>
            <tr class="border-b border-gray-300">
              <th class="py-1.5 pr-2">Service</th>
              <th v-for="year in years" :key="year" class="py-1.5 px-2 text-right">
                {{ year }}
              </th>
              <th class="py-1.5 px-2 text-right">Share</th>
              <th class="py-1.5 pl-2 text-right">Change %</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="service in report.services"
              :key="service.key"
              class="border-b border-gray-100"
            >
              <td class="py-1.5 pr-2 font-medium">{{ service.label }}</td>
              <td
                v-for="year in years"
                :key="year"
                class="py-1.5 px-2 text-right tabular-nums"
              >
                {{ formatInt(service.byYear[String(year)]?.total ?? 0) }}
              </td>
              <td class="py-1.5 px-2 text-right tabular-nums">
                {{ service.sharePctLastYear ?? 0 }}%
              </td>
              <td class="py-1.5 pl-2 text-right tabular-nums">
                {{ pct(service.changePct) }}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section class="mt-5">
        <h2 class="text-base font-semibold">Branch growth leaderboard</h2>
        <table v-table-standard class="mt-2 w-full border-collapse text-left text-xs">
          <thead>
            <tr class="border-b border-gray-300">
              <th class="py-1.5 pr-2">#</th>
              <th class="py-1.5 px-2">Branch</th>
              <th class="py-1.5 px-2">Zone</th>
              <th v-for="year in years" :key="year" class="py-1.5 px-2 text-right">
                {{ year }}
              </th>
              <th class="py-1.5 px-2 text-right">Change %</th>
              <th class="py-1.5 pl-2 text-right">Newcomer %</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="branch in report.branches"
              :key="branch.branchId"
              class="border-b border-gray-100"
            >
              <td class="py-1.5 pr-2">{{ branch.rankLastYear }}</td>
              <td class="py-1.5 px-2 font-medium">{{ branch.branchName }}</td>
              <td class="py-1.5 px-2">{{ branch.zoneName ?? '—' }}</td>
              <td
                v-for="year in years"
                :key="year"
                class="py-1.5 px-2 text-right tabular-nums"
              >
                {{ formatInt(branch.byYear[String(year)]?.attendance ?? 0) }}
              </td>
              <td class="py-1.5 px-2 text-right tabular-nums">
                {{ pct(branch.attendance.changePct) }}
              </td>
              <td class="py-1.5 pl-2 text-right tabular-nums">
                {{ pct(branch.newcomers.changePct) }}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <section v-if="report.programmes.length > 0" class="mt-5">
        <h2 class="text-base font-semibold">Special programmes</h2>
        <table v-table-standard class="mt-2 w-full border-collapse text-left text-xs">
          <thead>
            <tr class="border-b border-gray-300">
              <th class="py-1.5 pr-2">Programme</th>
              <th v-for="year in years" :key="year" class="py-1.5 px-2 text-right">
                {{ year }}
              </th>
              <th class="py-1.5 pl-2 text-right">Change %</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="programme in report.programmes"
              :key="programme.program"
              class="border-b border-gray-100"
            >
              <td class="py-1.5 pr-2 font-medium">{{ programme.label }}</td>
              <td
                v-for="year in years"
                :key="year"
                class="py-1.5 px-2 text-right tabular-nums"
              >
                {{ formatInt(programme.byYear[String(year)]?.attendance ?? 0) }}
              </td>
              <td class="py-1.5 pl-2 text-right tabular-nums">
                {{ pct(programme.changePct) }}
              </td>
            </tr>
          </tbody>
        </table>
      </section>

      <footer class="mt-6 border-t border-gray-300 pt-2 text-[10px] text-gray-500">
        Generated from the AFC portal Church growth analytics pipeline ({{
          report.scopeLabel
        }}
        · {{ years.join(', ') }}).
      </footer>
    </template>
  </div>
</template>
