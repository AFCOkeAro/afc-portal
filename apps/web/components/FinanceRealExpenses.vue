<script setup lang="ts">
import { FINANCE_QUARTERS, financeQuarterLabel, type FinanceQuarter } from '@afc/shared'
import { formatNaira } from '~/utils/finance-real'

interface AccountRow {
  id: string
  sage_code: string | null
  qb_code: string | null
  name: string
  section: string
  scope_level: string
  active: boolean
}

interface ExpenseRow {
  id: string
  scope_type: 'branch' | 'area'
  scope_id: string
  scope_name: string | null
  period_month: string
  expense_date: string
  account: string
  account_name: string
  sage_code: string | null
  qb_code: string | null
  section: string | null
  bank_amount: string
  cash_amount: string
  payee: string | null
  reference: string | null
  bank: string | null
  note: string | null
  status: string
}

interface TransferRow {
  id: string
  scope_type: 'branch' | 'area'
  scope_id: string
  scope_name: string | null
  period_month: string
  transfer_date: string
  kind: 'bank_withdrawal' | 'cash_lodgement'
  amount: string
  reference: string | null
  note: string | null
}

const api = useApi()
const route = useRoute()
const now = new Date()
const { branchOptions } = useBranchOptions()
const { data: areasData } = await useAsyncData('finance-expenses-areas', () =>
  api.get<Array<{ id: string; name: string }>>('/api/areas').catch(() => []),
)
const areaOptions = computed(() =>
  (areasData.value ?? []).map((row) => ({ label: row.name, value: row.id })),
)

const scopeType = ref<'branch' | 'area'>(
  route.query.scope_type === 'area' ? 'area' : 'branch',
)
const scopeId = ref(
  typeof route.query.scope_id === 'string' && route.query.scope_id !== ''
    ? route.query.scope_id
    : 'all',
)
const year = ref(Number(route.query.year) || now.getFullYear())
const month = ref(typeof route.query.month === 'string' ? route.query.month : '')
const quarters = ref<FinanceQuarter[]>([...FINANCE_QUARTERS])
const statusFilter = ref('all')
const formError = ref('')
const transferError = ref('')

