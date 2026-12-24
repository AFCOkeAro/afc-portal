<script setup lang="ts">
import type { WecaFormulaRow } from '~/types/finance'
import { FINANCE_QUARTERS, financeQuarterLabel, type FinanceQuarter } from '@afc/shared'
import { formatNaira } from '~/utils/finance-real'

/**
 * Real finance dashboard (batch 80): live counts across the workbook-derived
 * chart, weekly remittances, monthly statements and budgets. The active
 * WECA formula rules are read from the versioned row, never repeated in code.
 */
const api = useApi()

interface PaginatedLike {
  data: unknown[]
  meta?: { total?: number }
}

async function countOf(url: string): Promise<number | null> {
  try {
    const res = await api.get<PaginatedLike>(url, { query: { limit: 1 } })
    return typeof res.meta?.total === 'number'
      ? res.meta.total
      : (res.data?.length ?? null)
  } catch {
    return null
  }
}

const { data } = await useAsyncData('finance-real-dashboard', async () => {
  const [chart, weekly, statements, budgets, formulas] = await Promise.all([
    countOf('/api/finance/chart'),
    countOf('/api/finance/weekly-remittances'),
    countOf('/api/finance/statements'),
    countOf('/api/finance/budgets'),
    api
      .get<{ data: WecaFormulaRow[] }>('/api/finance/formulas')
      .then((res) => res.data ?? [])
      .catch(() => []),
  ])
  return { chart, weekly, statements, budgets, formulas }
})

const currentFormula = computed(() => {
  const rows = data.value?.formulas ?? []
  return rows.find((row) => row.version === 'weca-2026-01') ?? null
})

function rateLabel(rate: number): string {
  return `${(rate * 100).toLocaleString('en-US', { maximumFractionDigits: 2 })}%`
}

const quarterLabels = FINANCE_QUARTERS.map((quarter: FinanceQuarter) =>
  financeQuarterLabel(quarter),
)
const years = computed(() => {
  const now = new Date().getFullYear()
  return [0, 1, 2, 3].map((offset) => now - offset)
})
</script>

<template>
  <div class="grid gap-4">
    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ScoreCard
        label="Chart accounts"
        :value="data?.chart ?? '—'"
        accent="blue"
        hint="Workbook line items"
        to="/finance?tab=chart"
      />
      <ScoreCard
        label="Weekly weeks captured"
        :value="data?.weekly ?? '—'"
        accent="green"
        hint="Branch remittance schedule"
        to="/finance?tab=weekly"
      />
      <ScoreCard
        label="Monthly statements"
        :value="data?.statements ?? '—'"
        accent="amber"
        hint="Automatic branch + area summaries"
        to="/finance?tab=statements"
      />
      <ScoreCard
        label="Budgets"
        :value="data?.budgets ?? '—'"
        accent="rose"
        hint="Branch/area budgets + forecast"
        to="/finance?tab=budgets"
      />
    </div>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold">Current WECA formula</h2>
            <p class="text-xs text-gray-500">
              The new finance module applies this version only; thresholds are evaluated
              per month.
            </p>
          </div>
          <UBadge v-if="currentFormula" color="success" variant="subtle">
            {{ currentFormula.version }}
          </UBadge>
        </div>
      </template>
      <div v-if="currentFormula" class="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-3">
        <div>
          <p class="text-xs uppercase tracking-wide text-gray-500">
            Missionary Funds low band
          </p>
          <p class="font-medium">
            {{ rateLabel(currentFormula.rules.mf_low_rate) }} from
            {{ formatNaira(currentFormula.rules.mf_low_min) }}
          </p>
        </div>
        <div>
          <p class="text-xs uppercase tracking-wide text-gray-500">
            Missionary Funds high band
          </p>
          <p class="font-medium">
            {{ rateLabel(currentFormula.rules.mf_high_rate) }} from
            {{ formatNaira(currentFormula.rules.mf_high_min) }}
          </p>
        </div>
        <div>
          <p class="text-xs uppercase tracking-wide text-gray-500">
            Area projects retained
          </p>
          <p class="font-medium">{{ rateLabel(currentFormula.rules.area_rate) }}</p>
        </div>
        <div>
          <p class="text-xs uppercase tracking-wide text-gray-500">
            Savings fund retained
          </p>
          <p class="font-medium">{{ rateLabel(currentFormula.rules.savings_rate) }}</p>
        </div>
        <div>
          <p class="text-xs uppercase tracking-wide text-gray-500">Effective from</p>
          <p class="font-medium">{{ currentFormula.effective_from }}</p>
        </div>
        <div>
          <p class="text-xs uppercase tracking-wide text-gray-500">Remittance total</p>
          <p class="font-medium">Missionary Funds + Intervention + Faith City</p>
        </div>
      </div>
      <p v-else class="text-sm text-gray-500">
        The 2026 formula row is not available for this account.
      </p>
    </UCard>

    <UCard>
      <template #header>
        <h2 class="font-semibold">Review quarters</h2>
      </template>
      <p class="text-sm text-gray-600 dark:text-gray-300">
        Budgets and statements can include any combination of
        {{ quarterLabels.join(', ') }}
        for the selected year. Month ranges are derived from the selected quarters, not
        fixed to one term.
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <UButton
          v-for="year in years"
          :key="year"
          size="sm"
          color="neutral"
          variant="outline"
          :to="{ path: '/finance', query: { tab: 'budgets', year: String(year) } }"
          :label="String(year)"
        />
      </div>
    </UCard>
  </div>
</template>
