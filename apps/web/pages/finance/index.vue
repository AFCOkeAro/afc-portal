<script setup lang="ts">
/**
 * Finance hub (batch 80, grouped in batch 90): dashboard, weekly
 * remittances, submission chart, expenses, monthly summaries, budgets,
 * chart of accounts and allowances. Legacy redirects map to the nearest tab.
 */
import { COLLECTIONS } from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const permissions = usePermissions()

const route = useRoute()
const router = useRouter()
type Tab =
  | 'dashboard'
  | 'weekly'
  | 'submission'
  | 'expenses'
  | 'statements'
  | 'budgets'
  | 'chart'
  | 'allowances'
  | 'weekly-budget'
  | 'cash-certificates'
  | 'bank-accounts'
  | 'bank-transfers'
  | 'branch-settings'
  | 'bank-reconciliation'
  | 'requisitions'
const VALID_TABS: Tab[] = [
  'dashboard',
  'weekly',
  'submission',
  'expenses',
  'statements',
  'budgets',
  'chart',
  'allowances',
  'weekly-budget',
  'cash-certificates',
  'bank-accounts',
  'bank-transfers',
  'branch-settings',
  'bank-reconciliation',
  'requisitions',
]
const LEGACY_TABS: Record<string, Tab> = {
  records: 'statements',
  summary: 'statements',
  returns: 'weekly',
  formulas: 'dashboard',
  'cash-certificates': 'weekly',
}
function normaliseTab(raw: unknown): Tab {
  if (typeof raw !== 'string') return 'dashboard'
  if (raw === 'cash-certificates') return 'weekly'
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
const canBranchFinance = computed(() =>
  permissions.can(COLLECTIONS.branchFinancialRecords, 'read'),
)
const canEventFinance = computed(() => permissions.can(COLLECTIONS.eventExpenses, 'read'))
function selectFinanceTab(next: string): void {
  if (next === 'formulas') {
    void navigateTo('/finance/formulas')
    return
  }
  if (next === 'event-finance') {
    void navigateTo('/finance/event-finance')
    return
  }
  const normalized = normaliseTab(next)
  tab.value = normalized
  void router.replace({ query: { ...route.query, tab: normalized } })
}
</script>

<template>
  <div>
    <PageHeader
      title="Finance"
      description="Treasury workbook chart, weekly bank/cash remittances, submission chart, expenses and cash/bank controls, automatic monthly financial summaries, budgets and allowances — current WECA 2026 formula."
    />
    <FinanceHubTabs :active="tab" @select="selectFinanceTab" />

    <template v-if="canBranchFinance">
      <FinanceRealDashboard v-if="tab === 'dashboard'" />
      <FinanceRealWeeklySection v-else-if="tab === 'weekly'" />
      <FinanceRealSubmissionChart v-else-if="tab === 'submission'" />
      <FinanceRealExpenses v-else-if="tab === 'expenses'" />
      <FinanceRealStatements v-else-if="tab === 'statements'" />
      <FinanceRealBudgets v-else-if="tab === 'budgets'" />
      <FinanceRealAllowances v-else-if="tab === 'allowances' && canReadAllowances" />
      <FinanceRealChart v-else-if="tab === 'chart'" />
      <FinanceRealWeeklyBudget v-else-if="tab === 'weekly-budget'" />
      <FinanceRealBankAccounts v-else-if="tab === 'bank-accounts'" />
      <FinanceRealBankTransfers v-else-if="tab === 'bank-transfers'" />
      <FinanceRealBranchSettings v-else-if="tab === 'branch-settings'" />
      <FinanceRealBankReconciliation v-else-if="tab === 'bank-reconciliation'" />
      <FinanceRealRequisitions v-else-if="tab === 'requisitions'" />
      <UAlert
        v-else-if="tab === 'allowances'"
        color="error"
        variant="subtle"
        title="Allowances are restricted"
        description="Only area and super administrators can view the staff allowance schedule."
      />
      <FinanceRealDashboard v-else />
    </template>
    <template v-else>
      <UAlert
        color="warning"
        variant="subtle"
        title="Finance dashboard is restricted"
        description="Your role does not include branch finance access."
      />
      <UButton
        v-if="canEventFinance"
        class="mt-3"
        to="/finance/event-finance"
        label="Open Event Finance"
        icon="i-lucide-receipt"
      />
    </template>
  </div>
</template>
