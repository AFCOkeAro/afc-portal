<script setup lang="ts">
/**
 * Grouped Finance hub navigation, mirroring the Youth hub pattern:
 * one top row of section groups and a second row of pages for the active group.
 */
import { COLLECTIONS } from '@afc/shared'

const props = defineProps<{ active: string }>()
const emit = defineEmits<{ (event: 'select', tab: string): void }>()
const permissions = usePermissions()

interface FinanceHubItem {
  key: string
  label: string
  icon: string
  visible?: boolean
}
interface FinanceHubGroup {
  key: string
  label: string
  icon: string
  items: FinanceHubItem[]
}

const groups = computed<FinanceHubGroup[]>(() => {
  const canBranchFinance = permissions.can(COLLECTIONS.branchFinancialRecords, 'read')
  const base: FinanceHubGroup[] = [
    {
      key: 'overview',
      label: 'Overview',
      icon: 'i-lucide-layout-dashboard',
      items: [
        ...(canBranchFinance
          ? [
              {
                key: 'submission',
                label: 'Submission Chart',
                icon: 'i-lucide-grid-3x3',
              },
              { key: 'dashboard', label: 'Dashboard', icon: 'i-lucide-layout-dashboard' },
            ]
          : []),
        ...(permissions.can(COLLECTIONS.eventExpenses, 'read')
          ? [{ key: 'event-finance', label: 'Event Finance', icon: 'i-lucide-receipt' }]
          : []),
      ],
    },
    {
      key: 'weekly',
      label: 'Weekly',
      icon: 'i-lucide-calendar-days',
      items: [
        {
          key: 'weekly',
          label: 'Weekly Remittances & Cash Certificate',
          icon: 'i-lucide-calendar-days',
        },
      ],
    },
    {
      key: 'expenses',
      label: 'Expenses',
      icon: 'i-lucide-receipt',
      items: [
        {
          key: 'expenses',
          label: 'Expenses & Cash Controls',
          icon: 'i-lucide-receipt',
        },
        {
          key: 'weekly-budget',
          label: 'Weekly Budget',
          icon: 'i-lucide-wallet-cards',
        },
        {
          key: 'requisitions',
          label: 'Requisitions',
          icon: 'i-lucide-clipboard-list',
        },
        ...(permissions.can(COLLECTIONS.financeAllowances, 'read')
          ? [
              {
                key: 'allowances',
                label: 'Allowances',
                icon: 'i-lucide-hand-coins',
              },
            ]
          : []),
      ],
    },
    {
      key: 'monthly',
      label: 'Monthly',
      icon: 'i-lucide-file-text',
      items: [
        {
          key: 'statements',
          label: 'Monthly Financial Summary',
          icon: 'i-lucide-file-text',
        },
      ],
    },
    {
      key: 'accounts',
      label: 'Accounts',
      icon: 'i-lucide-list-tree',
      items: [
        {
          key: 'chart',
          label: 'Chart of Accounts',
          icon: 'i-lucide-list-tree',
        },
        {
          key: 'formulas',
          label: 'Current Formula',
          icon: 'i-lucide-calculator',
        },
        {
          key: 'bank-accounts',
          label: 'Bank accounts',
          icon: 'i-lucide-landmark',
        },
        {
          key: 'bank-transfers',
          label: 'Bank withdrawals & cash lodgements',
          icon: 'i-lucide-arrow-right-left',
        },
        { key: 'budgets', label: 'Budgets', icon: 'i-lucide-target' },
        {
          key: 'bank-reconciliation',
          label: 'Bank Reconciliation',
          icon: 'i-lucide-landmark',
        },
        {
          key: 'branch-settings',
          label: 'Branch settings',
          icon: 'i-lucide-settings-2',
        },
      ],
    },
  ]
  return base
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => item.visible !== false),
    }))
    .filter(
      (group) => group.items.length > 0 && (group.key === 'overview' || canBranchFinance),
    )
})

const activeGroup = computed(() => {
  const found = groups.value.find((group: FinanceHubGroup) =>
    group.items.some((item: FinanceHubItem) => item.key === props.active),
  )
  return found?.key ?? 'overview'
})
const activeItems = computed(
  () =>
    groups.value.find((group: FinanceHubGroup) => group.key === activeGroup.value)
      ?.items ?? [],
)

function selectItem(item: FinanceHubItem): void {
  emit('select', item.key)
}
function selectGroup(group: FinanceHubGroup): void {
  const first = group.items[0]
  if (first) emit('select', first.key)
}
</script>

<template>
  <nav aria-label="Finance pages" class="mb-4 space-y-2">
    <div
      class="flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
    >
      <UButton
        v-for="(group, index) in groups"
        :key="group.key"
        size="sm"
        :variant="activeGroup === group.key ? 'soft' : 'ghost'"
        :color="activeGroup === group.key ? 'primary' : 'neutral'"
        :icon="group.icon"
        :label="`${index + 1}. ${group.label}`"
        @click="selectGroup(group)"
      />
    </div>
    <div
      v-if="activeItems.length > 1"
      class="flex flex-wrap items-center gap-1 rounded-xl border border-gray-200 bg-gray-50/70 p-1.5 dark:border-gray-800 dark:bg-gray-900/50"
      aria-label="Finance group pages"
    >
      <UButton
        v-for="item in activeItems"
        :key="item.key"
        size="xs"
        :variant="active === item.key ? 'soft' : 'ghost'"
        :color="active === item.key ? 'primary' : 'neutral'"
        :icon="item.icon"
        :label="item.label"
        @click="selectItem(item)"
      />
    </div>
  </nav>
</template>
