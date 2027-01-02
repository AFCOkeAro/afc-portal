<script setup lang="ts">
import type { FinanceSummary } from '~/types/finance'

/* Embedded view — chrome is owned by /finance. */

const api = useApi()
const route = useRoute()

function defaultPeriod(): string {
  const now = new Date()
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  return first.toISOString().slice(0, 7)
}

function queryParam(): string {
  const value = route.query.period
  return typeof value === 'string' && value.length > 0 ? value : defaultPeriod()
}

const period = ref(queryParam())
const selectedYear = computed({
  get: () => period.value.slice(0, 4),
  set: (value: string) => {
    const month = period.value.slice(5, 7) || '01'
    period.value = `${value}-${month}`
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

/**
 * Window granularity (board request Dec 2026): month / quarter / year /
 * custom range. Every window is sent to the API as an inclusive from/to
 * month range; `period` stays the anchor for the picker labels.
 */
const granularity = ref<'month' | 'quarter' | 'year' | 'custom'>('month')
const range = computed((): { from: string; to: string } => {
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
  if (granularity.value === 'custom') {
    return {
      from: customFrom.value || m,
      to: customTo.value || m,
    }
  }
  return { from: m, to: m }
})
const customFrom = ref('')
const customTo = ref('')
const granularityOptions = [
  { label: 'Month', value: 'month' },
  { label: 'Quarter', value: 'quarter' },
  { label: 'Year', value: 'year' },
  { label: 'Custom range', value: 'custom' },
]
const periodFromUrl =
  typeof route.query.period === 'string' && route.query.period.length > 0

interface LatestRecordResponse {
  data: Array<{ month?: string }>
}

// Imported treasurer history ends Nov 2026; a current-month default reads as
// zeros. Snap the first view to the latest month that has records unless the
// URL names a period explicitly.
const { data: latestRecord } = await useAsyncData('finance-summary-latest', () =>
  api.get<LatestRecordResponse>('/api/finance/records', {
    query: { page: 1, limit: 1, sort: '-month' },
  }),
)
watchEffect(() => {
  if (periodFromUrl) return
  const latest = latestRecord.value?.data?.[0]?.month
  if (latest && latest.slice(0, 7) !== period.value) {
    period.value = latest.slice(0, 7)
  }
})

const compare = ref(route.query.compare_prior_year === 'true')

interface FinanceCompare {
  period: string
  remittance_total: string | null
  pending: number
  branches: number
  delta_remittance: string | null
  has_data: boolean
}

type FinanceSummaryWithCompare = FinanceSummary & { compare: FinanceCompare | null }

const query = computed(() => ({
  from: range.value.from,
  to: range.value.to,
  ...(compare.value ? { compare_prior_year: 'true' } : {}),
}))

const exportHref = computed(() => {
  const params = new URLSearchParams({ from: range.value.from, to: range.value.to })
  if (compare.value) params.set('compare_prior_year', 'true')
  return `/api/finance/returns/export.csv?${params.toString()}`
})

const { data, pending, error } = await useAsyncData(
  'finance-summary',
  () =>
    api.get<{ data: FinanceSummaryWithCompare }>('/api/finance/summary', {
      query: query.value,
    }),
  { watch: [query] },
)

const summary = computed(() => data.value?.data ?? null)
const compareSide = computed(() => data.value?.data.compare ?? null)

function formatMoney(value: string | null, isPending: boolean): string {
  if (value === null || value === undefined || value === '') {
    return isPending ? '—' : 'Restricted'
  }
  // API money strings carry thousands separators (board convention).
  const parsed = Number(String(value).replace(/,/g, ''))
  if (!Number.isFinite(parsed)) return '—'
  return `₦${parsed.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function formatDelta(value: string | null): string {
  if (value === null || value === undefined || value === '') return '—'
  const negative = value.startsWith('-') || value.startsWith('−')
  const parsed = Number(value.replace(/[^0-9.]/g, ''))
  if (!Number.isFinite(parsed)) return value
  return `${negative ? '−' : '+'}${formatMoney(String(parsed), false)}`
}

const statusColor: Record<string, 'success' | 'warning' | 'neutral' | 'info'> = {
  formula_pending: 'warning',
  calculated: 'info',
  submitted: 'warning',
  confirmed: 'success',
}
</script>

<template>
  <div>
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the summary"
      :description="error.message"
    />

    <UCard class="mb-4">
      <div class="flex flex-wrap items-end gap-3">
        <UFormField label="Window">
          <USelect
            v-model="granularity"
            :items="granularityOptions"
            value-key="value"
            label-key="label"
            aria-label="Summary window"
            class="w-40"
          />
        </UFormField>
        <UFormField label="Year">
          <USelect
            v-model="selectedYear"
            :items="yearOptions"
            class="w-28"
            aria-label="Summary year"
          />
        </UFormField>
        <UFormField label="Anchor month">
          <UInput v-model="period" type="month" aria-label="Summary period" />
        </UFormField>
        <template v-if="granularity === 'custom'">
          <UFormField label="From">
            <UInput v-model="customFrom" type="month" aria-label="Range from" />
          </UFormField>
          <UFormField label="To">
            <UInput v-model="customTo" type="month" aria-label="Range to" />
          </UFormField>
        </template>
        <UFormField label="Compare with prior year">
          <USwitch v-model="compare" />
        </UFormField>
        <UButton
          label="Export CSV"
          icon="i-lucide-download"
          color="neutral"
          variant="outline"
          :to="exportHref"
          target="_blank"
          rel="noopener"
        />
      </div>
    </UCard>

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="mt-8 flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <div v-else-if="summary" class="grid gap-4">
      <UAlert
        v-if="!summary.amounts_visible"
        color="warning"
        variant="subtle"
        icon="i-lucide-shield-alert"
        title="Amounts hidden on this account"
        description="Computed amounts are limited to area administrators and above (data-model §11.1). Counts and pending flags are shown."
      />

      <div class="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-3">
        <StatCard
          label="Vs prior year"
          :value="formatDelta(summary.compare?.delta_remittance ?? null)"
          :hint="
            summary.compare?.has_data
              ? `${summary.compare.delta_pct ?? ''} · prior ${formatMoney(summary.compare.remittance_total, false)}`
              : 'No prior-year data'
          "
        />
        <StatCard label="Branches in period" :value="String(summary.branches)" />
        <StatCard label="Pending board formula" :value="String(summary.pending)" />
        <StatCard
          label="Total remittance due"
          :value="formatMoney(summary.remittance_total, summary.pending > 0)"
          :hint="
            compareSide?.has_data
              ? `Prior year (${compareSide.period}): ${formatMoney(compareSide.remittance_total, false)}${compareSide.delta_remittance !== null ? ` · Δ ₦${Number(compareSide.delta_remittance).toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : ''}`
              : undefined
          "
        />
        <StatCard
          label="Tithes & offering + intervention + Faith City + savings + area project"
          :value="formatMoney(summary.combined_total ?? null, summary.pending > 0)"
          :hint="`Tithes & offering ${formatMoney(summary.income_total ?? null, summary.pending > 0)} · savings ${formatMoney(summary.savings_retained_total, summary.pending > 0)} · area project ${formatMoney(summary.area_retained_total, summary.pending > 0)}`"
        />
        <StatCard
          label="Formula versions"
          :value="summary.versions.length > 0 ? summary.versions.join(', ') : 'none yet'"
        />
      </div>

      <UCard>
        <template #header>
          <h2 class="font-semibold">Remittance breakdown · {{ summary.period }}</h2>
        </template>
        <dl class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">
              Missionary Funds
            </dt>
            <dd class="text-lg font-semibold">
              {{ formatMoney(summary.mf_total, false) }}
            </dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Intervention</dt>
            <dd class="text-lg font-semibold">
              {{ formatMoney(summary.intervention_total, false) }}
            </dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Faith City</dt>
            <dd class="text-lg font-semibold">
              {{ formatMoney(summary.faith_city_total, false) }}
            </dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">
              Area 5% retained
            </dt>
            <dd class="text-lg font-semibold">
              {{ formatMoney(summary.area_retained_total, false) }}
            </dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">
              Savings 5% retained
            </dt>
            <dd class="text-lg font-semibold">
              {{ formatMoney(summary.savings_retained_total, false) }}
            </dd>
          </div>
        </dl>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="font-semibold">Branch lines</h2>
        </template>
        <EmptyState
          v-if="summary.lines.length === 0"
          title="No return lines for this period"
          description="Open returns from captured records to fill the sheet."
        />
        <div v-else class="overflow-x-auto">
          <table
            v-table-standard
            class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
          >
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th class="px-3 py-2 font-medium">Branch</th>
                <th class="px-3 py-2 font-medium">State</th>
                <th class="px-3 py-2 font-medium">MF</th>
                <th class="px-3 py-2 font-medium">Intervention</th>
                <th class="px-3 py-2 font-medium">Faith City</th>
                <th class="px-3 py-2 font-medium">Total</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="line in summary.lines"
                :key="line.branch"
                class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
              >
                <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                  {{ line.branch_name || line.branch }}
                </td>
                <td class="px-3 py-3">
                  <UBadge
                    :color="statusColor[line.computation_status] ?? 'neutral'"
                    variant="subtle"
                  >
                    {{
                      line.computation_status === 'formula_pending'
                        ? 'Pending board formula'
                        : line.computation_status
                    }}
                  </UBadge>
                </td>
                <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                  {{
                    formatMoney(line.mf, line.computation_status === 'formula_pending')
                  }}
                </td>
                <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                  {{
                    formatMoney(
                      line.intervention,
                      line.computation_status === 'formula_pending',
                    )
                  }}
                </td>
                <td class="px-3 py-3 text-gray-600 dark:text-gray-300">
                  {{
                    formatMoney(
                      line.faith_city,
                      line.computation_status === 'formula_pending',
                    )
                  }}
                </td>
                <td class="px-3 py-3 font-semibold text-gray-900 dark:text-white">
                  {{
                    formatMoney(line.total, line.computation_status === 'formula_pending')
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </div>
  </div>
</template>
