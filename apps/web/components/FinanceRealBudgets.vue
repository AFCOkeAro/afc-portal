<script setup lang="ts">
import {
  FINANCE_SECTIONS,
  FINANCE_SECTION_LABELS,
  FINANCE_QUARTERS,
  financeQuarterLabel,
  type FinanceQuarter,
} from '@afc/shared'
import { formatNaira, formatPercent, formatSignedNaira } from '~/utils/finance-real'

interface AccountRow {
  id: string
  sage_code: string | null
  qb_code: string | null
  name: string
  section: string
  scope_level: string
}

interface ComparisonRow {
  account: string
  sage_code: string | null
  qb_code: string | null
  name: string
  section: string
  budget: number
  actual: number
  annualized: number
  variance: number
  variance_pct: number | null
  interpretation: string
}

interface BudgetRow {
  id: string
  aggregate?: boolean
  branch_budgets?: number
  scope_type: 'branch' | 'zone' | 'area'
  scope_id: string
  scope_name: string | null
  fiscal_year: number
  status: 'draft' | 'submitted' | 'approved' | 'locked' | 'aggregated'
  notes: string | null
  lines: Array<{ account: string; amount: number }>
  comparison: {
    quarters: FinanceQuarter[]
    months_selected: number[]
    rows: ComparisonRow[]
    totals: { budget: number; actual: number; annualized: number } | null
  }
}

const api = useApi()
const route = useRoute()
const now = new Date()
const { branchOptions, zoneOptions, areaOptions } = useBranchOptions({
  finance: true,
})

const year = ref(Number(route.query.year) || now.getFullYear())
const scopeType = ref<'branch' | 'zone' | 'area'>(
  route.query.scope_type === 'zone' || route.query.scope_type === 'area'
    ? (route.query.scope_type as 'zone' | 'area')
    : 'branch',
)
const scopeId = ref(
  typeof route.query.scope_id === 'string' && route.query.scope_id !== ''
    ? route.query.scope_id
    : 'all',
)
const quarters = ref<FinanceQuarter[]>([...FINANCE_QUARTERS])
const showAll = ref(false)

const scopeOptions = computed(() =>
  scopeType.value === 'branch'
    ? [{ label: 'All branches', value: 'all' }, ...branchOptions.value]
    : scopeType.value === 'zone'
      ? zoneOptions.value
      : [{ label: 'All areas', value: 'all' }, ...areaOptions.value],
)
watch(
  scopeOptions,
  (options: Array<{ label: string; value: string }>) => {
    if (
      options.length > 0 &&
      !options.some(
        (option: { label: string; value: string }) => option.value === scopeId.value,
      )
    ) {
      scopeId.value = scopeType.value === 'branch' ? 'all' : (options[0]?.value ?? '')
    }
  },
  { immediate: true },
)
watch(scopeType, () => {
  scopeId.value =
    scopeType.value === 'branch'
      ? 'all'
      : scopeType.value === 'area'
        ? 'all'
        : (scopeOptions.value[0]?.value ?? '')
})

const quarterOptions = FINANCE_QUARTERS.map((quarter) => ({
  value: quarter,
  label: financeQuarterLabel(quarter),
}))
function toggleQuarter(quarter: FinanceQuarter): void {
  const current = new Set<number>((quarters.value as number[]).map(Number))
  if (current.has(quarter)) {
    if (current.size > 1) current.delete(quarter)
  } else {
    current.add(quarter)
  }
  quarters.value = [...current].sort((a: number, b: number) => a - b) as FinanceQuarter[]
}
function quarterSelected(quarter: FinanceQuarter): boolean {
  return quarters.value.includes(quarter)
}

function formatQuarterList(values: readonly FinanceQuarter[]): string {
  return values.map((value) => financeQuarterLabel(value)).join(', ')
}

