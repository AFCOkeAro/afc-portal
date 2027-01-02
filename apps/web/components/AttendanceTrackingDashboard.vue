<script setup lang="ts">
import { attendanceSpecialProgramLabel } from '@afc/shared'

interface TrackingWeek {
  index: number
  label: string
  week_start: string
  week_end: string
  sunday: { submitted: number; expected: number; rate: number; missing: string[] }
  bible_study: { submitted: number; expected: number; rate: number; missing: string[] }
  special_programs: {
    submitted: number
    expected: number
    rate: number
    count: number
    programs: Array<{
      id: string
      branch: string | null
      branch_name: string
      service_date: string
      special_program: string | null
    }>
  }
}
interface TrackingResponse {
  data: {
    month: string
    weeks: TrackingWeek[]
    branches: Array<{ id: string; name: string }>
    totals: {
      branches: number
      weeks: number
      sunday: { submitted: number; expected: number; rate: number }
      bible_study: { submitted: number; expected: number; rate: number }
      special_programs: { submitted: number; expected: number; rate: number }
    }
  }
}

const api = useApi()
const pageScope = ref({ area: '', zone: '', branch: '' })
const month = ref(new Date().toISOString().slice(0, 7))
const query = computed(() => ({
  month: month.value,
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
}))
const { data, pending, error, refresh } = await useAsyncData(
  'attendance-tracking-dashboard',
  () =>
    api.get<TrackingResponse>('/api/attendance/tracking', {
      query: query.value,
    }),
  { watch: [query] },
)
const report = computed(() => data.value?.data ?? null)
const weekColumns: TableColumnDef<Record<string, never>>[] = [
  { key: 'record', label: 'Record' },
  { key: 'counts', label: 'Submitted / expected' },
  { key: 'rate', label: 'Rate' },
  { key: 'details', label: 'Details' },
]
const { visibleKeys: weekVisibleKeys, isVisible: weekColumnVisible } =
  useColumnVisibility('attendance-tracking-weekly', weekColumns)
const weekOrder = ref<'asc' | 'desc'>('asc')
const orderedWeeks = computed(() => {
  const list = [...(report.value?.weeks ?? [])]
  return weekOrder.value === 'asc'
    ? list.sort((a, b) => a.week_start.localeCompare(b.week_start))
    : list.sort((a, b) => b.week_start.localeCompare(a.week_start))
})
function barWidth(rate: number): string {
  return `${Math.max(0, Math.min(100, rate))}%`
}
function rateColor(rate: number): 'success' | 'warning' | 'error' {
  if (rate >= 80) return 'success'
  if (rate >= 50) return 'warning'
  return 'error'
}
</script>

