<script setup lang="ts">
import type { WecaFormulaRow } from '~/types/finance'

definePageMeta({ middleware: ['staff', 'finance'] })

const api = useApi()

const { data, pending, error } = await useAsyncData('weca-formulas', () =>
  api.get<{ data: WecaFormulaRow[] }>('/api/finance/formulas'),
)

/** The real finance module applies the current 2026 formula only. */
const versions = computed(() =>
  (data.value?.data ?? []).filter((row) => row.version === 'weca-2026-01'),
)

/**
 * Rates and thresholds are read from the version row, never written here.
 * Percent labels multiply the stored fraction at render time; the `100`
 * below is unit conversion, not a board rate.
 */
function percent(rate: number): string {
  return `${(rate * 100).toLocaleString('en-US', { maximumFractionDigits: 4 })}%`
}

function moneyFloor(value: number): string {
  return `₦${value.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`
}

function openFinanceTab(tab: string): void {
  if (tab === 'formulas') return
  void navigateTo({ path: '/finance', query: { tab } })
}

function rulesText(row: WecaFormulaRow): string[] {
  const rules = row.rules
  return [
    `Missionary Funds low band: ${percent(rules.mf_low_rate)} of monthly income from ${moneyFloor(rules.mf_low_min)}`,
    `Missionary Funds high band: ${percent(rules.mf_high_rate)} of monthly income from ${moneyFloor(rules.mf_high_min)}`,
    `Below ${moneyFloor(rules.mf_low_min)}: no MF line`,
    `Area projects retained: ${percent(rules.area_rate)} of income (not remitted)`,
    `Savings fund retained: ${percent(rules.savings_rate)} of income (not remitted)`,
    ...(rules.intervention_rate !== undefined
      ? [
          `Intervention fund (branches opted in, e.g. Olomowewe): ${percent(rules.intervention_rate)} of monthly Tithes & Offering`,
        ]
      : []),
    'Faith City Project is recorded as a manual input',
    'Weekly threshold basis: per month',
    'Remittance total: Missionary Funds + intervention + Faith City',
  ]
}
</script>

<template>
  <div>
    <PageHeader
      title="Current WECA formula"
      description="The current board-ratified 2026 formula used by the finance module. Formula rows arrive as reviewed migrations."
    >
      <template #actions>
        <UButton
          label="Open finance hub"
          color="neutral"
          variant="outline"
          to="/finance"
        />
      </template>
    </PageHeader>
    <FinanceHubTabs active="formulas" @select="openFinanceTab" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load formula versions"
      :description="error.message"
    />

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="mt-8 flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <EmptyState
      v-else-if="versions.length === 0"
      title="The 2026 WECA formula row is not available"
      description="The finance module requires the reviewed weca-2026-01 configuration."
    />

    <div v-else class="grid gap-4">
      <UCard v-for="row in versions" :key="row.version">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-mono font-semibold">{{ row.version }}</h2>
            <UBadge color="info" variant="subtle">
              effective {{ row.effective_from }}
            </UBadge>
          </div>
        </template>
        <ul class="grid gap-1 text-sm text-gray-600 dark:text-gray-300">
          <li v-for="line in rulesText(row)" :key="line">{{ line }}</li>
        </ul>
        <p v-if="row.notes" class="mt-3 text-xs text-gray-500">
          {{ row.notes }}
        </p>
      </UCard>
    </div>
  </div>
</template>