const query = computed(() => ({
  year: String(year.value),
  quarters: quarters.value.map((q: FinanceQuarter) => financeQuarterLabel(q)).join(','),
  ...(scopeId.value && scopeId.value !== 'all'
    ? { scope_type: scopeType.value, scope_id: scopeId.value }
    : { scope_type: scopeType.value }),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'finance-real-budgets',
  () =>
    api.get<{
      data: BudgetRow[]
      meta: { amounts_visible: boolean }
    }>('/api/finance/budgets', { query: query.value }),
  { watch: [query] },
)

const allBudgets = computed<BudgetRow[]>(() => data.value?.data ?? [])
const selectedBudgetId = ref('')
watch(
  allBudgets,
  (list: BudgetRow[]) => {
    if (!list.some((row: BudgetRow) => row.id === selectedBudgetId.value)) {
      selectedBudgetId.value = list[0]?.id ?? ''
    }
  },
  { immediate: true },
)
const budget = computed<BudgetRow | null>(
  () =>
    allBudgets.value.find((row: BudgetRow) => row.id === selectedBudgetId.value) ??
    allBudgets.value[0] ??
    null,
)
const amountsVisible = computed(() => data.value?.meta?.amounts_visible !== false)
const forecastSummary = computed(() => {
  const totals = budget.value?.comparison?.totals
  if (!totals) return null
  const projected = totals.annualized
  const variance = projected - totals.budget
  const pct = totals.budget > 0 ? variance / totals.budget : null
  return {
    budget: totals.budget,
    actual: totals.actual,
    projected,
    variance,
    pct,
  }
})
const yearOptions = computed(() => {
  const current = new Date().getFullYear()
  return [current, current - 1, current - 2, current - 3, current - 4]
})
const isZoneScope = computed(() => scopeType.value === 'zone')
const canEditBudget = computed(
  () =>
    amountsVisible.value &&
    !isZoneScope.value &&
    !budget.value?.aggregate &&
    budget.value?.status !== 'locked',
)
const comparisonRows = computed<ComparisonRow[]>(() => {
  const rows: ComparisonRow[] = budget.value?.comparison?.rows ?? []
  if (showAll.value) return rows
  return rows.filter((row: ComparisonRow) => row.budget !== 0 || row.actual !== 0)
})

const { data: chartData } = await useAsyncData('finance-real-budget-accounts', () =>
  api.get<{ data: AccountRow[] }>('/api/finance/chart', {
    query: { active: 'active' },
  }),
)
const chartAccounts = computed<AccountRow[]>(() => chartData.value?.data ?? [])

function downloadBudgetWorkbook(): void {
  if (!budget.value) return
  const params = new URLSearchParams()
  params.set('year', String(year.value))
  params.set(
    'quarters',
    quarters.value
      .map((quarter: FinanceQuarter) => financeQuarterLabel(quarter))
      .join(','),
  )
  params.set('scope_type', scopeType.value)
  if (scopeId.value && scopeId.value !== 'all') {
    params.set('scope_id', scopeId.value)
  }
  params.set('budget_id', budget.value.id)
  if (typeof window !== 'undefined') {
    window.location.href = `/api/finance/budgets/export.xlsx?${params.toString()}`
  }
}

const showForm = ref(false)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  scope_type: 'branch' as 'branch' | 'area',
  scope_id: '',
  fiscal_year: now.getFullYear(),
  notes: '',
  amounts: {} as Record<string, string>,
})

const formAccounts = computed<AccountRow[]>(() => {
  const level = form.scope_type === 'branch' ? 'branch' : 'area'
  return chartAccounts.value.filter(
    (account: AccountRow) =>
      account.scope_level === level || account.scope_level === 'both',
  )
})
const groupedAccounts = computed(() =>
  FINANCE_SECTIONS.map((section) => ({
    section,
    label: FINANCE_SECTION_LABELS[section],
    accounts: formAccounts.value.filter(
      (account: AccountRow) => account.section === section,
    ),
  })).filter(
    (group: { section: string; label: string; accounts: AccountRow[] }) =>
      group.accounts.length > 0,
  ),
)

function openForm(): void {
  formError.value = ''
  if (isZoneScope.value || budget.value?.aggregate) return
  form.scope_type =
    budget.value?.scope_type === 'area' || scopeType.value === 'area' ? 'area' : 'branch'
  form.scope_id =
    budget.value?.scope_id ??
    (form.scope_type === scopeType.value && scopeId.value !== 'all'
      ? scopeId.value
      : form.scope_type === 'branch'
        ? (branchOptions.value[0]?.value ?? '')
        : (areaOptions.value[0]?.value ?? ''))
  form.fiscal_year = budget.value?.fiscal_year ?? year.value
  form.notes = budget.value?.notes ?? ''
  const amounts: Record<string, string> = {}
  const existing = new Map<string, string>()
  for (const line of (budget.value?.lines ?? []) as Array<{
    account: string
    amount: number
  }>) {
    existing.set(String(line.account), String(line.amount))
  }
  for (const account of chartAccounts.value as AccountRow[]) {
    amounts[account.id] = existing.get(account.id) ?? ''
  }
  form.amounts = amounts
  showForm.value = true
}