const scopeOptions = computed(() =>
  scopeType.value === 'branch'
    ? [{ label: 'All branches', value: 'all' }, ...branchOptions.value]
    : [{ label: 'All areas', value: 'all' }, ...areaOptions.value],
)
watch(scopeType, () => {
  scopeId.value = 'all'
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
  quarters.value = [...current].sort((a, b) => a - b) as FinanceQuarter[]
}
function quarterSelected(quarter: FinanceQuarter): boolean {
  return quarters.value.includes(quarter)
}

const listQuery = computed(() => ({
  year: String(year.value),
  ...(month.value ? { month: month.value } : { quarters: quarters.value.join(',') }),
  scope_type: scopeType.value,
  ...(scopeId.value && scopeId.value !== 'all' ? { scope_id: scopeId.value } : {}),
}))

const {
  data: expenseData,
  pending: expensesPending,
  error: expensesError,
  refresh: refreshExpenses,
} = await useAsyncData(
  'finance-expenses-list',
  () =>
    api.get<{ data: ExpenseRow[]; meta: { total: number } }>('/api/finance/expenses', {
      query: listQuery.value,
    }),
  { watch: [listQuery] },
)
const {
  data: transferData,
  pending: transfersPending,
  refresh: refreshTransfers,
} = await useAsyncData(
  'finance-transfers-list',
  () =>
    api.get<{ data: TransferRow[]; meta: { total: number } }>('/api/finance/transfers', {
      query: listQuery.value,
    }),
  { watch: [listQuery] },
)
const { data: chartData } = await useAsyncData('finance-expenses-chart', () =>
  api.get<{ data: AccountRow[] }>('/api/finance/chart', {
    query: { active: 'active' },
  }),
)
const accounts = computed<AccountRow[]>(
  () => (chartData.value?.data as AccountRow[] | undefined) ?? [],
)
const expenseAccounts = computed<AccountRow[]>(() =>
  accounts.value.filter(
    (account: AccountRow) =>
      ['capital', 'programme', 'recurrent'].includes(account.section) &&
      (account.scope_level === 'branch' ||
        account.scope_level === 'area' ||
        account.scope_level === 'both'),
  ),
)
const expenseAccountItems = computed(() =>
  expenseAccounts.value.map((account: AccountRow) => {
    const code = account.sage_code || account.qb_code || ''
    return {
      label: `${code ? `${code} · ` : ''}${account.name}`,
      value: account.id,
      scope_level: account.scope_level,
    }
  }),
)

const expenseRows = computed<ExpenseRow[]>(() => {
  const rows = expenseData.value?.data ?? []
  if (statusFilter.value === 'all') return rows
  return rows.filter((row) => row.status === statusFilter.value)
})
const transferRows = computed<TransferRow[]>(() => transferData.value?.data ?? [])
const groupedExpenses = computed(() => {
  const months = new Map<
    string,
    { month: string; rows: ExpenseRow[]; bank: number; cash: number; total: number }
  >()
  for (const row of expenseRows.value) {
    const key = row.period_month.slice(0, 7)
    const bucket: {
      month: string
      rows: ExpenseRow[]
      bank: number
      cash: number
      total: number
    } = months.get(key) ?? {
      month: key,
      rows: [] as ExpenseRow[],
      bank: 0,
      cash: 0,
      total: 0,
    }
    bucket.rows.push(row)
    bucket.bank += Number(row.bank_amount || 0)
    bucket.cash += Number(row.cash_amount || 0)
    bucket.total += Number(row.bank_amount || 0) + Number(row.cash_amount || 0)
    months.set(key, bucket)
  }
  return [...months.values()]
    .sort((a, b) => b.month.localeCompare(a.month))
    .map((bucket) => {
      const byAccount = new Map<
        string,
        {
          account: string
          name: string
          code: string
          bank: number
          cash: number
          total: number
        }
      >()
      for (const row of bucket.rows) {
        const entry = byAccount.get(row.account) ?? {
          account: row.account,
          name: row.account_name,
          code: [row.sage_code, row.qb_code].filter(Boolean).join(' / '),
          bank: 0,
          cash: 0,
          total: 0,
        }
        entry.bank += Number(row.bank_amount || 0)
        entry.cash += Number(row.cash_amount || 0)
        entry.total += Number(row.bank_amount || 0) + Number(row.cash_amount || 0)
        byAccount.set(row.account, entry)
      }
      return {
        ...bucket,
        accounts: [...byAccount.values()].sort((a, b) => a.name.localeCompare(b.name)),
      }
    })
})

function monthLabel(value: string): string {
  const [y, m] = value.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

/* ---- Expense form ---- */
const showExpenseForm = ref(false)
const editingExpenseId = ref('')
const savingExpense = ref(false)
const expenseForm = reactive({
  scope_type: 'branch' as 'branch' | 'area',
  scope_id: '',
  expense_date: new Date().toISOString().slice(0, 10),
  account: '',
  bank_amount: '',
  cash_amount: '',
  payee: '',
  reference: '',
  bank: '',
  note: '',
})
const formAccountItems = computed(() =>
  expenseAccountItems.value.filter(
    (item: { label: string; value: string; scope_level: string }) =>
      item.scope_level === expenseForm.scope_type || item.scope_level === 'both',
  ),
)
const expenseScopeOptions = computed(() =>
  expenseForm.scope_type === 'branch' ? branchOptions.value : areaOptions.value,
)
function onExpenseScopeChange(): void {
  expenseForm.scope_id = expenseScopeOptions.value[0]?.value ?? ''
  expenseForm.account = ''
}
const todayIso = new Date().toISOString().slice(0, 10)

function openCreateExpense(): void {
  editingExpenseId.value = ''
  formError.value = ''
  Object.assign(expenseForm, {
    scope_type: scopeType.value,
    scope_id:
      scopeId.value !== 'all'
        ? scopeId.value
        : (expenseScopeOptions.value[0]?.value ?? ''),
    expense_date: todayIso,
    account: '',
    bank_amount: '',
    cash_amount: '',
    payee: '',
    reference: '',
    bank: '',
    note: '',
  })
  showExpenseForm.value = true
}
function openEditExpense(row: ExpenseRow): void {
  editingExpenseId.value = row.id
  formError.value = ''
  Object.assign(expenseForm, {
    scope_type: row.scope_type,
    scope_id: row.scope_id,
    expense_date: row.expense_date.slice(0, 10),
    account: row.account,
    bank_amount: String(row.bank_amount ?? '0'),
    cash_amount: String(row.cash_amount ?? '0'),
    payee: row.payee ?? '',
    reference: row.reference ?? '',
    bank: row.bank ?? '',
    note: row.note ?? '',
  })
  showExpenseForm.value = true
}
async function saveExpense(): Promise<void> {
  formError.value = ''
  if (!expenseForm.scope_id) {
    formError.value = 'Choose the branch or area.'
    return
  }
  if (!expenseForm.account) {
    formError.value = 'Choose an expense chart account.'
    return
  }
  if (!expenseForm.expense_date) {
    formError.value = 'Choose the expense date.'
    return
  }
  if (expenseForm.expense_date > todayIso) {
    formError.value = 'Expenses cannot be posted to a future date.'
    return
  }
  savingExpense.value = true
  const payload = {
    scope_type: expenseForm.scope_type,
    scope_id: expenseForm.scope_id,
    expense_date: expenseForm.expense_date,
    account: expenseForm.account,
    bank_amount: String(expenseForm.bank_amount || '0'),
    cash_amount: String(expenseForm.cash_amount || '0'),
    ...(expenseForm.payee ? { payee: expenseForm.payee } : {}),
    ...(expenseForm.reference ? { reference: expenseForm.reference } : {}),
    ...(expenseForm.bank ? { bank: expenseForm.bank } : {}),
    ...(expenseForm.note ? { note: expenseForm.note } : {}),
  }
  try {
    if (editingExpenseId.value) {
      await api.patch(`/api/finance/expenses/${editingExpenseId.value}`, payload)
    } else {
      await api.post('/api/finance/expenses', payload)
    }
    showExpenseForm.value = false
    await refreshExpenses()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not save the expense.'
  } finally {
    savingExpense.value = false
  }
}
async function deleteExpense(row: ExpenseRow): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    !window.confirm(
      `Delete this ${formatNaira(Number(row.bank_amount) + Number(row.cash_amount))} expense?`,
    )
  )
    return
  formError.value = ''
  try {
    await api.remove(`/api/finance/expenses/${row.id}`)
    await refreshExpenses()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not delete the expense.'
  }
}

