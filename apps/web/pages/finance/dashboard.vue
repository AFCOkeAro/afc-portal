<script setup lang="ts">
/**
 * Finance dashboard (hub tab 1): records, formulas, returns + monthly summary.
 * The monthly WECA summary is the same collector the returns CSV exports.
 */
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import type { FinanceSummary } from '~/types/finance'

definePageMeta({ middleware: 'staff' })

const api = useApi()

function defaultPeriod(): string {
  const now = new Date()
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  return first.toISOString().slice(0, 7)
}
const period = ref(defaultPeriod())

interface PaginatedResponse {
  data: Record<string, unknown>[]
  meta?: { total?: number }
}
async function countOf(url: string): Promise<number | null> {
  try {
    const res = await api.get<PaginatedResponse>(url, { query: { page: 1, limit: 1 } })
    return typeof res.meta?.total === 'number' ? res.meta.total : null
  } catch {
    return null
  }
}

const { data: counts } = await useAsyncData('finance-dashboard-counts', async () => ({
  records: await countOf('/api/finance/records'),
  formulas: await countOf('/api/finance/formulas'),
  returns: await countOf('/api/finance/returns'),
}))

const { data: summaryData } = await useAsyncData(
  'finance-dashboard-summary',
  async () => {
    try {
      return await api.get<{ data: FinanceSummary }>('/api/finance/summary', {
        query: { period: period.value },
      })
    } catch {
      return null
    }
  },
)
const summary = computed(() => summaryData.value?.data ?? null)

const { data: recentRecords } = await useAsyncData(
  'finance-dashboard-recent',
  async () => {
    try {
      return await api.get<PaginatedResponse>('/api/finance/records', {
        query: { page: 1, limit: 5, sort: '-created_at' },
      })
    } catch {
      return { data: [] as Record<string, unknown>[] }
    }
  },
)

function formatMoney(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  const parsed = Number(value)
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
    <SectionHubTabs group="finance" active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.records ?? '—' }}</p>
        <p class="text-xs text-gray-500">Financial records</p>
        <UButton
          to="/finance/records"
          size="xs"
          variant="ghost"
          label="Open records"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.formulas ?? '—' }}</p>
        <p class="text-xs text-gray-500">Formulas</p>
        <UButton
          to="/finance/formulas"
          size="xs"
          variant="ghost"
          label="Open formulas"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.returns ?? '—' }}</p>
        <p class="text-xs text-gray-500">Returns</p>
        <UButton
          to="/finance/returns"
          size="xs"
          variant="ghost"
          label="Open returns"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">
          {{ summary ? formatMoney(summary.remittance_total) : '—' }}
        </p>
        <p class="text-xs text-gray-500">Due · {{ period }}</p>
        <UButton
          to="/finance/summary"
          size="xs"
          variant="ghost"
          label="Open summary"
          class="mt-2"
        />
      </UCard>
    </div>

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