async function save(): Promise<void> {
  formError.value = ''
  if (!form.scope_id) {
    formError.value = 'Choose the budget scope.'
    return
  }
  const level = form.scope_type === 'branch' ? 'branch' : 'area'
  const lines = Object.entries(form.amounts)
    .filter(([accountId, amount]) => {
      const account = chartAccounts.value.find((row: AccountRow) => row.id === accountId)
      if (!account) return false
      if (account.scope_level !== level && account.scope_level !== 'both') return false
      return Number(amount || 0) !== 0
    })
    .map(([account, amount]) => ({ account, amount: String(amount) }))
  const payload = {
    scope_type: form.scope_type,
    scope_id: form.scope_id,
    fiscal_year: Number(form.fiscal_year),
    lines,
    ...(form.notes ? { notes: form.notes } : {}),
  }
  saving.value = true
  try {
    if (budget.value) {
      await api.patch(`/api/finance/budgets/${budget.value.id}`, payload)
    } else {
      await api.post('/api/finance/budgets', payload)
    }
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not save the budget.'
  } finally {
    saving.value = false
  }
}

const nextStatus: Record<
  string,
  { next: 'submitted' | 'approved' | 'locked'; label: string } | null
> = {
  draft: { next: 'submitted', label: 'Submit budget' },
  submitted: { next: 'approved', label: 'Approve budget' },
  approved: { next: 'locked', label: 'Lock budget' },
  locked: null,
  aggregated: null,
}
const advance = computed(() =>
  budget.value && !isZoneScope.value && !budget.value.aggregate
    ? nextStatus[budget.value.status]
    : null,
)

async function advanceStatus(): Promise<void> {
  if (!budget.value || !advance.value) return
  formError.value = ''
  try {
    await api.patch(`/api/finance/budgets/${budget.value.id}`, {
      status: advance.value.next,
    })
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not update the budget status.'
  }
}
</script>

