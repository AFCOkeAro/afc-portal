<script setup lang="ts">
/**
 * Finance dashboard (hub tab 1): records, formulas, returns + monthly summary.
 * The monthly WECA summary is the same collector the returns CSV exports.
 */
import type { FinanceSummary } from '~/types/finance'

/* Embedded view — chrome is owned by /finance. */

const api = useApi()

const now = new Date()
const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
const currentPeriod = first.toISOString().slice(0, 7)
/** Starts on the current month, then snaps to the latest month with data. */
const period = ref(currentPeriod)
const periodDirty = ref(false)
const selectedYear = computed({
  get: () => period.value.slice(0, 4),
  set: (value: string) => {
    const month = period.value.slice(5, 7) || currentPeriod.slice(5, 7)
    period.value = `${value}-${month}`
    periodDirty.value = true
  },
})
const yearOptions = computed(() => {
  const current = new Date().getFullYear()
  const years = new Set<string>([
    String(current),
    String(current - 1),
    String(current - 2),
  ])
  const m = period.value.slice(0, 4)
  if (/^\d{4}$/.test(m)) years.add(m)
  return [...years]
    .sort((a, b) => Number(b) - Number(a))
    .map((value) => ({ label: value, value }))
})
const granularity = ref<'month' | 'quarter' | 'year'>('month')
const granularityOptions = [
  { label: 'Month', value: 'month' },
  { label: 'Quarter', value: 'quarter' },
  { label: 'Year', value: 'year' },
]

interface PaginatedResponse {
  data: Record<string, unknown>[]
  meta?: { total?: number }
}
async function countOf(
  url: string,
  extra: Record<string, unknown> = {},
): Promise<number | null> {
  try {
    const res = await api.get<PaginatedResponse>(url, {
      query: { page: 1, limit: 1, ...extra },
    })
    return typeof res.meta?.total === 'number' ? res.meta.total : null
  } catch {
    return null
  }
}

/** Shared page scope (area > zone > branch); the reads narrow server-side. */
const pageScope = ref({ area: '', zone: '', branch: '' })
const scopeQuery = computed(() => ({
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
}))

const { data: counts } = await useAsyncData(
  'finance-dashboard-counts',
  async () => ({
    records: await countOf('/api/finance/records', scopeQuery.value),
    formulas: await countOf('/api/finance/formulas', scopeQuery.value),
    returns: await countOf('/api/finance/returns', scopeQuery.value),
  }),
  { watch: [scopeQuery] },
)

// Imported treasurer history ends Nov 2026, so the current-month default read
// as zeros ("not configured"). Snap the first view to the latest month that
// actually has records; a manual pick is never overridden.
const { data: latestRecord } = await useAsyncData('finance-dashboard-latest', () =>
  api.get<PaginatedResponse>('/api/finance/records', {
    query: { page: 1, limit: 1, sort: '-month' },
  }),
)
watchEffect(() => {
  if (periodDirty.value) return
  const latest = (latestRecord.value?.data as Array<{ month?: string }> | undefined)?.[0]
    ?.month
  if (latest && latest.slice(0, 7) !== currentPeriod) {
    period.value = latest.slice(0, 7)
  }
})

const wecaItems = computed(() => {
  const get = (raw: unknown): number => {
    const n = Number(String(raw ?? 0).replace(/,/g, ''))
    return Number.isFinite(n) ? n : 0
  }
  return [
    { label: 'MF', value: get(summary.value?.mf_total), accent: 'blue' as const },
    {
      label: 'Intervention',
      value: get(summary.value?.intervention_total),
      accent: 'green' as const,
    },
    {
      label: 'Faith City',
      value: get(summary.value?.faith_city_total),
      accent: 'violet' as const,
    },
  ]
})

const summaryRange = computed(() => {
  const m = period.value
  const year = Number(m.slice(0, 4))
  const month = Number(m.slice(5, 7))
  if (granularity.value === 'quarter') {
    const firstQ = Math.floor((month - 1) / 3) * 3 + 1
    const lastQ = firstQ + 2
    return {
      from: `${year}-${String(firstQ).padStart(2, '0')}`,
      to: `${year}-${String(lastQ).padStart(2, '0')}`,
    }
  }
  if (granularity.value === 'year') {
    return { from: `${year}-01`, to: `${year}-12` }
  }
  return { from: m, to: m }
})
const periodLabel = computed(() => {
  if (granularity.value === 'month') return period.value
  const range = summaryRange.value
  if (granularity.value === 'year') return range.from.slice(0, 4)
  return `${range.from} → ${range.to}`
})
const summaryQuery = computed(() => ({
  from: summaryRange.value.from,
  to: summaryRange.value.to,
  ...scopeQuery.value,
}))