/* ---- Transfers form ---- */
const showTransferForm = ref(false)
const savingTransfer = ref(false)
const transferForm = reactive({
  scope_type: 'branch' as 'branch' | 'area',
  scope_id: '',
  transfer_date: todayIso,
  kind: 'bank_withdrawal' as 'bank_withdrawal' | 'cash_lodgement',
  amount: '',
  reference: '',
  note: '',
})
const transferScopeOptions = computed(() =>
  transferForm.scope_type === 'branch' ? branchOptions.value : areaOptions.value,
)
const availableFunds = ref<{ bank: number; cash: number; as_of: string } | null>(null)
const availableFundsLoading = ref(false)
async function loadAvailableFunds(): Promise<void> {
  if (!transferForm.scope_id || !transferForm.transfer_date) {
    availableFunds.value = null
    return
  }
  availableFundsLoading.value = true
  try {
    const res = await api.get<{ data: { bank: number; cash: number; as_of: string } }>(
      '/api/finance/available-funds',
      {
        query: {
          scope_type: transferForm.scope_type,
          scope_id: transferForm.scope_id,
          date: transferForm.transfer_date,
        },
      },
    )
    availableFunds.value = res.data ?? null
  } catch {
    availableFunds.value = null
  } finally {
    availableFundsLoading.value = false
  }
}
watch(
  () => [transferForm.scope_type, transferForm.scope_id, transferForm.transfer_date],
  () => {
    if (showTransferForm.value) void loadAvailableFunds()
  },
)
function onTransferScopeChange(): void {
  transferForm.scope_id = transferScopeOptions.value[0]?.value ?? ''
  void loadAvailableFunds()
}
function openCreateTransfer(): void {
  transferError.value = ''
  Object.assign(transferForm, {
    scope_type: scopeType.value,
    scope_id:
      scopeId.value !== 'all'
        ? scopeId.value
        : (transferScopeOptions.value[0]?.value ?? ''),
    transfer_date: todayIso,
    kind: 'bank_withdrawal',
    amount: '',
    reference: '',
    note: '',
  })
  showTransferForm.value = true
  void loadAvailableFunds()
}
async function saveTransfer(): Promise<void> {
  transferError.value = ''
  if (!transferForm.scope_id) {
    transferError.value = 'Choose the branch or area.'
    return
  }
  if (!transferForm.transfer_date || transferForm.transfer_date > todayIso) {
    transferError.value = 'Transfers cannot be posted to a future date.'
    return
  }
  if (Number(transferForm.amount || 0) <= 0) {
    transferError.value = 'Enter a transfer amount.'
    return
  }
  savingTransfer.value = true
  try {
    await api.post('/api/finance/transfers', {
      scope_type: transferForm.scope_type,
      scope_id: transferForm.scope_id,
      transfer_date: transferForm.transfer_date,
      kind: transferForm.kind,
      amount: String(transferForm.amount),
      ...(transferForm.reference ? { reference: transferForm.reference } : {}),
      ...(transferForm.note ? { note: transferForm.note } : {}),
    })
    showTransferForm.value = false
    await refreshTransfers()
  } catch (cause) {
    transferError.value =
      (cause as { message?: string }).message ?? 'Could not save the transfer.'
  } finally {
    savingTransfer.value = false
  }
}
async function deleteTransfer(row: TransferRow): Promise<void> {
  if (typeof window !== 'undefined' && !window.confirm('Delete this transfer entry?'))
    return
  transferError.value = ''
  try {
    await api.remove(`/api/finance/transfers/${row.id}`)
    await refreshTransfers()
  } catch (cause) {
    transferError.value =
      (cause as { message?: string }).message ?? 'Could not delete the transfer.'
  }
}

