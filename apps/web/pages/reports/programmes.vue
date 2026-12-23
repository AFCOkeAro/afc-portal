<script setup lang="ts">
import {
  ATTENDANCE_SPECIAL_PROGRAMS,
  ATTENDANCE_SPECIAL_PROGRAM_LABELS,
} from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import { formatInt } from '~/utils/format'

definePageMeta({ middleware: 'staff' })

interface ProgrammeReportRow {
  id: string
  service_date: string
  branch: string | null
  branch_name: string | null
  programme: string
  programme_label: string
  title: string | null
  source: string | null
  services_count: number
  total_attendance: number
  male: number
  female: number
  children: number
  newcomers: number
  blessings_total: number
  updated_at: string | null
}
interface ProgrammeReportResponse {
  filters: {
    date_from: string
    date_to: string
    branch: string | null
    zone: string | null
    area: string | null
    program: string
  }
  rows: ProgrammeReportRow[]
  meta: {
    total: number
    page: number
    limit: number
    totals: {
      programmes: number
      total_attendance: number
      male: number
      female: number
      children: number
      newcomers: number
      blessings_total: number
    }
    by_programme: Array<{
      programme: string
      label: string
      count: number
      total_attendance: number
    }>
  }
}

const api = useApi()
const pageScope = ref({ area: '', zone: '', branch: '' })
const dateFrom = ref('2024-01-01')
const dateTo = ref(new Date().toISOString().slice(0, 10))
const program = ref('all')
const page = ref(1)
const limit = 50

const programOptions = [
  { label: 'All special programmes', value: 'all' },
  ...ATTENDANCE_SPECIAL_PROGRAMS.map((value) => ({
    label: ATTENDANCE_SPECIAL_PROGRAM_LABELS[value] ?? value,
    value,
  })),
]

const query = computed(() => ({
  date_from: dateFrom.value,
  date_to: dateTo.value,
  ...(program.value !== 'all' ? { program: program.value } : {}),
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
  page: page.value,
  limit,
}))

watch([pageScope, dateFrom, dateTo, program], () => {
  page.value = 1
})

const { data, pending, error, refresh } = await useAsyncData(
  'programme-report',
  () =>
    api.get<ProgrammeReportResponse>('/api/reports/programmes', {
      query: query.value,
    }),
  { watch: [query] },
)

const csvUrl = computed(() => {
  const params = new URLSearchParams(
    Object.fromEntries(
      Object.entries(query.value)
        .filter(([key]) => key !== 'page' && key !== 'limit')
        .map(([key, value]) => [key, String(value)]),
    ),
  )
  return `/api/reports/programmes.csv?${params.toString()}`
})

const totalPages = computed(() =>
  Math.max(1, Math.ceil((data.value?.meta.total ?? 0) / limit)),
)
function formatDate(value: string): string {
  if (!value) return '—'
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
}
</script>

