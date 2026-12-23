<script setup lang="ts">
import {
  FINANCE_SECTIONS,
  FINANCE_SECTION_LABELS,
  FINANCE_QUARTERS,
  financeQuarterLabel,
  type FinanceQuarter,
} from '@afc/shared'
import { dateToMonthInput, formatNaira, monthInputToDate } from '~/utils/finance-real'

interface AccountRow {
  id: string
  sage_code: string | null
  qb_code: string | null
  name: string
  section: string
  scope_level: string
  sort_order: number
  active: boolean
}

interface BankAccountForm {
  name: string
  bank: string
  account_number: string
  balance: string
}

interface StatementLine {
  bank?: string | null
  cash?: string | null
  total?: string | null
}

interface StatementTotals {
  bank_total: number
  cash_total: number
  grand_total: number
  bank_accounts_total: number
  cash_in_hand: number
  bank_difference: number
  cash_difference: number
}

interface StatementRow {
  id: string
  scope_type: 'branch' | 'area'
  scope_id: string
  scope_name: string | null
  period_month: string
  status: 'draft' | 'submitted' | 'confirmed'
  lines: Record<string, StatementLine>
  bank_accounts: BankAccountForm[]
  cash_in_hand: string | null
  reconciliation: Record<string, unknown>
  notes: string | null
  totals: StatementTotals | null
}

interface StatementMeta {
  total: number
  amounts_visible: boolean
}

interface StatementFormulaRow {
  version: string
  rules: {
    mf_low_min: number
    mf_high_min: number
    mf_low_rate: number
    mf_high_rate: number
    area_rate: number
    savings_rate: number
  }
}

const api = useApi()
const route = useRoute()
const now = new Date()
const { branchOptions } = useBranchOptions()
const { data: areasData } = await useAsyncData('finance-real-areas', () =>
  api.get<Array<{ id: string; name: string }>>('/api/areas').catch(() => []),
)

const scopeType = ref<'branch' | 'area'>(
  route.query.scope_type === 'area' ? 'area' : 'branch',
)
const scopeId = ref(typeof route.query.scope_id === 'string' ? route.query.scope_id : '')
const year = ref(Number(route.query.year) || now.getFullYear())
const quarters = ref<FinanceQuarter[]>([...FINANCE_QUARTERS])
const page = ref(1)
const limit = 25