function kindLabel(kind: string): string {
  return kind === 'bank_withdrawal'
    ? 'Bank withdrawal (bank → cash)'
    : 'Cash lodgement (cash → bank)'
}
function sectionLabel(section: string | null): string {
  if (section === 'capital') return 'Capital'
  if (section === 'programme') return 'Programme'
  if (section === 'recurrent') return 'Revenue / recurrent'
  return section ?? 'Expense'
}
</script>

<template>
  <div class="grid gap-4">
    <UAlert
      v-if="expensesError"
      color="error"
      variant="subtle"
      title="Could not load expenses"
      :description="expensesError.message"
    />
    <UAlert v-if="formError" color="error" variant="subtle" :description="formError" />

    <UCard>
      <div class="flex flex-wrap items-end gap-2">
        <UFormField label="Level">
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
          <USelect v-model="scopeId" :items="scopeOptions" class="w-56" />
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
        <UFormField label="Single month (optional)">
          <UInput v-model="month" type="month" class="w-44" />
        </UFormField>
        <UFormField v-if="!month" label="Quarters">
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
          v-if="month"
          size="sm"
          color="neutral"
          variant="ghost"
          label="Clear month"
          @click="month = ''"
        />
        <UFormField label="Status">
          <USelect
            v-model="statusFilter"
            :items="[
              { label: 'All statuses', value: 'all' },
              { label: 'Confirmed', value: 'confirmed' },
              { label: 'Submitted', value: 'submitted' },
              { label: 'Draft', value: 'draft' },
            ]"
            class="w-36"
          />
        </UFormField>
        <UButton
          label="Refresh"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          @click="refreshExpenses()"
        />
        <UButton label="Add expense" icon="i-lucide-plus" @click="openCreateExpense" />
      </div>
      <p class="mt-2 text-xs text-gray-500">
        Expenses use available chart codes and are grouped by month. Cash expenses cannot
        exceed available cash (record a bank withdrawal first); bank expenses need
        available bank funds. Future dates are blocked.
      </p>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold">Expenses by month and chart code</h2>
          <span class="text-xs text-gray-500">{{ expenseRows.length }} entry(ies)</span>
        </div>
      </template>
      <div v-if="expensesPending" class="flex justify-center py-8">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <EmptyState
        v-else-if="groupedExpenses.length === 0"
        title="No expenses in these filters"
        description="Add an expense from the available chart codes."
      />
      <div v-else class="grid gap-4">
        <UCard v-for="group in groupedExpenses" :key="group.month">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="font-semibold">{{ monthLabel(group.month) }}</h3>
              <span class="text-sm">
                Bank {{ formatNaira(group.bank) }} · Cash {{ formatNaira(group.cash) }} ·
                <strong>Total {{ formatNaira(group.total) }}</strong>
              </span>
            </div>
          </template>
          <div class="overflow-x-auto">
            <table class="min-w-full text-left text-sm">
              <thead>
                <tr class="text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-2 font-medium">Code / Account</th>
                  <th class="px-2 py-2 font-medium">Section</th>
                  <th class="px-2 py-2 text-right font-medium">Bank</th>
                  <th class="px-2 py-2 text-right font-medium">Cash</th>
                  <th class="px-2 py-2 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="account in group.accounts" :key="account.account">
                  <td class="px-2 py-2">
                    <span class="font-medium">{{ account.name }}</span>
                    <span class="block text-xs text-gray-500">{{ account.code }}</span>
                  </td>
                  <td class="px-2 py-2">
                    {{
                      sectionLabel(
                        expenseRows.find((r: ExpenseRow) => r.account === account.account)
                          ?.section ?? null,
                      )
                    }}
                  </td>
                  <td class="px-2 py-2 text-right">{{ formatNaira(account.bank) }}</td>
                  <td class="px-2 py-2 text-right">{{ formatNaira(account.cash) }}</td>
                  <td class="px-2 py-2 text-right font-medium">
                    {{ formatNaira(account.total) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div class="mt-3 overflow-x-auto">
            <table class="min-w-full text-left text-xs">
              <thead>
                <tr class="uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-1 font-medium">Date</th>
                  <th class="px-2 py-1 font-medium">Scope</th>
                  <th class="px-2 py-1 font-medium">Account</th>
                  <th class="px-2 py-1 font-medium">Payee / reference</th>
                  <th class="px-2 py-1 text-right font-medium">Bank</th>
                  <th class="px-2 py-1 text-right font-medium">Cash</th>
                  <th class="px-2 py-1 font-medium">Status</th>
                  <th class="px-2 py-1"></th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="row in group.rows" :key="row.id">
                  <td class="px-2 py-1">{{ row.expense_date.slice(0, 10) }}</td>
                  <td class="px-2 py-1">{{ row.scope_name || row.scope_id }}</td>
                  <td class="px-2 py-1">{{ row.account_name }}</td>
                  <td class="px-2 py-1">
                    {{ [row.payee, row.reference].filter(Boolean).join(' · ') || '—' }}
                  </td>
                  <td class="px-2 py-1 text-right">
                    {{ formatNaira(Number(row.bank_amount)) }}
                  </td>
                  <td class="px-2 py-1 text-right">
                    {{ formatNaira(Number(row.cash_amount)) }}
                  </td>
                  <td class="px-2 py-1">
                    <UBadge color="success" variant="subtle" size="xs">{{
                      row.status
                    }}</UBadge>
                  </td>
                  <td class="px-2 py-1 text-right">
                    <div class="flex justify-end gap-1">
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-pencil"
                        label="Edit"
                        @click="openEditExpense(row)"
                      />
                      <UButton
                        size="xs"
                        color="error"
                        variant="ghost"
                        icon="i-lucide-trash-2"
                        label="Delete"
                        @click="deleteExpense(row)"
                      />
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </div>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold">Bank withdrawals and cash lodgements</h2>
            <p class="text-xs text-gray-500">
              Record transfers between bank and cash. Withdrawals add to cash and reduce
              bank; lodgements do the opposite.
            </p>
          </div>
          <UButton
            label="Record transfer"
            icon="i-lucide-arrow-right-left"
            @click="openCreateTransfer"
          />
        </div>
      </template>
      <UAlert
        v-if="transferError"
        class="mb-3"
        color="error"
        variant="subtle"
        :description="transferError"
      />
      <div v-if="transfersPending" class="flex justify-center py-6">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <EmptyState
        v-else-if="transferRows.length === 0"
        title="No bank withdrawals or cash lodgements"
        description="Record a transfer when cash is withdrawn from bank or lodged to bank."
      />
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-2 py-2 font-medium">Date</th>
              <th class="px-2 py-2 font-medium">Scope</th>
              <th class="px-2 py-2 font-medium">Transfer</th>
              <th class="px-2 py-2 text-right font-medium">Amount</th>
              <th class="px-2 py-2 font-medium">Reference / note</th>
              <th class="px-2 py-2 font-medium"></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in transferRows" :key="row.id">
              <td class="px-2 py-2">{{ row.transfer_date.slice(0, 10) }}</td>
              <td class="px-2 py-2">{{ row.scope_name || row.scope_id }}</td>
              <td class="px-2 py-2">{{ kindLabel(row.kind) }}</td>
              <td class="px-2 py-2 text-right font-medium">
                {{ formatNaira(Number(row.amount)) }}
              </td>
              <td class="px-2 py-2">
                {{ [row.reference, row.note].filter(Boolean).join(' · ') || '—' }}
              </td>
              <td class="px-2 py-2 text-right">
                <UButton
                  size="xs"
                  color="error"
                  variant="ghost"
                  icon="i-lucide-trash-2"
                  label="Delete"
                  @click="deleteTransfer(row)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showExpenseForm"
      :title="editingExpenseId ? 'Edit expense' : 'Add expense'"
      :dismissible="false"
    >
      <template #body>
        <UAlert
          v-if="formError"
          class="mb-3"
          color="error"
          variant="subtle"
          :description="formError"
        />
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Level" required>
            <USelect
              v-model="expenseForm.scope_type"
              :items="[
                { label: 'Branch', value: 'branch' },
                { label: 'Area', value: 'area' },
              ]"
              class="w-full"
              @update:model-value="onExpenseScopeChange"
            />
          </UFormField>
          <UFormField label="Branch / Area" required>
            <USelect
              v-model="expenseForm.scope_id"
              :items="expenseScopeOptions"
              class="w-full"
              placeholder="Choose scope"
            />
          </UFormField>
          <UFormField label="Expense date" required>
            <UInput
              v-model="expenseForm.expense_date"
              type="date"
              :max="todayIso"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Chart account" required>
            <USelect
              v-model="expenseForm.account"
              :items="formAccountItems"
              class="w-full"
              placeholder="Choose expense code"
            />
          </UFormField>
          <UFormField label="Bank amount">
            <UInput
              v-model="expenseForm.bank_amount"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Cash amount">
            <UInput
              v-model="expenseForm.cash_amount"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Payee / vendor">
            <UInput v-model="expenseForm.payee" class="w-full" />
          </UFormField>
          <UFormField label="Teller / reference">
            <UInput v-model="expenseForm.reference" class="w-full" />
          </UFormField>
          <UFormField label="Bank">
            <UInput v-model="expenseForm.bank" class="w-full" />
          </UFormField>
          <UFormField label="Note">
            <UInput v-model="expenseForm.note" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showExpenseForm = false"
          />
          <UButton label="Save expense" :loading="savingExpense" @click="saveExpense" />
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="showTransferForm"
      title="Record bank withdrawal or cash lodgement"
      :dismissible="false"
    >
      <template #body>
        <UAlert
          v-if="transferError"
          class="mb-3"
          color="error"
          variant="subtle"
          :description="transferError"
        />
        <div
          v-if="availableFunds || availableFundsLoading"
          class="mb-3 grid gap-2 rounded-lg border border-gray-200 p-3 text-sm sm:grid-cols-2 dark:border-gray-800"
        >
          <div>
            <p class="text-xs uppercase tracking-wide text-gray-500">
              Available bank before transfer
            </p>
            <p class="font-semibold">
              {{
                availableFundsLoading
                  ? 'Checking…'
                  : formatNaira(availableFunds?.bank ?? 0)
              }}
            </p>
          </div>
          <div>
            <p class="text-xs uppercase tracking-wide text-gray-500">
              Available cash before transfer
            </p>
            <p class="font-semibold">
              {{
                availableFundsLoading
                  ? 'Checking…'
                  : formatNaira(availableFunds?.cash ?? 0)
              }}
            </p>
          </div>
        </div>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Level" required>
            <USelect
              v-model="transferForm.scope_type"
              :items="[
                { label: 'Branch', value: 'branch' },
                { label: 'Area', value: 'area' },
              ]"
              class="w-full"
              @update:model-value="onTransferScopeChange"
            />
          </UFormField>
          <UFormField label="Branch / Area" required>
            <USelect
              v-model="transferForm.scope_id"
              :items="transferScopeOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Transfer date" required>
            <UInput
              v-model="transferForm.transfer_date"
              type="date"
              :max="todayIso"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Transfer type" required>
            <USelect
              v-model="transferForm.kind"
              :items="[
                { label: 'Bank withdrawal (bank to cash)', value: 'bank_withdrawal' },
                { label: 'Cash lodgement (cash to bank)', value: 'cash_lodgement' },
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Amount" required>
            <UInput
              v-model="transferForm.amount"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Reference">
            <UInput v-model="transferForm.reference" class="w-full" />
          </UFormField>
          <UFormField label="Note" class="sm:col-span-2">
            <UInput v-model="transferForm.note" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showTransferForm = false"
          />
          <UButton
            label="Save transfer"
            :loading="savingTransfer"
            @click="saveTransfer"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