const { data: summaryData } = await useAsyncData(
  'finance-dashboard-summary',
  async () => {
    try {
      return await api.get<{ data: FinanceSummary }>('/api/finance/summary', {
        query: summaryQuery.value,
      })
    } catch {
      return null
    }
  },
  { watch: [summaryQuery] },
)
const summary = computed(() => summaryData.value?.data ?? null)

const { data: recentRecords } = await useAsyncData(
  'finance-dashboard-recent',
  async () => {
    try {
      return await api.get<PaginatedResponse>('/api/finance/records', {
        query: { page: 1, limit: 5, sort: '-created_at', ...scopeQuery.value },
      })
    } catch {
      return { data: [] as Record<string, unknown>[] }
    }
  },
  { watch: [scopeQuery] },
)

function formatWeca(value: number): string {
  return formatMoney(String(value))
}

function formatMoney(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(String(value).replace(/,/g, ''))
  if (!Number.isFinite(parsed)) return '—'
  return `₦${parsed.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
</script>

<template>
  <div>
    <PageHeader
      title="Finance dashboard"
      description="Remittance, formulas, returns and the monthly board sheet — the lists stay one tab away."
    />

    <PageFilterBar v-model:scope="pageScope" class="mb-3" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ScoreCard
        label="Financial records"
        :value="counts?.records ?? '—'"
        accent="blue"
        to="/finance/records"
      />
      <ScoreCard
        label="Formulas"
        :value="counts?.formulas ?? '—'"
        accent="green"
        to="/finance/formulas"
      />
      <ScoreCard
        label="Returns"
        :value="counts?.returns ?? '—'"
        accent="amber"
        to="/finance/returns"
      />
      <ScoreCard
        label="Due"
        :value="summary ? formatMoney(summary.remittance_total) : '—'"
        :hint="period"
        accent="rose"
        to="/finance/summary"
      />
    </div>

    <UCard class="mt-4">
      <template #header>
        <div class="flex flex-wrap items-end justify-between gap-2">
          <h2 class="text-sm font-semibold">WECA summary · {{ periodLabel }}</h2>
          <div class="flex flex-wrap items-end gap-2">
            <USelect
              v-model="granularity"
              :items="granularityOptions"
              size="xs"
              class="w-28"
              aria-label="WECA summary window"
            />
            <USelect
              v-model="selectedYear"
              :items="yearOptions"
              size="xs"
              class="w-24"
              aria-label="WECA summary year"
            />
            <UInput
              v-model="period"
              type="month"
              size="xs"
              class="w-36"
              aria-label="WECA summary anchor month"
              @update:model-value="periodDirty = true"
            />
            <UButton
              to="/finance/summary"
              size="xs"
              variant="ghost"
              label="Open summary"
            />
          </div>
        </div>
      </template>
      <BarChart :items="wecaItems" :format="formatWeca" />
    </UCard>

    <UCard class="mt-4">
      <template #header><h2 class="text-sm font-semibold">Recent records</h2></template>
      <ul
        v-if="(recentRecords?.data ?? []).length > 0"
        class="divide-y divide-gray-100 dark:divide-gray-800"
      >
        <li
          v-for="row in recentRecords?.data ?? []"
          :key="String(row.id)"
          class="flex items-center justify-between gap-2 py-2 text-sm"
        >
          <span class="font-medium">{{ String(row.month ?? row.branch ?? row.id) }}</span>
          <span class="text-xs text-gray-500"
            >{{ String(row.status ?? '') }} · {{ formatMoney(row.income) }}</span
          >
        </li>
      </ul>
      <p v-else class="py-2 text-sm text-gray-500">No financial records yet.</p>
      <UButton
        to="/finance/records"
        size="xs"
        variant="ghost"
        label="See all records"
        class="mt-2"
      />
    </UCard>
  </div>
</template>