const areaOptions = computed(() =>
  (areasData.value ?? []).map((area) => ({ label: area.name, value: area.id })),
)
const scopeOptions = computed(() =>
  scopeType.value === 'branch' ? branchOptions.value : areaOptions.value,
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
      scopeId.value = options[0]?.value ?? ''
    }
  },
  { immediate: true },
)
watch(scopeType, () => {
  scopeId.value = scopeOptions.value[0]?.value ?? ''
  page.value = 1
})
watch([scopeId, year, quarters], () => {
  page.value = 1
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

const { data: chartData } = await useAsyncData('finance-real-statement-accounts', () =>
  api.get<{ data: AccountRow[] }>('/api/finance/chart', {
    query: { active: 'active' },
  }),
)
const chartAccounts = computed<AccountRow[]>(() => chartData.value?.data ?? [])

const { data: formulaData } = await useAsyncData('finance-real-statement-formula', () =>
  api
    .get<{ data: StatementFormulaRow[] }>('/api/finance/formulas')
    .catch(() => ({ data: [] as StatementFormulaRow[] })),
)
const currentFormula = computed<StatementFormulaRow | null>(
  () =>
    (formulaData.value?.data ?? []).find((row) => row.version === 'weca-2026-01') ?? null,
)

const listQuery = computed(() => ({
  year: String(year.value),
  quarters: quarters.value.map((q: FinanceQuarter) => financeQuarterLabel(q)).join(','),
  ...(scopeId.value ? { scope_type: scopeType.value, scope_id: scopeId.value } : {}),
  page: page.value,
  limit,
}))

const { data, pending, error, refresh } = await useAsyncData(
  'finance-real-statements',
  () =>
    api.get<{ data: StatementRow[]; meta: StatementMeta }>('/api/finance/statements', {
      query: listQuery.value,
    }),
  { watch: [listQuery] },
)

const rows = computed<StatementRow[]>(() => (data.value?.data as StatementRow[]) ?? [])
const amountsVisible = computed(() => data.value?.meta?.amounts_visible !== false)
const total = computed(() => data.value?.meta?.total ?? 0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

const showForm = ref(false)
const editingId = ref('')
const saving = ref(false)
const formError = ref('')
const form = reactive({
  scope_type: 'branch' as 'branch' | 'area',
  scope_id: '',
  period_month: '',
  cash_in_hand: '',
  notes: '',
  lines: {} as Record<string, { bank: string; cash: string }>,
  bank_accounts: [] as BankAccountForm[],
})

const formAccounts = computed<AccountRow[]>(() =>
  chartAccounts.value.filter(
    (account: AccountRow) =>
      account.scope_level === form.scope_type || account.scope_level === 'both',
  ),
)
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

function formulaRound(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}

const formulaIncomeAccount = computed<AccountRow | null>(
  () =>
    formAccounts.value.find(
      (account: AccountRow) =>
        account.section === 'income' &&
        account.name.trim().toLowerCase() === 'tithes & offering',
    ) ?? null,
)
const formulaIncomeBase = computed(() => {
  if (!currentFormula.value || form.scope_type !== 'branch') return 0
  const account = formulaIncomeAccount.value
  if (!account) return 0
  const line = form.lines[account.id]
  return numeric(line?.bank) + numeric(line?.cash)
})
const formulaPreview = computed(() => {
  const row = currentFormula.value
  if (!row) return null
  const rules = row.rules
  const income = formulaIncomeBase.value
  let mf: number | null = null
  let rate = 0
  let band: 'none' | 'low' | 'high' = 'none'
  if (income >= rules.mf_high_min) {
    band = 'high'
    rate = rules.mf_high_rate
    mf = formulaRound(income * rate)
  } else if (income >= rules.mf_low_min) {
    band = 'low'
    rate = rules.mf_low_rate
    mf = formulaRound(income * rate)
  }
  return {
    version: row.version,
    income,
    band,
    rate,
    mf,
    area_retained: formulaRound(income * rules.area_rate),
    savings_retained: formulaRound(income * rules.savings_rate),
  }
})

function applyFormulaRemittances(): void {
  const preview = formulaPreview.value
  if (!preview || form.scope_type !== 'branch') return
  const remittance = formAccounts.value.filter(
    (account: AccountRow) => account.section === 'remittance',
  )
  const high = remittance.find((account: AccountRow) =>
    account.name.trim().toLowerCase().startsWith('branch 20% missionary'),
  )
  const low = remittance.find((account: AccountRow) =>
    account.name.trim().toLowerCase().startsWith('branch 10% missionary'),
  )
  const setLine = (accountId: string | undefined, amount: number) => {
    if (!accountId) return
    form.lines[accountId] = {
      bank: amount > 0 ? amount.toFixed(2) : '',
      cash: '',
    }
  }
  setLine(high?.id, preview.band === 'high' ? (preview.mf ?? 0) : 0)
  setLine(low?.id, preview.band === 'low' ? (preview.mf ?? 0) : 0)
}

watch(formulaIncomeBase, () => {
  if (showForm.value && !editingId.value) applyFormulaRemittances()
})

function buildFormLines(
  scopeTypeValue: 'branch' | 'area',
  existing: Record<string, StatementLine> = {},
): Record<string, { bank: string; cash: string }> {
  const lines: Record<string, { bank: string; cash: string }> = {}
  for (const account of chartAccounts.value as AccountRow[]) {
    if (account.scope_level !== scopeTypeValue && account.scope_level !== 'both') continue
    const current = existing[account.id]
    lines[account.id] = {
      bank: current?.bank != null ? String(current.bank) : '',
      cash: current?.cash != null ? String(current.cash) : '',
    }
  }
  return lines
}

function openCreate(): void {
  editingId.value = ''
  formError.value = ''
  form.scope_type = scopeType.value
  form.scope_id = scopeId.value
  form.period_month = `${year.value}-${String(now.getMonth() + 1).padStart(2, '0')}`
  form.cash_in_hand = ''
  form.notes = ''
  form.bank_accounts = []
  form.lines = buildFormLines(form.scope_type)
  showForm.value = true
  applyFormulaRemittances()
}

function openEdit(row: StatementRow): void {
  editingId.value = row.id
  formError.value = ''
  form.scope_type = row.scope_type
  form.scope_id = row.scope_id
  form.period_month = dateToMonthInput(row.period_month)
  form.cash_in_hand = row.cash_in_hand ?? ''
  form.notes = row.notes ?? ''
  form.bank_accounts = ((row.bank_accounts ?? []) as BankAccountForm[]).map(
    (account: BankAccountForm) => ({
      name: account.name ?? '',
      bank: account.bank ?? '',
      account_number: account.account_number ?? '',
      balance: account.balance != null ? String(account.balance) : '',
    }),
  )
  form.lines = buildFormLines(row.scope_type, row.lines ?? {})
  showForm.value = true
}

function addBankAccount(): void {
  form.bank_accounts.push({ name: '', bank: '', account_number: '', balance: '' })
}
function removeBankAccount(index: number): void {
  form.bank_accounts.splice(index, 1)
}

function numeric(value: string | number | null | undefined): number {
  const amount = Number(value ?? 0)
  return Number.isFinite(amount) ? amount : 0
}
const formBankTotal = computed(() =>
  Object.values(form.lines as Record<string, { bank: string; cash: string }>).reduce(
    (sum: number, line: { bank: string; cash: string }) => sum + numeric(line.bank),
    0,
  ),
)
const formCashTotal = computed(() =>
  Object.values(form.lines as Record<string, { bank: string; cash: string }>).reduce(
    (sum: number, line: { bank: string; cash: string }) => sum + numeric(line.cash),
    0,
  ),
)

async function save(): Promise<void> {
  formError.value = ''
  if (!form.scope_id) {
    formError.value = 'Choose the branch or area.'
    return
  }
  if (!form.period_month) {
    formError.value = 'Choose the statement month.'
    return
  }
  const lines: Record<string, { bank: string; cash: string }> = {}
  for (const [accountId, line] of Object.entries(
    form.lines as Record<string, { bank: string; cash: string }>,
  )) {
    if (numeric(line.bank) !== 0 || numeric(line.cash) !== 0) {
      lines[accountId] = {
        bank: String(line.bank || '0'),
        cash: String(line.cash || '0'),
      }
    }
  }
  const payload = {
    scope_type: form.scope_type,
    scope_id: form.scope_id,
    period_month: monthInputToDate(form.period_month),
    lines,
    bank_accounts: form.bank_accounts
      .filter((account: BankAccountForm) => account.name.trim().length > 0)
      .map((account: BankAccountForm) => ({
        name: account.name.trim(),
        ...(account.bank ? { bank: account.bank } : {}),
        ...(account.account_number ? { account_number: account.account_number } : {}),
        balance: String(account.balance || '0'),
      })),
    cash_in_hand: String(form.cash_in_hand || '0'),
    ...(form.notes ? { notes: form.notes } : {}),
  }
  saving.value = true
  try {
    if (editingId.value) {
      await api.patch(`/api/finance/statements/${editingId.value}`, payload)
    } else {
      await api.post('/api/finance/statements', payload)
    }
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not save the statement.'
  } finally {
    saving.value = false
  }
}

async function advance(
  row: StatementRow,
  next: 'submitted' | 'confirmed',
): Promise<void> {
  formError.value = ''
  try {
    await api.patch(`/api/finance/statements/${row.id}`, { status: next })
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not update the statement status.'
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
      description="Statement lines and totals are shown only to finance roles."
    />
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load monthly statements"
      :description="error.message"
    />

    <UCard>
      <div class="flex flex-wrap items-end gap-2">
        <UFormField label="Scope">
          <USelect
            v-model="scopeType"
            :items="[
              { label: 'Branch', value: 'branch' },
              { label: 'Area', value: 'area' },
            ]"
            class="w-32"
          />
        </UFormField>
        <UFormField label="Branch / Area">
          <USelect
            v-model="scopeId"
            :items="scopeOptions"
            class="w-56"
            placeholder="Choose scope"
          />
        </UFormField>
        <UFormField label="Year">
          <UInput
            v-model.number="year"
            type="number"
            min="2000"
            max="2100"
            class="w-28"
          />
        </UFormField>
        <UFormField label="Quarters">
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
        <UButton label="New statement" icon="i-lucide-plus" @click="openCreate" />
      </div>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold">Monthly financial statements</h2>
          <span class="text-xs text-gray-500">{{ total }} statement(s)</span>
        </div>
      </template>
      <UAlert
        v-if="formError"
        class="mb-3"
        color="error"
        variant="subtle"
        :description="formError"
      />
      <div v-if="pending" class="flex justify-center py-8">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <EmptyState
        v-else-if="rows.length === 0"
        title="No statements in this window"
        description="Create a statement for the selected scope and month."
      />
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-2 py-2 font-medium">Period</th>
              <th class="px-2 py-2 font-medium">Scope</th>
              <th class="px-2 py-2 font-medium">Bank</th>
              <th class="px-2 py-2 font-medium">Cash</th>
              <th class="px-2 py-2 font-medium">Total</th>
              <th class="px-2 py-2 font-medium">Status</th>
              <th class="px-2 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in rows" :key="row.id">
              <td class="px-2 py-2 font-medium">
                {{ dateToMonthInput(row.period_month) }}
              </td>
              <td class="px-2 py-2">
                {{ row.scope_type }} · {{ row.scope_name || row.scope_id }}
              </td>
              <td class="px-2 py-2">
                {{ row.totals ? formatNaira(row.totals.bank_total) : 'Restricted' }}
              </td>
              <td class="px-2 py-2">
                {{ row.totals ? formatNaira(row.totals.cash_total) : 'Restricted' }}
              </td>
              <td class="px-2 py-2 font-semibold">
                {{ row.totals ? formatNaira(row.totals.grand_total) : 'Restricted' }}
              </td>
              <td class="px-2 py-2">
                <div class="flex flex-wrap items-center gap-1">
                  <UBadge
                    :color="
                      row.status === 'confirmed'
                        ? 'success'
                        : row.status === 'submitted'
                          ? 'warning'
                          : 'neutral'
                    "
                    variant="subtle"
                  >
                    {{ row.status }}
                  </UBadge>
                  <UBadge v-if="row.reconciliation?.legacy" color="info" variant="subtle">
                    Migrated
                  </UBadge>
                </div>
              </td>
              <td class="px-2 py-2">
                <div class="flex flex-wrap gap-1">
                  <UButton
                    v-if="row.status !== 'confirmed' && amountsVisible"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="openEdit(row)"
                  />
                  <UButton
                    v-if="row.status === 'draft'"
                    size="xs"
                    color="warning"
                    variant="outline"
                    label="Submit"
                    @click="advance(row, 'submitted')"
                  />
                  <UButton
                    v-if="row.status === 'submitted'"
                    size="xs"
                    color="success"
                    variant="outline"
                    label="Confirm"
                    @click="advance(row, 'confirmed')"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div v-if="pageCount > 1" class="mt-4 flex justify-end">
        <UPagination
          v-model:page="page"
          :total="total"
          :page-count="limit"
          @update:page="refresh"
        />
      </div>
    </UCard>

    <UModal
      v-model:open="showForm"
      :title="editingId ? 'Edit monthly statement' : 'New monthly statement'"
      :dismissible="false"
      :ui="{ content: 'max-w-6xl' }"
    >
      <template #body>
        <UAlert
          v-if="formError"
          class="mb-3"
          color="error"
          variant="subtle"
          :description="formError"
        />
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <UFormField label="Scope" required>
            <USelect
              v-model="form.scope_type"
              :items="[
                { label: 'Branch', value: 'branch' },
                { label: 'Area', value: 'area' },
              ]"
              class="w-full"
              @update:model-value="
                () => {
                  form.scope_id = ''
                  form.lines = buildFormLines(form.scope_type)
                }
              "
            />
          </UFormField>
          <UFormField label="Branch / Area" required>
            <USelect
              v-model="form.scope_id"
              :items="form.scope_type === 'branch' ? branchOptions : areaOptions"
              class="w-full"
              placeholder="Choose scope"
            />
          </UFormField>
          <UFormField label="Month" required>
            <UInput v-model="form.period_month" type="month" class="w-full" />
          </UFormField>
          <UFormField label="Cash in hand">
            <UInput
              v-model="form.cash_in_hand"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
        </div>

        <div class="mt-4 grid gap-3 sm:grid-cols-3">
          <div class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800">
            <p class="text-xs uppercase tracking-wide text-gray-500">Bank total</p>
            <p class="font-semibold">{{ formatNaira(formBankTotal) }}</p>
          </div>
          <div class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800">
            <p class="text-xs uppercase tracking-wide text-gray-500">Cash total</p>
            <p class="font-semibold">{{ formatNaira(formCashTotal) }}</p>
          </div>
          <div class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800">
            <p class="text-xs uppercase tracking-wide text-gray-500">Statement total</p>
            <p class="font-semibold">{{ formatNaira(formBankTotal + formCashTotal) }}</p>
          </div>
        </div>

        <div class="mt-4 grid gap-3 lg:grid-cols-2">
          <UCard v-for="group in groupedAccounts" :key="group.section">
            <template #header>
              <h3 class="text-sm font-semibold">{{ group.label }}</h3>
            </template>
            <div
              v-if="
                group.section === 'remittance' &&
                form.scope_type === 'branch' &&
                formulaPreview
              "
              class="mb-3 rounded-lg bg-gray-50 p-3 text-xs text-gray-600 dark:bg-gray-900/60 dark:text-gray-300"
            >
              <p class="font-medium">
                2026 formula ratio on monthly Tithes &amp; Offering ({{
                  formatNaira(formulaPreview.income)
                }})
              </p>
              <p class="mt-1">
                <template v-if="formulaPreview.band === 'none'">
                  Below the Missionary Funds threshold — no MF remittance line.
                </template>
                <template v-else>
                  Missionary Funds at {{ (formulaPreview.rate * 100).toFixed(2) }}% =
                  {{ formatNaira(formulaPreview.mf ?? 0) }}
                  ({{ formulaPreview.band }} band).
                </template>
                Area projects retained {{ formatNaira(formulaPreview.area_retained) }} ·
                Savings retained {{ formatNaira(formulaPreview.savings_retained) }}.
              </p>
              <UButton
                class="mt-2"
                size="xs"
                color="neutral"
                variant="outline"
                label="Apply 2026 formula to MF remittance lines"
                @click="applyFormulaRemittances"
              />
            </div>
            <p
              v-else-if="group.section === 'remittance' && form.scope_type === 'area'"
              class="mb-3 text-xs text-gray-500"
            >
              Area remittance lines are recorded from branch transfers; the 2026 formula
              ratio auto-fills branch statement MF remittances.
            </p>
            <div class="overflow-x-auto">
              <table class="min-w-full text-left text-sm">
                <thead>
                  <tr class="text-xs uppercase tracking-wide text-gray-500">
                    <th class="px-1 py-1 font-medium">Account</th>
                    <th class="px-1 py-1 font-medium">Bank</th>
                    <th class="px-1 py-1 font-medium">Cash</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="account in group.accounts" :key="account.id">
                    <td class="px-1 py-1">
                      <span class="font-medium">{{ account.name }}</span>
                      <span class="block text-xs text-gray-500">
                        {{ account.sage_code || account.qb_code || '' }}
                      </span>
                    </td>
                    <td class="px-1 py-1">
                      <UInput
                        v-model="form.lines[account.id].bank"
                        type="number"
                        min="0"
                        step="0.01"
                        size="xs"
                        class="w-28"
                        :aria-label="`${account.name} bank`"
                      />
                    </td>
                    <td class="px-1 py-1">
                      <UInput
                        v-model="form.lines[account.id].cash"
                        type="number"
                        min="0"
                        step="0.01"
                        size="xs"
                        class="w-28"
                        :aria-label="`${account.name} cash`"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UCard>
        </div>

        <div class="mt-4">
          <div class="mb-2 flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">Bank accounts</h3>
            <UButton
              size="xs"
              variant="outline"
              icon="i-lucide-plus"
              label="Add bank account"
              @click="addBankAccount"
            />
          </div>
          <p v-if="form.bank_accounts.length === 0" class="text-xs text-gray-500">
            Add the bank accounts and balances for the reconciliation.
          </p>
          <div
            v-for="(account, index) in form.bank_accounts"
            :key="index"
            class="mb-2 grid gap-2 sm:grid-cols-4"
          >
            <UFormField label="Account name">
              <UInput v-model="account.name" class="w-full" />
            </UFormField>
            <UFormField label="Bank">
              <UInput v-model="account.bank" class="w-full" />
            </UFormField>
            <UFormField label="Account number">
              <UInput v-model="account.account_number" class="w-full" />
            </UFormField>
            <UFormField label="Balance">
              <UInput
                v-model="account.balance"
                type="number"
                min="0"
                step="0.01"
                class="w-full"
              />
            </UFormField>
            <div>
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                label="Remove"
                @click="removeBankAccount(index)"
              />
            </div>
          </div>
        </div>

        <UFormField label="Notes" class="mt-3">
          <UInput v-model="form.notes" class="w-full" />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showForm = false"
          />
          <UButton label="Save statement" :loading="saving" @click="save" />
        </div>
      </template>
    </UModal>
  </div>
</template>