<template>
  <div class="grid gap-4">
    <UAlert
      v-if="!amountsVisible"
      color="warning"
      variant="subtle"
      icon="i-lucide-shield-alert"
      title="Amounts hidden on this account"
      description="Budget figures and variance review are shown only to finance roles."
    />
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load budgets"
      :description="error.message"
    />
    <UAlert
      v-if="isZoneScope"
      color="info"
      variant="subtle"
      title="Zone budget is the sum of branch budgets"
      :description="`Showing the consolidated branch budget under this zone${budget?.branch_budgets ? ` (${budget.branch_budgets} branch budget(s))` : ' — no branch budgets captured yet'}. Branch budgets are edited at branch scope.`"
    />
    <UAlert
      v-else-if="scopeType === 'area'"
      color="info"
      variant="subtle"
      title="Area budget uses area accounts"
      description="Area budgets are captured on the area chart of accounts and compare against automatic area monthly summaries; zone budgets remain the sum of branch budgets."
    />

    <UCard>
      <div class="flex flex-wrap items-end gap-2">
        <UFormField label="Scope">
          <USelect
            v-model="scopeType"
            :items="[
              { label: 'Branch', value: 'branch' },
              { label: 'Zone', value: 'zone' },
              { label: 'Area', value: 'area' },
            ]"
            class="w-28"
          />
        </UFormField>
        <UFormField label="Branch / Zone / Area">
          <USelect
            v-model="scopeId"
            :items="scopeOptions"
            class="w-56"
            placeholder="Choose scope"
          />
        </UFormField>
        <UFormField label="Fiscal year">
          <UInput
            v-model.number="year"
            type="number"
            min="2000"
            max="2100"
            class="w-28"
          />
        </UFormField>
        <UFormField v-if="allBudgets.length > 1" label="Budget row">
          <USelect
            v-model="selectedBudgetId"
            :items="
              allBudgets.map((row: BudgetRow) => ({
                label: `${row.scope_name || row.scope_id} · ${row.fiscal_year}`,
                value: row.id,
              }))
            "
            class="w-64"
          />
        </UFormField>
        <UFormField label="Review quarters">
          <div class="flex gap-1">
            <UButton
              v-for="option in quarterOptions"
              :key="option.value"
              size="sm"
              :color="quarterSelected(option.value) ? 'primary' : 'neutral'"
              :variant="quarterSelected(option.value) ? 'solid' : 'outline'"
              :label="option.label"
              @click="toggleQuarter(option.value)"
            />
          </div>
        </UFormField>
        <UButton
          label="Refresh"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          @click="refresh()"
        />
        <UButton
          label="Download budget variance XLSX"
          icon="i-lucide-download"
          color="neutral"
          variant="outline"
          :disabled="!budget || !amountsVisible"
          @click="downloadBudgetWorkbook"
        />
        <UButton
          v-if="!isZoneScope"
          :label="budget && !budget.aggregate ? 'Edit budget' : 'New budget'"
          icon="i-lucide-plus"
          :disabled="!canEditBudget"
          @click="openForm"
        />
      </div>
      <div class="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-500">
        <span>Past years:</span>
        <UButton
          v-for="optionYear in yearOptions"
          :key="optionYear"
          size="xs"
          :color="year === optionYear ? 'primary' : 'neutral'"
          :variant="year === optionYear ? 'solid' : 'outline'"
          :label="String(optionYear)"
          @click="year = optionYear"
        />
        <span
          >Zone budgets auto-sum from branch budgets; branch/area budgets support forecast
          and variance review.</span
        >
      </div>
    </UCard>

    <UAlert v-if="formError" color="error" variant="subtle" :description="formError" />

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-8"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <EmptyState
      v-else-if="!budget"
      title="No budget for this scope and year"
      description="Create the budget, capture annual account lines, then review the selected quarters against posted statements."
    >
      <UButton
        v-if="!isZoneScope"
        class="mt-4"
        label="New budget"
        icon="i-lucide-plus"
        :disabled="!canEditBudget"
        @click="openForm"
      />
    </EmptyState>

    <template v-else>
      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-semibold">
                {{ budget.scope_name || budget.scope_id }} · {{ budget.fiscal_year }}
              </h2>
              <p class="text-xs text-gray-500">
                <template v-if="budget.aggregate">
                  Sum of {{ budget.branch_budgets ?? 0 }} branch budget(s) · review
                </template>
                <template v-else> {{ budget.scope_type }} budget · review </template>
                {{ budget.comparison.months_selected.length }} month(s) ({{
                  formatQuarterList(budget.comparison.quarters)
                }})
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <UBadge
                :color="
                  budget.status === 'locked'
                    ? 'neutral'
                    : budget.status === 'approved'
                      ? 'success'
                      : budget.status === 'submitted'
                        ? 'warning'
                        : 'info'
                "
                variant="subtle"
              >
                {{ budget.status }}
              </UBadge>
              <UButton
                v-if="advance"
                size="sm"
                color="neutral"
                variant="outline"
                :label="advance.label"
                @click="advanceStatus"
              />
            </div>
          </div>
        </template>
        <p v-if="budget.notes" class="text-sm text-gray-600 dark:text-gray-300">
          {{ budget.notes }}
        </p>
        <div v-if="budget.comparison.totals" class="mt-3 grid gap-3 sm:grid-cols-3">
          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <p class="text-xs uppercase tracking-wide text-gray-500">Full-year budget</p>
            <p class="font-semibold">
              {{ formatNaira(budget.comparison.totals.budget) }}
            </p>
          </div>
          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <p class="text-xs uppercase tracking-wide text-gray-500">Selected actual</p>
            <p class="font-semibold">
              {{ formatNaira(budget.comparison.totals.actual) }}
            </p>
          </div>
          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <p class="text-xs uppercase tracking-wide text-gray-500">Annualized actual</p>
            <p class="font-semibold">
              {{ formatNaira(budget.comparison.totals.annualized) }}
            </p>
          </div>
        </div>
      </UCard>

      <UCard v-if="amountsVisible && forecastSummary">
        <template #header>
          <h2 class="font-semibold">Forecast &amp; year-end projection</h2>
        </template>
        <div class="grid gap-3 text-sm sm:grid-cols-4">
          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <p class="text-xs uppercase tracking-wide text-gray-500">Full-year budget</p>
            <p class="font-semibold">{{ formatNaira(forecastSummary.budget) }}</p>
          </div>
          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <p class="text-xs uppercase tracking-wide text-gray-500">Actual to date</p>
            <p class="font-semibold">{{ formatNaira(forecastSummary.actual) }}</p>
          </div>
          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <p class="text-xs uppercase tracking-wide text-gray-500">
              Annualized forecast
            </p>
            <p class="font-semibold">{{ formatNaira(forecastSummary.projected) }}</p>
          </div>
          <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
            <p class="text-xs uppercase tracking-wide text-gray-500">Forecast variance</p>
            <p class="font-semibold">{{ formatSignedNaira(forecastSummary.variance) }}</p>
            <p class="text-xs text-gray-500">{{ formatPercent(forecastSummary.pct) }}</p>
          </div>
        </div>
      </UCard>

      <UCard v-if="amountsVisible">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="font-semibold">Budget performance review</h2>
            <UCheckbox v-model="showAll" label="Show all account lines" />
          </div>
        </template>
        <div class="overflow-x-auto">
          <table v-table-standard class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th class="px-2 py-2 font-medium">Section</th>
                <th class="px-2 py-2 font-medium">Account</th>
                <th class="px-2 py-2 font-medium">Full-year budget</th>
                <th class="px-2 py-2 font-medium">Actual</th>
                <th class="px-2 py-2 font-medium">Annualized</th>
                <th class="px-2 py-2 font-medium">Variance</th>
                <th class="px-2 py-2 font-medium">% variance</th>
                <th class="px-2 py-2 font-medium">Interpretation</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in comparisonRows" :key="row.account">
                <td class="px-2 py-2 text-xs text-gray-500">
                  {{
                    FINANCE_SECTION_LABELS[
                      row.section as keyof typeof FINANCE_SECTION_LABELS
                    ] ?? row.section
                  }}
                </td>
                <td class="px-2 py-2">
                  <span class="font-medium">{{ row.name }}</span>
                  <span class="block text-xs text-gray-500">
                    {{ row.sage_code || row.qb_code || '' }}
                  </span>
                </td>
                <td class="px-2 py-2">{{ formatNaira(row.budget) }}</td>
                <td class="px-2 py-2">{{ formatNaira(row.actual) }}</td>
                <td class="px-2 py-2">{{ formatNaira(row.annualized) }}</td>
                <td class="px-2 py-2">{{ formatSignedNaira(row.variance) }}</td>
                <td class="px-2 py-2">{{ formatPercent(row.variance_pct) }}</td>
                <td class="px-2 py-2">
                  <UBadge
                    :color="
                      row.interpretation === 'Favourable'
                        ? 'success'
                        : row.interpretation === 'Adverse'
                          ? 'error'
                          : 'neutral'
                    "
                    variant="subtle"
                  >
                    {{ row.interpretation }}
                  </UBadge>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="comparisonRows.length === 0" class="py-3 text-sm text-gray-500">
          No budgeted or actual lines in the selected quarters yet.
        </p>
      </UCard>
    </template>

    <UModal
      v-model:open="showForm"
      :title="budget && !budget.aggregate ? 'Edit budget' : 'New budget'"
      :dismissible="false"
      :ui="{ content: 'max-w-5xl' }"
    >
      <template #body>
        <UAlert
          v-if="formError"
          class="mb-3"
          color="error"
          variant="subtle"
          :description="formError"
        />
        <div class="grid gap-3 sm:grid-cols-4">
          <UFormField label="Scope">
            <USelect
              v-model="form.scope_type"
              :items="[
                { label: 'Branch', value: 'branch' },
                { label: 'Area', value: 'area' },
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Scope target" required>
            <EntitySelect
              v-model="form.scope_id"
              :items="form.scope_type === 'branch' ? branchOptions : areaOptions"
              class="w-full"
              placeholder="Choose scope"
            />
          </UFormField>
          <UFormField label="Fiscal year" required>
            <UInput
              v-model.number="form.fiscal_year"
              type="number"
              min="2000"
              max="2100"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Notes">
            <UInput v-model="form.notes" class="w-full" />
          </UFormField>
        </div>
        <div class="mt-4 grid gap-3 lg:grid-cols-2">
          <UCard v-for="group in groupedAccounts" :key="group.section">
            <template #header>
              <h3 class="text-sm font-semibold">{{ group.label }}</h3>
            </template>
            <div class="max-h-80 overflow-y-auto">
              <table v-table-standard class="min-w-full text-left text-sm">
                <tbody>
                  <tr v-for="account in group.accounts" :key="account.id">
                    <td class="py-1 pr-2">
                      <span class="font-medium">{{ account.name }}</span>
                      <span class="block text-xs text-gray-500">
                        {{ account.sage_code || account.qb_code || '' }}
                      </span>
                    </td>
                    <td class="py-1 pl-2 text-right">
                      <UInput
                        v-model="form.amounts[account.id]"
                        type="number"
                        min="0"
                        step="0.01"
                        size="xs"
                        class="w-32"
                        :aria-label="`${account.name} budget`"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UCard>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showForm = false"
          />
          <UButton label="Save budget" :loading="saving" @click="save" />
        </div>
      </template>
    </UModal>
  </div>
</template>
