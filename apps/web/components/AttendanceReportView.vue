<script setup lang="ts">
/**
 * AttendanceReportView — the split-contract report, embeddable.
 * Lives on /attendance as the Report tab (combined register, Dec 2026).
 */

import type {
  AttendanceReport,
  AttendanceReportGroup,
  AttendanceReportPeriod,
} from '~/types/portal'
import {
  ATTENDANCE_SPECIAL_PROGRAMS,
  ATTENDANCE_SPECIAL_PROGRAM_LABELS,
} from '@afc/shared'
import { formatDelta, formatInt } from '~/utils/format'

const api = useApi()

function isoToday(): string {
  return new Date().toISOString().slice(0, 10)
}

const groupBy = ref<AttendanceReportGroup>('branch')
const sessionType = ref('all')
const specialProgram = ref('all')
// Default window: full imported history. The worship import starts 2024-01-01,
// so a current-month default opened onto zero rows and read as "blank".
const period = ref<AttendanceReportPeriod>('custom')
const dateFrom = ref('2024-01-01')
const dateTo = ref(isoToday())
/** Shared page scope (area > zone > branch); the server narrows the aggregate. */
const pageScope = ref({ area: '', zone: '', branch: '' })
/** Year shortcut: sets an explicit Jan-1 to Dec-31 (or today) custom window. */
const year = ref<string>('all')
const yearOptions = computed(() => {
  const current = new Date().getUTCFullYear()
  return [
    { label: 'All years', value: 'all' },
    ...[current, current - 1, current - 2].map((y) => ({
      label: String(y),
      value: String(y),
    })),
  ]
})
const compare = ref(false)
const searchInput = ref('')
const search = ref('')
const page = ref(1)
const limit = 25
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (value: string) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = value.trim()
  }, 300)
})

function applyYear(value: string): void {
  year.value = value
  if (value === 'all') return
  const today = isoToday()
  dateFrom.value = `${value}-01-01`
  dateTo.value = `${value}-12-31` < today ? `${value}-12-31` : today
  period.value = 'custom'
}

const query = computed(() => ({
  group_by: groupBy.value,
  period: period.value,
  ...(sessionType.value !== 'all' ? { session_type: sessionType.value } : {}),
  ...(specialProgram.value !== 'all' ? { special_program: specialProgram.value } : {}),
  ...(search.value ? { search: search.value } : {}),
  ...(period.value === 'custom'
    ? { date_from: dateFrom.value, date_to: dateTo.value }
    : { date_to: dateTo.value }),
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
  ...(compare.value ? { compare_prior_year: 'true' } : {}),
  page: page.value,
  limit,
}))

watch(
  [
    groupBy,
    sessionType,
    specialProgram,
    period,
    dateFrom,
    dateTo,
    pageScope,
    compare,
    search,
  ],
  () => {
    page.value = 1
  },
  { deep: true },
)

const { data, pending, error, refresh } = await useAsyncData(
  'attendance-report',
  () => api.get<AttendanceReport>('/api/attendance/report', { query: query.value }),
  { watch: [query] },
)

const typeOptions = [
  { label: 'Any service type', value: 'all' },
  { label: 'Sunday School', value: 'sunday_school' },
  { label: 'Elementary', value: 'elementary' },
  { label: 'Devotional', value: 'devotional' },
  { label: 'Youth Service', value: 'youth_service' },
  { label: 'Revival Service', value: 'revival_service' },
  { label: 'Sunday Service', value: 'sunday_service' },
  { label: 'Midweek', value: 'midweek' },
  { label: 'Event', value: 'event' },
  { label: 'Camp', value: 'camp' },
  { label: 'Department', value: 'department' },
  { label: 'Special', value: 'special' },
  { label: 'Bible Study', value: 'bible_study' },
]

const specialProgramOptions = [
  { label: 'Any special program', value: 'all' },
  ...ATTENDANCE_SPECIAL_PROGRAMS.map((value: string) => ({
    label: ATTENDANCE_SPECIAL_PROGRAM_LABELS[value] ?? value,
    value,
  })),
]