<template>
  <div>
    <UCard class="mb-4">
      <PageFilterBar v-model:scope="pageScope" class="mb-3" />
      <div class="flex flex-wrap items-end gap-3">
        <UFormField label="Month">
          <UInput v-model="month" type="month" class="w-48" />
        </UFormField>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          :loading="pending"
          @click="refresh()"
        />
        <UButton
          :to="`/attendance/weekly/print?from=${month}-01&to=${month}-31${pageScope.branch ? `&branch=${pageScope.branch}` : ''}`"
          target="_blank"
          rel="noopener"
          color="neutral"
          variant="outline"
          icon="i-lucide-printer"
          label="Print weekly Sunday sheets"
        />
      </div>
    </UCard>

    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not load the tracking dashboard"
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
      <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <UCard>
          <p class="text-xs uppercase tracking-wide text-gray-500">Sunday service</p>
          <p class="mt-1 text-3xl font-semibold tabular-nums">
            {{ report.totals.sunday.rate }}%
          </p>
          <p class="mt-1 text-xs text-gray-500">
            {{ report.totals.sunday.submitted }} of
            {{ report.totals.sunday.expected }} branch-week submissions
          </p>
          <div class="mt-3 h-2 overflow-hidden rounded bg-gray-100 dark:bg-gray-800">
            <div
              class="h-2 rounded bg-primary-600"
              :style="{ width: barWidth(report.totals.sunday.rate) }"
            />
          </div>
        </UCard>
        <UCard>
          <p class="text-xs uppercase tracking-wide text-gray-500">Bible Study</p>
          <p class="mt-1 text-3xl font-semibold tabular-nums">
            {{ report.totals.bible_study.rate }}%
          </p>
          <p class="mt-1 text-xs text-gray-500">
            {{ report.totals.bible_study.submitted }} of
            {{ report.totals.bible_study.expected }} branch-week submissions
          </p>
          <div class="mt-3 h-2 overflow-hidden rounded bg-gray-100 dark:bg-gray-800">
            <div
              class="h-2 rounded bg-teal-600"
              :style="{ width: barWidth(report.totals.bible_study.rate) }"
            />
          </div>
        </UCard>
        <UCard>
          <p class="text-xs uppercase tracking-wide text-gray-500">Special programmes</p>
          <p class="mt-1 text-3xl font-semibold tabular-nums">
            {{ report.totals.special_programs.rate }}%
          </p>
          <p class="mt-1 text-xs text-gray-500">
            {{ report.totals.special_programs.submitted }} branch-weeks · special
            programmes by week
          </p>
          <div class="mt-3 h-2 overflow-hidden rounded bg-gray-100 dark:bg-gray-800">
            <div
              class="h-2 rounded bg-violet-600"
              :style="{ width: barWidth(report.totals.special_programs.rate) }"
            />
          </div>
        </UCard>
      </div>

      <UCard class="mt-4">
        <template #header>
          <div class="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold">
                {{ report.month }} submission rate by week
              </h2>
              <p class="text-xs text-gray-500">
                {{ report.branches.length }} branches in scope · weeks run Monday to
                Sunday and each Sunday anchors its week.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <USelect
                v-model="weekOrder"
                :items="[
                  { label: 'Weeks: earliest first', value: 'asc' },
                  { label: 'Weeks: latest first', value: 'desc' },
                ]"
                class="w-48"
                aria-label="Sort weeks"
              />
              <ColumnVisibilityMenu v-model="weekVisibleKeys" :columns="weekColumns" />
            </div>
          </div>
        </template>
        <div class="space-y-4">
          <div
            v-for="week in orderedWeeks"
            :key="week.week_start"
            class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          >
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="text-sm font-semibold">
                {{ week.label }} · {{ week.week_start }} → {{ week.week_end }}
              </h3>
              <span class="text-xs text-gray-500">
                Sunday {{ week.sunday.submitted }}/{{ week.sunday.expected }} · Bible
                Study {{ week.bible_study.submitted }}/{{ week.bible_study.expected }} ·
                Special {{ week.special_programs.submitted }}/{{
                  week.special_programs.expected
                }}
              </span>
            </div>
            <div class="mt-3 overflow-x-auto">
              <table v-table-standard class="min-w-full text-left text-sm">
                <thead>
                  <tr class="text-xs uppercase tracking-wide text-gray-500">
                    <th
                      v-if="weekColumnVisible('record')"
                      class="px-2 py-1.5 font-medium"
                    >
                      Record
                    </th>
                    <th
                      v-if="weekColumnVisible('counts')"
                      class="px-2 py-1.5 font-medium"
                    >
                      Submitted / expected
                    </th>
                    <th v-if="weekColumnVisible('rate')" class="px-2 py-1.5 font-medium">
                      Rate
                    </th>
                    <th
                      v-if="weekColumnVisible('details')"
                      class="px-2 py-1.5 font-medium"
                    >
                      Details
                    </th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr>
                    <td v-if="weekColumnVisible('record')" class="px-2 py-2 font-medium">
                      Sunday service (Worship)
                    </td>
                    <td v-if="weekColumnVisible('counts')" class="px-2 py-2 tabular-nums">
                      {{ week.sunday.submitted }} / {{ week.sunday.expected }}
                    </td>
                    <td v-if="weekColumnVisible('rate')" class="px-2 py-2">
                      <UBadge
                        :color="rateColor(week.sunday.rate)"
                        variant="subtle"
                        size="xs"
                      >
                        {{ week.sunday.rate }}%
                      </UBadge>
                    </td>
                    <td
                      v-if="weekColumnVisible('details')"
                      class="px-2 py-2 text-xs text-gray-500"
                    >
                      <template v-if="week.sunday.missing.length === 0">
                        All branches submitted.
                      </template>
                      <template v-else>
                        Missing:
                        <span v-for="(name, idx) in week.sunday.missing" :key="name">
                          {{ name }}{{ idx < week.sunday.missing.length - 1 ? ', ' : '' }}
                        </span>
                      </template>
                    </td>
                  </tr>
                  <tr>
                    <td v-if="weekColumnVisible('record')" class="px-2 py-2 font-medium">
                      Bible Study
                    </td>
                    <td v-if="weekColumnVisible('counts')" class="px-2 py-2 tabular-nums">
                      {{ week.bible_study.submitted }} / {{ week.bible_study.expected }}
                    </td>
                    <td v-if="weekColumnVisible('rate')" class="px-2 py-2">
                      <UBadge
                        :color="rateColor(week.bible_study.rate)"
                        variant="subtle"
                        size="xs"
                      >
                        {{ week.bible_study.rate }}%
                      </UBadge>
                    </td>
                    <td
                      v-if="weekColumnVisible('details')"
                      class="px-2 py-2 text-xs text-gray-500"
                    >
                      <template v-if="week.bible_study.missing.length === 0">
                        All branches submitted.
                      </template>
                      <template v-else>
                        Missing:
                        <span v-for="(name, idx) in week.bible_study.missing" :key="name">
                          {{ name
                          }}{{ idx < week.bible_study.missing.length - 1 ? ', ' : '' }}
                        </span>
                      </template>
                    </td>
                  </tr>
                  <tr>
                    <td v-if="weekColumnVisible('record')" class="px-2 py-2 font-medium">
                      Special programmes
                    </td>
                    <td v-if="weekColumnVisible('counts')" class="px-2 py-2 tabular-nums">
                      {{ week.special_programs.submitted }} /
                      {{ week.special_programs.expected }}
                      <span class="text-xs text-gray-500">
                        ({{ week.special_programs.count }} programme{{
                          week.special_programs.count === 1 ? '' : 's'
                        }})
                      </span>
                    </td>
                    <td v-if="weekColumnVisible('rate')" class="px-2 py-2">
                      <UBadge
                        :color="rateColor(week.special_programs.rate)"
                        variant="subtle"
                        size="xs"
                      >
                        {{ week.special_programs.rate }}%
                      </UBadge>
                    </td>
                    <td v-if="weekColumnVisible('details')" class="px-2 py-2 text-xs">
                      <template v-if="week.special_programs.programs.length === 0">
                        <span class="text-gray-500">No special programmes recorded.</span>
                      </template>
                      <div
                        v-for="program in week.special_programs.programs"
                        :key="program.id"
                        class="mb-1"
                      >
                        {{ program.service_date }} · {{ program.branch_name }} ·
                        {{
                          program.special_program
                            ? attendanceSpecialProgramLabel(program.special_program)
                            : 'Special programme'
                        }}
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
          <p v-if="report.weeks.length === 0" class="text-sm text-gray-500">
            No Sundays found in {{ report.month }}.
          </p>
        </div>
      </UCard>
    </template>
  </div>
</template>