<template>
  <div>
    <PageHeader
      title="Programme reports"
      description="Named special programmes, Retreat and Rally attendance — with titles, totals, male/female/children splits, newcomers and blessings."
    >
      <template #actions>
        <UButton
          :to="csvUrl"
          target="_blank"
          rel="noopener"
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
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
    <SectionHubTabs group="reports" active="/reports/programmes" />

    <UCard class="mb-4">
      <PageFilterBar v-model:scope="pageScope" class="mb-3" />
      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <UFormField label="From">
          <UInput v-model="dateFrom" type="date" class="w-full" />
        </UFormField>
        <UFormField label="To">
          <UInput v-model="dateTo" type="date" class="w-full" />
        </UFormField>
        <UFormField label="Programme type" class="sm:col-span-2">
          <USelect v-model="program" :items="programOptions" class="w-full" />
        </UFormField>
      </div>
      <div class="mt-3 flex justify-end">
        <UButton
          size="xs"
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
      title="Could not build the programme report"
      :description="error.message"
    />

    <div v-if="pending && !data" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else-if="data">
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
        <ScoreCard
          label="Programmes"
          :value="formatInt(data.meta.totals.programmes)"
          accent="blue"
        />
        <ScoreCard
          label="Total attendance"
          :value="formatInt(data.meta.totals.total_attendance)"
          accent="green"
        />
        <ScoreCard label="Male" :value="formatInt(data.meta.totals.male)" accent="blue" />
        <ScoreCard
          label="Female"
          :value="formatInt(data.meta.totals.female)"
          accent="rose"
        />
        <ScoreCard
          label="Children"
          :value="formatInt(data.meta.totals.children)"
          accent="amber"
        />
        <ScoreCard
          label="Blessings"
          :value="formatInt(data.meta.totals.blessings_total)"
          accent="violet"
        />
      </div>

      <UCard v-if="data.meta.by_programme.length > 0" class="mt-4">
        <template #header>
          <h2 class="text-sm font-semibold">Breakdown by programme</h2>
        </template>
        <div class="flex flex-wrap gap-2">
          <UBadge
            v-for="item in data.meta.by_programme"
            :key="item.programme"
            color="neutral"
            variant="subtle"
          >
            {{ item.label }} · {{ item.count }} ·
            {{ formatInt(item.total_attendance) }}
          </UBadge>
        </div>
      </UCard>

      <UCard class="mt-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-sm font-semibold">
              Special programmes ({{ formatInt(data.meta.total) }})
            </h2>
            <div v-if="totalPages > 1" class="flex items-center gap-2 text-xs">
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                label="Previous"
                :disabled="page <= 1"
                @click="page -= 1"
              />
              <span class="text-gray-500">{{ page }} / {{ totalPages }}</span>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                label="Next"
                :disabled="page >= totalPages"
                @click="page += 1"
              />
            </div>
          </div>
        </template>

        <EmptyState
          v-if="data.rows.length === 0"
          title="No special programmes in this range"
          description="Special programme sheets recorded under Weekly attendance will appear here with their titles and Retreat/Rally labels."
        />
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th class="px-2 py-2 font-medium">Date</th>
                <th class="px-2 py-2 font-medium">Branch</th>
                <th class="px-2 py-2 font-medium">Programme</th>
                <th class="px-2 py-2 font-medium">Title / note</th>
                <th class="px-2 py-2 text-right font-medium">Total</th>
                <th class="px-2 py-2 text-right font-medium">Male</th>
                <th class="px-2 py-2 text-right font-medium">Female</th>
                <th class="px-2 py-2 text-right font-medium">Children</th>
                <th class="px-2 py-2 text-right font-medium">Newcomers</th>
                <th class="px-2 py-2 text-right font-medium">Blessings</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in data.rows" :key="row.id">
                <td class="whitespace-nowrap px-2 py-2.5 align-top text-xs text-gray-500">
                  {{ formatDate(row.service_date) }}
                </td>
                <td class="px-2 py-2.5 align-top">
                  {{ row.branch_name || 'Area-wide' }}
                </td>
                <td class="px-2 py-2.5 align-top">
                  <UBadge color="primary" variant="subtle" size="xs">
                    {{ row.programme_label }}
                  </UBadge>
                </td>
                <td class="px-2 py-2.5 align-top text-xs">
                  {{ row.title || '—' }}
                </td>
                <td class="px-2 py-2.5 text-right align-top tabular-nums">
                  {{ formatInt(row.total_attendance) }}
                </td>
                <td class="px-2 py-2.5 text-right align-top tabular-nums">
                  {{ formatInt(row.male) }}
                </td>
                <td class="px-2 py-2.5 text-right align-top tabular-nums">
                  {{ formatInt(row.female) }}
                </td>
                <td class="px-2 py-2.5 text-right align-top tabular-nums">
                  {{ formatInt(row.children) }}
                </td>
                <td class="px-2 py-2.5 text-right align-top tabular-nums">
                  {{ formatInt(row.newcomers) }}
                </td>
                <td class="px-2 py-2.5 text-right align-top tabular-nums">
                  {{ formatInt(row.blessings_total) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </template>
  </div>
</template>