const periodOptions = [
  { label: 'Weekly', value: 'weekly' },
  { label: 'Monthly', value: 'monthly' },
  { label: 'Quarterly', value: 'quarterly' },
  { label: 'Yearly', value: 'yearly' },
  { label: 'Custom range', value: 'custom' },
]

const groupOptions = [
  { label: 'By branch', value: 'branch' },
  { label: 'By zone', value: 'zone' },
]

const totalPages = computed(() =>
  Math.max(1, Math.ceil((data.value?.meta.total ?? 0) / limit)),
)
const summaryTotals = computed(() => {
  const rows = data.value?.summaries ?? []
  return {
    branches: rows.length,
    sessions: rows.reduce((sum, row) => sum + row.sessions, 0),
    male: rows.reduce((sum, row) => sum + row.male, 0),
    female: rows.reduce((sum, row) => sum + row.female, 0),
    total: rows.reduce((sum, row) => sum + row.total, 0),
    average: rows.reduce((sum, row) => sum + row.average, 0),
  }
})
function weeklyPrintUrl(): string {
  const params = new URLSearchParams()
  if (pageScope.value.branch) params.set('branch', pageScope.value.branch)
  params.set('from', dateFrom.value)
  params.set('to', dateTo.value)
  return `/attendance/weekly/print?${params.toString()}`
}

/** Average attendance = total headcount ÷ frequency, whole number. */
const averageAttendance = computed((): string => {
  const totals = data.value?.totals
  if (!totals || totals.sessions === 0) return '—'
  return formatInt(Math.round(totals.total / totals.sessions))
})

/** Up/down vs the prior year, absolute + percent (board convention). */
const compareDelta = computed((): string => {
  const totals = data.value?.totals
  const prior = data.value?.compare
  if (!totals || !prior || !prior.has_data) return '—'
  return formatDelta(totals.total, prior.total)
})

const csvUrl = computed(() => {
  const params = new URLSearchParams(
    Object.fromEntries(
      Object.entries(query.value).map(([key, value]) => [key, String(value)]),
    ),
  )
  params.delete('page')
  params.delete('limit')
  return `/api/attendance/report.csv?${params.toString()}`
})

function applySummary(): void {
  period.value = 'custom'
  dateFrom.value = '2024-01-01'
  dateTo.value = isoToday()
  year.value = 'all'
}

function groupLabel(row: AttendanceReport['rows'][number]): string {
  return groupBy.value === 'zone'
    ? (row.zone_name ?? 'Unassigned')
    : (row.branch_name ?? 'Unassigned')
}
</script>

