<script setup lang="ts">
/**
 * Merged finance hub (board request Dec 2026): dashboard, summary, records
 * and returns on one tabbed page. Formulas stays its own page (board config,
 * rarely used) and remains linked from the tab strip. Old routes redirect in.
 */
definePageMeta({ middleware: 'staff' })

const route = useRoute()
type Tab = 'dashboard' | 'summary' | 'records' | 'returns'
const tab = ref<Tab>(
  route.query.tab === 'summary' ||
    route.query.tab === 'records' ||
    route.query.tab === 'returns'
    ? (route.query.tab as Tab)
    : 'dashboard',
)
watch(
  () => route.query.tab,
  (value: unknown) => {
    if (value === 'summary' || value === 'records' || value === 'returns') {
      tab.value = value
    }
  },
)
const tabs: Array<{ id: Tab; label: string; icon: string }> = [
  { id: 'dashboard', label: 'Dashboard', icon: 'i-lucide-layout-dashboard' },
  { id: 'summary', label: 'Summary', icon: 'i-lucide-table' },
  { id: 'records', label: 'Records', icon: 'i-lucide-file-text' },
  { id: 'returns', label: 'Returns', icon: 'i-lucide-repeat' },
]
</script>

<template>
  <div>
    <PageHeader
      title="Finance"
      description="Capture, monthly WECA summary, records and returns — one hub, board-ratified formula."
    />
    <div class="mb-3 flex flex-wrap gap-1" role="tablist" aria-label="Finance sections">
      <UButton
        v-for="t in tabs"
        :key="t.id"
        size="sm"
        :color="tab === t.id ? 'primary' : 'neutral'"
        :variant="tab === t.id ? 'solid' : 'ghost'"
        :icon="t.icon"
        :label="t.label"
        role="tab"
        :aria-selected="tab === t.id"
        @click="tab = t.id"
      />
      <UButton
        size="sm"
        color="neutral"
        variant="ghost"
        icon="i-lucide-calculator"
        label="Formulas"
        to="/finance/formulas"
      />
    </div>

    <FinanceDashboardView v-if="tab === 'dashboard'" />
    <FinanceSummaryView v-else-if="tab === 'summary'" />
    <FinanceRecordsView v-else-if="tab === 'records'" />
    <FinanceReturnsView v-else-if="tab === 'returns'" />
  </div>
</template>
