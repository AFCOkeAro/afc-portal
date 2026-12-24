<script setup lang="ts">
/**
 * Finance hub (batch 80 — real workbook model): dashboard, weekly
 * remittances, monthly statements, quarter budgets and chart of accounts.
 * Legacy redirects map to the nearest new tab.
 */
import { COLLECTIONS } from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const permissions = usePermissions()

const route = useRoute()
type Tab =
  | 'dashboard'
  | 'weekly'
  | 'submission'
  | 'expenses'
  | 'statements'
  | 'budgets'
  | 'chart'
  | 'allowances'
const VALID_TABS: Tab[] = [
  'dashboard',
  'weekly',
  'submission',
  'expenses',
  'statements',
  'budgets',
  'chart',
  'allowances',
]
const LEGACY_TABS: Record<string, Tab> = {
  records: 'statements',
  summary: 'statements',
  returns: 'weekly',
}
function normaliseTab(raw: unknown): Tab {
  if (typeof raw !== 'string') return 'dashboard'
  if (VALID_TABS.includes(raw as Tab)) return raw as Tab
  return LEGACY_TABS[raw] ?? 'dashboard'
}

const tab = ref<Tab>(normaliseTab(route.query.tab))
watch(
  () => route.query.tab,
  (value: unknown) => {
    tab.value = normaliseTab(value)
  },
)

const canReadAllowances = computed(() =>
  permissions.can(COLLECTIONS.financeAllowances, 'read'),
)
const tabs = computed<Array<{ id: Tab; label: string; icon: string }>>(() => [
  { id: 'dashboard', label: 'Dashboard', icon: 'i-lucide-layout-dashboard' },
  { id: 'weekly', label: 'Weekly remittances', icon: 'i-lucide-calendar-days' },
  { id: 'submission', label: 'Submission chart', icon: 'i-lucide-grid-3x3' },
  { id: 'expenses', label: 'Expenses & cash controls', icon: 'i-lucide-receipt' },
  { id: 'statements', label: 'Monthly financial summary', icon: 'i-lucide-file-text' },
  { id: 'budgets', label: 'Budgets', icon: 'i-lucide-target' },
  { id: 'chart', label: 'Chart of accounts', icon: 'i-lucide-list-tree' },
  ...(canReadAllowances.value
    ? [{ id: 'allowances' as const, label: 'Allowances', icon: 'i-lucide-hand-coins' }]
    : []),
])
</script>

<template>
  <div>
    <PageHeader
      title="Finance"
      description="Treasury workbook chart, weekly bank/cash remittances, expenses and cash/bank controls, automatic monthly financial summaries, budgets and allowances — current WECA 2026 formula."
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
        label="Current formula"
        to="/finance/formulas"
      />
    </div>

    <FinanceRealDashboard v-if="tab === 'dashboard'" />
    <FinanceRealWeekly v-else-if="tab === 'weekly'" />
    <FinanceRealSubmissionChart v-else-if="tab === 'submission'" />
    <FinanceRealExpenses v-else-if="tab === 'expenses'" />
    <FinanceRealStatements v-else-if="tab === 'statements'" />
    <FinanceRealBudgets v-else-if="tab === 'budgets'" />
    <FinanceRealAllowances v-else-if="tab === 'allowances' && canReadAllowances" />
    <FinanceRealChart v-else-if="tab === 'chart'" />
    <UAlert
      v-else
      color="error"
      variant="subtle"
      title="Allowances are restricted"
      description="Only area and super administrators can view the staff allowance schedule."
    />
  </div>
</template>