<template>
  <div>
    <PageHeader
      title="Attendance report"
      description="Male/female totals by branch or zone, service, period and category."
    >
      <template #actions>
        <UButton
          to="/attendance"
          color="neutral"
          variant="ghost"
          icon="i-lucide-arrow-left"
          label="Sessions"
        />
        <UButton
          :to="csvUrl"
          target="_blank"
          rel="noopener"
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
        />
      </template>
    </PageHeader>
    <slot name="tabs" />

    <UCard>
      <PageFilterBar v-model:scope="pageScope" class="mb-3" />
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <UFormField label="Group by">
          <USelect v-model="groupBy" :items="groupOptions" class="w-full" />
        </UFormField>
        <UFormField label="Period">
          <USelect v-model="period" :items="periodOptions" class="w-full" />
        </UFormField>
        <UFormField label="Session type">
          <USelect v-model="sessionType" :items="typeOptions" class="w-full" />
        </UFormField>
        <UFormField label="Special program">
          <USelect
            v-model="specialProgram"
            :items="specialProgramOptions"
            class="w-full"
            aria-label="Filter by special program"
          />
        </UFormField>
        <UFormField label="Year">
          <USelect
            v-model="year"
            :items="yearOptions"
            value-key="value"
            label-key="label"
            class="w-full"
            @update:model-value="applyYear"
          />
        </UFormField>
        <UFormField v-if="period === 'custom'" label="From">
          <UInput v-model="dateFrom" type="date" class="w-full" />
        </UFormField>
        <UFormField label="To">
          <UInput v-model="dateTo" type="date" class="w-full" />
        </UFormField>
        <UFormField label="Search">
          <UInput
            v-model="searchInput"
            icon="i-lucide-search"
            placeholder="Branch, zone, service or category…"
            class="w-full"
            aria-label="Search attendance report"
          />
        </UFormField>
        <UFormField label="Compare with prior year">
          <USwitch v-model="compare" />
        </UFormField>
      </div>
      <div class="mt-3 flex flex-wrap justify-end gap-2">
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-printer"
          label="Print weekly Sunday sheet"
          :to="weeklyPrintUrl()"
          target="_blank"
          rel="noopener"
        />
      </div>

      <UAlert
        v-if="error"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Could not build the report"
        :description="error.message"
      />

      <div v-if="pending" class="mt-8 flex justify-center py-10">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <template v-else-if="data">
        <div class="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
          <StatCard
            label="Frequency count"
            :value="formatInt(data.totals.sessions)"
            hint="Recorded sessions in range"
          />
          <StatCard label="Male" :value="formatInt(data.totals.male)" />
          <StatCard label="Female" :value="formatInt(data.totals.female)" />
          <StatCard
            label="Total attendance"
            :value="formatInt(data.totals.total)"
            :hint="
              data.compare?.has_data
                ? `${data.compare.mode === 'previous_period' ? 'Previous period' : 'Prior year'}: ${formatInt(data.compare.total)} · ${compareDelta}`
                : undefined
            "
          />
          <StatCard
            label="Average attendance"
            :value="averageAttendance"
            hint="Total ÷ frequency count"
          />
        </div>

        <div class="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3 sm:gap-3">
          <StatCard
            label="Child dedications"
            :value="formatInt(data.additions?.child_dedications ?? 0)"
            hint="Recorded on Sunday sheets in range"
          />
          <StatCard
            label="Extended Sunday School"
            :value="formatInt(data.additions?.extended_sunday_school_sessions ?? 0)"
            hint="Branch Sundays marked extended"
          />
          <StatCard
            label="Combined classes"
            :value="formatInt(data.additions?.combined_class_sessions ?? 0)"
            hint="Branch Sundays marked combined"
          />
        </div>

        <UCard class="mt-6">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-sm font-semibold">All branches — sum and average</h2>
                <p class="text-xs text-gray-500">
                  One row per branch ({{ summaryTotals.branches }} branches) for
                  {{ data.filters.from }} to {{ data.filters.to }}. Average is total
                  attendance ÷ recorded
                  {{ data.filters.period === 'weekly' ? 'weeks' : 'dates' }}.
                </p>
              </div>
              <UBadge color="neutral" variant="subtle">
                {{ data.filters.period }}
              </UBadge>
            </div>
          </template>
          <div class="overflow-x-auto">
            <table
              class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
            >
              <thead>
                <tr
                  class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
                >
                  <th class="px-3 py-2 font-medium">Branch</th>
                  <th class="px-3 py-2 font-medium">Zone</th>
                  <th class="px-3 py-2 text-right font-medium">Recorded dates</th>
                  <th class="px-3 py-2 text-right font-medium">Male</th>
                  <th class="px-3 py-2 text-right font-medium">Female</th>
                  <th class="px-3 py-2 text-right font-medium">Total (sum)</th>
                  <th class="px-3 py-2 text-right font-medium">Average</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="row in data.summaries" :key="`summary-${row.branch}`">
                  <td class="px-3 py-2 font-medium">{{ row.branch_name }}</td>
                  <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                    {{ row.zone_name || '—' }}
                  </td>
                  <td class="px-3 py-2 text-right tabular-nums">
                    {{ formatInt(row.sessions) }}
                  </td>
                  <td class="px-3 py-2 text-right tabular-nums">
                    {{ formatInt(row.male) }}
                  </td>
                  <td class="px-3 py-2 text-right tabular-nums">
                    {{ formatInt(row.female) }}
                  </td>
                  <td class="px-3 py-2 text-right font-semibold tabular-nums">
                    {{ formatInt(row.total) }}
                  </td>
                  <td class="px-3 py-2 text-right font-semibold tabular-nums">
                    {{ formatInt(row.average) }}
                  </td>
                </tr>
              </tbody>
              <tfoot>
                <tr class="border-t border-gray-200 font-semibold dark:border-gray-700">
                  <td class="px-3 py-2" colspan="2">
                    Total ({{ summaryTotals.branches }} branches)
                  </td>
                  <td class="px-3 py-2 text-right tabular-nums">
                    {{ formatInt(summaryTotals.sessions) }}
                  </td>
                  <td class="px-3 py-2 text-right tabular-nums">
                    {{ formatInt(summaryTotals.male) }}
                  </td>
                  <td class="px-3 py-2 text-right tabular-nums">
                    {{ formatInt(summaryTotals.female) }}
                  </td>
                  <td class="px-3 py-2 text-right tabular-nums">
                    {{ formatInt(summaryTotals.total) }}
                  </td>
                  <td class="px-3 py-2 text-right tabular-nums">
                    {{ formatInt(summaryTotals.average) }}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </UCard>

        <div class="mt-6 flex items-center justify-between">
          <h2 class="text-base font-semibold">Breakdown</h2>
          <div class="flex gap-1" role="tablist" aria-label="Weekly or summary view">
            <UButton
              size="xs"
              :color="period === 'weekly' ? 'primary' : 'neutral'"
              :variant="period === 'weekly' ? 'solid' : 'ghost'"
              label="Weekly"
              role="tab"
              :aria-selected="period === 'weekly'"
              @click="period = 'weekly'"
            />
            <UButton
              size="xs"
              :color="period !== 'weekly' ? 'primary' : 'neutral'"
              :variant="period !== 'weekly' ? 'solid' : 'ghost'"
              label="Summary"
              role="tab"
              :aria-selected="period !== 'weekly'"
              @click="applySummary"
            />
          </div>
          <UButton
            color="neutral"
            variant="ghost"
            size="xs"
            icon="i-lucide-refresh-cw"
            label="Refresh"
            @click="refresh()"
          />
        </div>

        <EmptyState
          v-if="data.rows.length === 0"
          class="mt-4"
          title="No attendance in this range"
          description="Widen the date range or choose another branch."
        />

        <div v-else class="mt-4 overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th class="px-3 py-2 font-medium">
                  {{ groupBy === 'zone' ? 'Zone' : 'Branch' }}
                </th>
                <th class="px-3 py-2 font-medium">Service</th>
                <th class="px-3 py-2 font-medium">Date</th>
                <th class="px-3 py-2 font-medium">Category</th>
                <th class="px-3 py-2 font-medium">Male</th>
                <th class="px-3 py-2 font-medium">Female</th>
                <th class="px-3 py-2 font-medium">Total</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="row in data.rows"
                :key="`${row.branch ?? row.zone}-${row.service}-${row.date}-${row.category}`"
              >
                <td class="px-3 py-3 font-medium">{{ groupLabel(row) }}</td>
                <td class="px-3 py-3 capitalize">{{ row.service.replace(/_/g, ' ') }}</td>
                <td class="px-3 py-3 tabular-nums">{{ row.date }}</td>
                <td class="px-3 py-3 capitalize">
                  {{ row.category.replace(/_/g, ' ') }}
                </td>
                <td class="px-3 py-3 tabular-nums">{{ formatInt(row.male) }}</td>
                <td class="px-3 py-3 tabular-nums">{{ formatInt(row.female) }}</td>
                <td class="px-3 py-3 font-semibold tabular-nums">
                  {{ formatInt(row.total) }}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="border-t border-gray-200 dark:border-gray-700">
                <td class="px-3 py-3 font-semibold" colspan="4">Total</td>
                <td class="px-3 py-3 font-semibold tabular-nums">
                  {{ formatInt(data.totals.male) }}
                </td>
                <td class="px-3 py-3 font-semibold tabular-nums">
                  {{ formatInt(data.totals.female) }}
                </td>
                <td class="px-3 py-3 font-semibold tabular-nums">
                  {{ formatInt(data.totals.total) }}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div v-if="totalPages > 1" class="mt-4 flex items-center justify-between text-sm">
          <p class="text-gray-500 dark:text-gray-400">
            {{ data.meta.total }} groups · page {{ data.meta.page }} of {{ totalPages }}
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
              :disabled="page >= totalPages"
              @click="page += 1"
            />
          </div>
        </div>
      </template>
    </UCard>
  </div>
</template>
