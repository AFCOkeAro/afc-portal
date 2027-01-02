<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface PurseEntities {
  branches: Array<{ id: string; name: string; zone: string | null; area: string | null }>
  zones: Array<{ id: string; name: string; area: string | null }>
  areas: Array<{ id: string; name: string }>
}
interface AccountRow {
  id: string
  scope_level: string
  area: string | null
  zone: string | null
  branch: string | null
  name: string | null
  scope_name: string
  display_name: string
  currency: string
  opening_balance: number
  inflow_total: number
  outflow_total: number
  balance: number
  status: string
}
interface TxRow {
  id: string
  account: string
  entry_date: string
  entry_type: 'inflow' | 'outflow'
  category: string
  description: string | null
  amount: number
  reference: string | null
  receipt_file?: string | null
  receipt_name?: string | null
  approval_status?: string | null
  approver_person?: string | null
  approver_person_name?: string | null
  approver_role?: string | null
  approved_by_name?: string | null
  approved_at?: string | null
  disbursed_by_name?: string | null
  disbursed_at?: string | null
  can_approve?: boolean
  can_reject?: boolean
  can_disburse?: boolean
  can_reset?: boolean
}
interface ApproverOption {
  person: string
  name: string
  roles: string[]
  role_label: string
  has_login: boolean
  email: string | null
}
interface MonthSummary {
  month: string
  opening: number
  inflow: number
  outflow: number
  closing: number
}

const {
  data: accountsData,
  pending: accountsPending,
  error: accountsError,
  refresh: refreshAccounts,
} = await useAsyncData('youth-purse-accounts', () =>
  api.get<{ data: AccountRow[]; meta?: { entities?: PurseEntities } }>(
    '/api/youth/purse/accounts',
  ),
)
const accounts = computed<AccountRow[]>(() => accountsData.value?.data ?? [])
const entities = computed<PurseEntities>(() => ({
  branches: accountsData.value?.meta?.entities?.branches ?? [],
  zones: accountsData.value?.meta?.entities?.zones ?? [],
  areas: accountsData.value?.meta?.entities?.areas ?? [],
}))

const selectedAccountId = ref('')
const selectedAccount = computed<AccountRow | null>(
  () => accounts.value.find((a: AccountRow) => a.id === selectedAccountId.value) ?? null,
)
const accountOptions = computed(() =>
  accounts.value.map((a: AccountRow) => ({
    label: `${a.display_name} — ${money(a.balance)}`,
    value: a.id,
  })),
)
watch(
  accounts,
  (list: AccountRow[]) => {
    if (selectedAccountId.value && list.some((a) => a.id === selectedAccountId.value))
      return
    selectedAccountId.value = list[0]?.id ?? ''
  },
  { immediate: true },
)

const transactions = ref<TxRow[]>([])
const summary = ref<MonthSummary[]>([])
const actorMeta = ref<{
  can_disburse?: boolean
  is_admin?: boolean
  is_secretary?: boolean
} | null>(null)
const statementAccount = ref<AccountRow | null>(null)
const txPending = ref(false)
const txError = ref('')
const monthFilter = ref('all')
const typeFilter = ref('all')
const approvalFilter = ref('all')
const entrySearch = ref('')
const APPROVAL_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending approval',
  approved: 'Approved',
  disbursed: 'Disbursed',
  rejected: 'Rejected',
}
const APPROVAL_STATUS_COLORS: Record<
  string,
  'neutral' | 'warning' | 'info' | 'success' | 'error'
> = {
  pending: 'warning',
  approved: 'info',
  disbursed: 'success',
  rejected: 'error',
}
const categoryOptions = [
  { label: 'Contribution', value: 'contribution' },
  { label: 'Donation', value: 'donation' },
  { label: 'Special inflow', value: 'special_inflow' },
  { label: 'Rent support', value: 'rent_support' },
  { label: 'Event support', value: 'event_support' },
  { label: 'Welfare', value: 'welfare' },
  { label: 'Transport / fuel', value: 'transport' },
  { label: 'Feeding', value: 'feeding' },
  { label: 'Outreach', value: 'outreach' },
  { label: 'Other', value: 'other' },
]
const CATEGORY_LABELS: Record<string, string> = Object.fromEntries(
  categoryOptions.map((o) => [o.value, o.label]),
)
const monthOptions = computed(() => [
  { label: 'All months', value: 'all' },
  ...summary.value.map((s: MonthSummary) => ({
    label: formatMonth(s.month),
    value: s.month,
  })),
])
const filteredTransactions = computed(() => {
  const q = entrySearch.value.trim().toLowerCase()
  return transactions.value.filter((tx: TxRow) => {
    if (
      monthFilter.value !== 'all' &&
      !String(tx.entry_date).startsWith(monthFilter.value)
    )
      return false
    if (typeFilter.value !== 'all' && tx.entry_type !== typeFilter.value) return false
    if (
      approvalFilter.value !== 'all' &&
      (tx.approval_status ?? 'pending') !== approvalFilter.value
    )
      return false
    if (q) {
      const hay =
        `${tx.description ?? ''} ${tx.reference ?? ''} ${tx.category} ${tx.approved_by_name ?? ''} ${tx.disbursed_by_name ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})
const entryColumns: TableColumnDef<TxRow>[] = [
  { key: 'date', label: 'Date', value: (r) => r.entry_date ?? '' },
  { key: 'type', label: 'Type', value: (r) => r.entry_type },
  {
    key: 'category',
    label: 'Category',
    value: (r) => CATEGORY_LABELS[r.category] ?? r.category,
  },
  { key: 'description', label: 'Description', value: (r) => r.description ?? '' },
  { key: 'reference', label: 'Reference', value: (r) => r.reference ?? '' },
  {
    key: 'receipt',
    label: 'Receipt',
    value: (r) => r.receipt_name ?? (r.receipt_file ? 'Receipt attached' : ''),
  },
  {
    key: 'approval',
    label: 'Approval',
    value: (r) =>
      APPROVAL_STATUS_LABELS[r.approval_status ?? 'pending'] ?? r.approval_status ?? '',
  },
  { key: 'amount', label: 'Amount', value: (r) => Number(r.amount).toFixed(2) },
]
const { visibleKeys: entryVisibleKeys, isVisible: entryColumnVisible } =
  useColumnVisibility('youth-purse-entries', entryColumns)
const summaryColumns: TableColumnDef<MonthSummary>[] = [
  { key: 'month', label: 'Month', value: (r) => r.month },
  { key: 'opening', label: 'Opening', value: (r) => r.opening },
  { key: 'inflow', label: 'Inflow', value: (r) => r.inflow },
  { key: 'outflow', label: 'Outflow', value: (r) => r.outflow },
  { key: 'closing', label: 'Closing', value: (r) => r.closing },
]
const { visibleKeys: summaryVisibleKeys, isVisible: summaryColumnVisible } =
  useColumnVisibility('youth-purse-summary', summaryColumns)
function approvalLabel(tx: TxRow): string {
  return (
    APPROVAL_STATUS_LABELS[tx.approval_status ?? 'pending'] ??
    tx.approval_status ??
    'Pending'
  )
}
function approvalColor(tx: TxRow): 'neutral' | 'warning' | 'info' | 'success' | 'error' {
  return APPROVAL_STATUS_COLORS[tx.approval_status ?? 'pending'] ?? 'neutral'
}
async function updateApproval(
  tx: TxRow,
  action: 'approve' | 'disburse' | 'reject' | 'reset',
): Promise<void> {
  txError.value = ''
  try {
    await api.patch(`/api/youth/purse/transactions/${tx.id}`, { action })
    await Promise.all([refreshAccounts(), loadTransactions()])
  } catch (cause) {
    txError.value =
      cause instanceof Error ? cause.message : 'Could not update the approval status'
  }
}

const approvers = ref<ApproverOption[]>([])
const approversLoading = ref(false)
const approversError = ref('')
const approverOptions = computed(() =>
  approvers.value
    .filter((approver: ApproverOption) => approver.has_login)
    .map((approver: ApproverOption) => ({
      label: `${approver.name} — ${approver.role_label}${approver.email ? ` (${approver.email})` : ''}`,
      value: approver.person,
    })),
)
const approversWithoutLoginNames = computed(() =>
  approvers.value
    .filter((approver: ApproverOption) => !approver.has_login)
    .map((approver: ApproverOption) => approver.name)
    .join(', '),
)
async function loadApprovers(): Promise<void> {
  approvers.value = []
  approversError.value = ''
  if (!selectedAccountId.value) return
  approversLoading.value = true
  try {
    const res = await api.get<{ data: ApproverOption[] }>('/api/youth/purse/approvers', {
      query: { account: selectedAccountId.value },
    })
    approvers.value = res.data ?? []
  } catch (cause) {
    approversError.value =
      cause instanceof Error ? cause.message : 'Could not load eligible approvers'
  } finally {
    approversLoading.value = false
  }
}

async function loadTransactions(): Promise<void> {
  if (!selectedAccountId.value) {
    transactions.value = []
    summary.value = []
    statementAccount.value = null
    return
  }
  txPending.value = true
  txError.value = ''
  try {
    const res = await api.get<{
      data: TxRow[]
      meta?: {
        account?: AccountRow
        summary?: MonthSummary[]
        actor?: { can_disburse?: boolean; is_admin?: boolean; is_secretary?: boolean }
      }
    }>('/api/youth/purse/transactions', {
      query: { account: selectedAccountId.value },
    })
    transactions.value = res.data ?? []
    summary.value = res.meta?.summary ?? []
    actorMeta.value = res.meta?.actor ?? null
    statementAccount.value = res.meta?.account ?? selectedAccount.value
  } catch (cause) {
    txError.value =
      cause instanceof Error ? cause.message : 'Could not load the statement'
  } finally {
    txPending.value = false
  }
}
watch(selectedAccountId, () => {
  monthFilter.value = 'all'
  approvalFilter.value = 'all'
  entrySearch.value = ''
  void loadTransactions()
})
onMounted(() => {
  void loadTransactions()
})

function formatMonth(value: string): string {
  const date = new Date(`${value.slice(0, 7)}-01T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
}
function money(value: number | string | null | undefined): string {
  const amount = Number(value || 0)
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0)
}
const stats = computed(() => ({
  accounts: accounts.value.length,
  totalBalance: accounts.value.reduce(
    (sum: number, a: AccountRow) => sum + Number(a.balance || 0),
    0,
  ),
  selectedBalance: selectedAccount.value?.balance ?? 0,
  entries: transactions.value.length,
}))

// Account create/update modal
const showAccountForm = ref(false)
const accountSaving = ref(false)
const accountError = ref('')
const accountForm = reactive({
  scope_level: 'branch',
  branch: '',
  zone: '',
  area: '',
  name: '',
  opening_balance: 0,
})
const accountLevelOptions = computed(() => {
  const options: Array<{ label: string; value: string }> = []
  if (entities.value.areas.length > 0)
    options.push({ label: 'Area purse', value: 'area' })
  if (entities.value.zones.length > 0)
    options.push({ label: 'Zone purse', value: 'zone' })
  if (entities.value.branches.length > 0)
    options.push({ label: 'Branch purse', value: 'branch' })
  return options
})
const accountEntityOptions = computed(() => {
  if (accountForm.scope_level === 'area') {
    return entities.value.areas.map((a: { id: string; name: string }) => ({
      label: a.name,
      value: a.id,
    }))
  }
  if (accountForm.scope_level === 'zone') {
    return entities.value.zones.map((z: { id: string; name: string }) => ({
      label: z.name,
      value: z.id,
    }))
  }
  return entities.value.branches.map((b: { id: string; name: string }) => ({
    label: b.name,
    value: b.id,
  }))
})
const accountEntityModel = computed({
  get: () =>
    accountForm.scope_level === 'area'
      ? accountForm.area
      : accountForm.scope_level === 'zone'
        ? accountForm.zone
        : accountForm.branch,
  set: (value: string) => {
    if (accountForm.scope_level === 'area') accountForm.area = value
    else if (accountForm.scope_level === 'zone') accountForm.zone = value
    else accountForm.branch = value
  },
})
watch(
  () => accountForm.scope_level,
  (level: string) => {
    const options =
      level === 'area'
        ? entities.value.areas
        : level === 'zone'
          ? entities.value.zones
          : entities.value.branches
    const current =
      level === 'area'
        ? accountForm.area
        : level === 'zone'
          ? accountForm.zone
          : accountForm.branch
    const keep = options.some((o: { id: string }) => o.id === current)
      ? current
      : (options[0]?.id ?? '')
    accountForm.area = level === 'area' ? keep : ''
    accountForm.zone = level === 'zone' ? keep : ''
    accountForm.branch = level === 'branch' ? keep : ''
  },
)
function openAccountForm(): void {
  accountError.value = ''
  const existing = selectedAccount.value
  const level = existing?.scope_level ?? accountLevelOptions.value[0]?.value ?? 'branch'
  const options =
    level === 'area'
      ? entities.value.areas
      : level === 'zone'
        ? entities.value.zones
        : entities.value.branches
  const entityId =
    existing?.scope_level === 'area'
      ? existing.area
      : existing?.scope_level === 'zone'
        ? existing.zone
        : existing?.branch
  const chosen = entityId ?? options[0]?.id ?? ''
  Object.assign(accountForm, {
    scope_level: level,
    branch: level === 'branch' ? chosen : '',
    zone: level === 'zone' ? chosen : '',
    area: level === 'area' ? chosen : '',
    name: existing?.name ?? '',
    opening_balance: Number(existing?.opening_balance ?? 0),
  })
  showAccountForm.value = true
}
async function saveAccount(): Promise<void> {
  accountError.value = ''
  const entityId =
    accountForm.scope_level === 'branch'
      ? accountForm.branch
      : accountForm.scope_level === 'zone'
        ? accountForm.zone
        : accountForm.area
  if (!entityId) {
    accountError.value = 'Choose the area, zone or branch for this purse.'
    return
  }
  accountSaving.value = true
  try {
    const res = await api.post<{ data: { id: string } }>('/api/youth/purse/accounts', {
      scope_level: accountForm.scope_level,
      branch: accountForm.scope_level === 'branch' ? accountForm.branch : null,
      zone: accountForm.scope_level === 'zone' ? accountForm.zone : null,
      area: accountForm.scope_level === 'area' ? accountForm.area : null,
      name: accountForm.name.trim() || null,
      opening_balance: Number(accountForm.opening_balance) || 0,
    })
    showAccountForm.value = false
    await refreshAccounts()
    selectedAccountId.value = res.data.id
    await loadTransactions()
  } catch (cause) {
    accountError.value =
      cause instanceof Error ? cause.message : 'Could not save the purse account'
  } finally {
    accountSaving.value = false
  }
}

// Transaction modal
const showTxForm = ref(false)
const editingTx = ref<TxRow | null>(null)
const txSaving = ref(false)
const txFormError = ref('')
const txForm = reactive({
  entry_date: new Date().toISOString().slice(0, 10),
  entry_type: 'inflow' as 'inflow' | 'outflow',
  category: 'contribution',
  description: '',
  amount: 0,
  reference: '',
  receipt_file: '',
  receipt_name: '',
  approver_person: '',
})
watch(
  () => txForm.entry_type,
  (type: string) => {
    if (type === 'outflow' && showTxForm.value) void loadApprovers()
  },
)
const receiptUploading = ref(false)
const receiptError = ref('')
const receiptInput = ref<HTMLInputElement | null>(null)
async function uploadReceipt(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  receiptError.value = ''
  receiptUploading.value = true
  try {
    const form = new FormData()
    form.append('file', file)
    const response = await fetch('/api/youth/purse/transactions/receipt', {
      method: 'POST',
      body: form,
      credentials: 'same-origin',
    })
    const res = (await response.json().catch(() => ({}))) as {
      data?: { id: string; filename: string }
      statusMessage?: string
      message?: string
    }
    if (!response.ok || !res.data?.id) {
      throw new Error(res.statusMessage || res.message || 'Could not upload the receipt')
    }
    txForm.receipt_file = res.data.id
    txForm.receipt_name = res.data.filename
  } catch (cause) {
    const err = cause as { data?: { statusMessage?: string }; message?: string }
    receiptError.value =
      err.data?.statusMessage || err.message || 'Could not upload the receipt'
  } finally {
    receiptUploading.value = false
    input.value = ''
  }
}
function clearReceipt(): void {
  txForm.receipt_file = ''
  txForm.receipt_name = ''
  receiptError.value = ''
}
const entryTypeOptions = [
  { label: 'Inflow', value: 'inflow' },
  { label: 'Outflow', value: 'outflow' },
]
function openTxForm(tx?: TxRow): void {
  editingTx.value = tx ?? null
  txFormError.value = ''
  Object.assign(txForm, {
    entry_date: tx?.entry_date
      ? tx.entry_date.slice(0, 10)
      : new Date().toISOString().slice(0, 10),
    entry_type: (tx?.entry_type ?? 'inflow') as 'inflow' | 'outflow',
    category: tx?.category ?? 'contribution',
    description: tx?.description ?? '',
    amount: tx ? Number(tx.amount) : 0,
    reference: tx?.reference ?? '',
    receipt_file: tx?.receipt_file ?? '',
    receipt_name: tx?.receipt_name ?? '',
    approver_person: tx?.approver_person ?? '',
  })
  receiptError.value = ''
  showTxForm.value = true
  if (txForm.entry_type === 'outflow') void loadApprovers()
}
async function saveTx(): Promise<void> {
  txFormError.value = ''
  if (!selectedAccountId.value) {
    txFormError.value = 'Choose a purse account first.'
    return
  }
  if (!txForm.entry_date || !(Number(txForm.amount) > 0)) {
    txFormError.value = 'Enter the date and an amount greater than zero.'
    return
  }
  if (txForm.entry_type === 'outflow' && !txForm.approver_person) {
    txFormError.value =
      'Choose the Youth Leader or Youth Head who must sign in and approve this outflow.'
    return
  }
  txSaving.value = true
  try {
    await api.post('/api/youth/purse/transactions', {
      id: editingTx.value?.id,
      account: selectedAccountId.value,
      entry_date: txForm.entry_date,
      entry_type: txForm.entry_type,
      category: txForm.category,
      description: txForm.description.trim() || null,
      amount: Number(txForm.amount),
      reference: txForm.reference.trim() || null,
      receipt_file: txForm.receipt_file || null,
      receipt_name: txForm.receipt_name.trim() || null,
      approver_person:
        txForm.entry_type === 'outflow' ? txForm.approver_person || null : null,
    })
    showTxForm.value = false
    await Promise.all([refreshAccounts(), loadTransactions()])
  } catch (cause) {
    txFormError.value =
      cause instanceof Error ? cause.message : 'Could not save the purse entry'
  } finally {
    txSaving.value = false
  }
}
async function removeTx(tx: TxRow): Promise<void> {
  if (!confirm(`Delete this ${tx.entry_type} entry of ${money(tx.amount)}?`)) return
  try {
    await api.remove(`/api/youth/purse/transactions/${tx.id}`)
    await Promise.all([refreshAccounts(), loadTransactions()])
  } catch (cause) {
    txError.value = cause instanceof Error ? cause.message : 'Could not delete the entry'
  }
}
function exportEntries(): void {
  const cols = [
    'Date',
    'Type',
    'Category',
    'Description',
    'Reference',
    'Receipt',
    'Approval',
    'Approved by',
    'Disbursed by',
    'Amount',
  ]
  downloadCsv(
    `youth-purse-${selectedAccount.value?.scope_name ?? 'statement'}-${new Date().toISOString().slice(0, 10)}.csv`,
    cols,
    filteredTransactions.value.map((tx: TxRow) => [
      tx.entry_date,
      tx.entry_type,
      CATEGORY_LABELS[tx.category] ?? tx.category,
      tx.description ?? '',
      tx.reference ?? '',
      tx.receipt_name ?? (tx.receipt_file ? 'Receipt attached' : ''),
      approvalLabel(tx),
      tx.approved_by_name ?? '',
      tx.disbursed_by_name ?? '',
      Number(tx.amount).toFixed(2),
    ]),
  )
}
</script>

<template>
  <div>
    <PageHeader
      title="Youth Purse"
      description="Youth finance record kept separately from church finance — area, zone and branch purses with inflows, outflows and monthly statements."
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-wallet"
          label="New / update account"
          @click="openAccountForm"
        />
        <UButton
          icon="i-lucide-plus"
          label="Add entry"
          :disabled="!selectedAccountId"
          @click="openTxForm()"
        />
      </template>
    </PageHeader>
    <YouthHubTabs />
    <UAlert
      class="mb-4"
      color="info"
      variant="subtle"
      title="Disbursement approval workflow"
      description="Outflows need approval from the assigned Youth Leader or Youth Head after they sign in. Only the Youth Secretary or an administrator can disburse approved funds."
    />

    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <StatCard label="Purse accounts" :value="stats.accounts" />
      <StatCard label="Total balance" :value="money(stats.totalBalance)" />
      <StatCard label="Selected purse" :value="money(stats.selectedBalance)" />
      <StatCard label="Entries" :value="stats.entries" />
    </div>

    <UAlert
      v-if="accountsError"
      color="error"
      variant="subtle"
      title="Could not load Youth Purse"
      :description="accountsError.message"
    />

    <UCard v-else class="mb-4">
      <div
        v-if="accountsPending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-6"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <div v-else-if="accounts.length === 0" class="py-4 text-center">
        <p class="text-sm font-medium">No Youth Purse account yet</p>
        <p class="mx-auto mt-1 max-w-lg text-sm text-gray-500">
          Create an area, zone or branch purse and enter its opening balance to start
          keeping the Youth Purse statement.
        </p>
        <UButton
          class="mt-3"
          icon="i-lucide-plus"
          label="Create purse account"
          @click="openAccountForm"
        />
      </div>
      <div v-else class="flex flex-wrap items-end gap-3">
        <UFormField label="Purse account" class="min-w-64 flex-1">
          <USelect
            v-model="selectedAccountId"
            :items="accountOptions"
            placeholder="Choose purse"
            class="w-full"
          />
        </UFormField>
        <div v-if="selectedAccount" class="pb-1 text-sm text-gray-500">
          Opening balance: <strong>{{ money(selectedAccount.opening_balance) }}</strong> ·
          Inflow: <strong>{{ money(selectedAccount.inflow_total) }}</strong> · Outflow:
          <strong>{{ money(selectedAccount.outflow_total) }}</strong>
        </div>
      </div>
    </UCard>

    <template v-if="selectedAccountId">
      <UCard class="mb-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-semibold">
                Monthly statement —
                {{ statementAccount?.display_name ?? selectedAccount?.display_name }}
              </h2>
              <p class="text-xs text-gray-500">
                Opening balance + inflows − outflows = closing balance for each month.
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <ColumnVisibilityMenu
                v-model="summaryVisibleKeys"
                :columns="summaryColumns"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-refresh-cw"
                label="Refresh"
                :loading="txPending"
                @click="loadTransactions()"
              />
            </div>
          </div>
        </template>
        <UAlert
          v-if="txError"
          color="error"
          variant="subtle"
          title="Statement error"
          :description="txError"
        />
        <div
          v-if="txPending"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="flex justify-center py-6"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>
        <p v-else-if="summary.length === 0" class="py-3 text-sm text-gray-500">
          No entries yet for this purse. Add an inflow or outflow to build the monthly
          statement.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th v-if="summaryColumnVisible('month')" class="px-3 py-2 font-medium">
                  Month
                </th>
                <th
                  v-if="summaryColumnVisible('opening')"
                  class="px-3 py-2 font-medium text-right"
                >
                  Opening
                </th>
                <th
                  v-if="summaryColumnVisible('inflow')"
                  class="px-3 py-2 font-medium text-right"
                >
                  Inflow
                </th>
                <th
                  v-if="summaryColumnVisible('outflow')"
                  class="px-3 py-2 font-medium text-right"
                >
                  Outflow
                </th>
                <th
                  v-if="summaryColumnVisible('closing')"
                  class="px-3 py-2 font-medium text-right"
                >
                  Closing
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="s in summary" :key="s.month">
                <td v-if="summaryColumnVisible('month')" class="px-3 py-2 font-medium">
                  {{ formatMonth(s.month) }}
                </td>
                <td
                  v-if="summaryColumnVisible('opening')"
                  class="px-3 py-2 text-right tabular-nums"
                >
                  {{ money(s.opening) }}
                </td>
                <td
                  v-if="summaryColumnVisible('inflow')"
                  class="px-3 py-2 text-right tabular-nums text-green-700 dark:text-green-300"
                >
                  {{ money(s.inflow) }}
                </td>
                <td
                  v-if="summaryColumnVisible('outflow')"
                  class="px-3 py-2 text-right tabular-nums text-red-700 dark:text-red-300"
                >
                  {{ money(s.outflow) }}
                </td>
                <td
                  v-if="summaryColumnVisible('closing')"
                  class="px-3 py-2 text-right font-semibold tabular-nums"
                >
                  {{ money(s.closing) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-semibold">Entries</h2>
              <p class="text-xs text-gray-500">
                {{ filteredTransactions.length }} of {{ transactions.length }} entries
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <UInput
                v-model="entrySearch"
                size="sm"
                icon="i-lucide-search"
                placeholder="Search description, reference…"
                aria-label="Search entries"
                class="w-56"
              />
              <USelect
                v-model="monthFilter"
                :items="monthOptions"
                aria-label="Filter month"
                class="w-40"
              />
              <USelect
                v-model="typeFilter"
                :items="[
                  { label: 'All types', value: 'all' },
                  { label: 'Inflow', value: 'inflow' },
                  { label: 'Outflow', value: 'outflow' },
                ]"
                aria-label="Filter type"
                class="w-32"
              />
              <USelect
                v-model="approvalFilter"
                :items="[
                  { label: 'Any approval', value: 'all' },
                  { label: 'Pending approval', value: 'pending' },
                  { label: 'Approved', value: 'approved' },
                  { label: 'Disbursed', value: 'disbursed' },
                  { label: 'Rejected', value: 'rejected' },
                ]"
                aria-label="Filter approval status"
                class="w-40"
              />
              <ColumnVisibilityMenu v-model="entryVisibleKeys" :columns="entryColumns" />
              <UButton
                size="sm"
                color="neutral"
                variant="outline"
                icon="i-lucide-download"
                label="Export CSV"
                @click="exportEntries"
              />
              <UButton
                size="sm"
                icon="i-lucide-plus"
                label="Add entry"
                @click="openTxForm()"
              />
            </div>
          </div>
        </template>
        <p v-if="filteredTransactions.length === 0" class="py-4 text-sm text-gray-500">
          No entries match this filter.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th v-if="entryColumnVisible('date')" class="px-3 py-2 font-medium">
                  Date
                </th>
                <th v-if="entryColumnVisible('type')" class="px-3 py-2 font-medium">
                  Type
                </th>
                <th v-if="entryColumnVisible('category')" class="px-3 py-2 font-medium">
                  Category
                </th>
                <th
                  v-if="entryColumnVisible('description')"
                  class="px-3 py-2 font-medium"
                >
                  Description
                </th>
                <th v-if="entryColumnVisible('reference')" class="px-3 py-2 font-medium">
                  Reference
                </th>
                <th v-if="entryColumnVisible('receipt')" class="px-3 py-2 font-medium">
                  Receipt
                </th>
                <th v-if="entryColumnVisible('approval')" class="px-3 py-2 font-medium">
                  Approval
                </th>
                <th
                  v-if="entryColumnVisible('amount')"
                  class="px-3 py-2 font-medium text-right"
                >
                  Amount
                </th>
                <th class="px-3 py-2 font-medium" />
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="(tx, index) in filteredTransactions"
                :key="tx.id"
                :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
              >
                <td v-if="entryColumnVisible('date')" class="px-3 py-2">
                  {{ tx.entry_date ? tx.entry_date.slice(0, 10) : '—' }}
                </td>
                <td v-if="entryColumnVisible('type')" class="px-3 py-2">
                  <UBadge
                    :color="tx.entry_type === 'inflow' ? 'success' : 'error'"
                    variant="subtle"
                    size="xs"
                  >
                    {{ tx.entry_type }}
                  </UBadge>
                </td>
                <td v-if="entryColumnVisible('category')" class="px-3 py-2">
                  {{ CATEGORY_LABELS[tx.category] ?? tx.category }}
                </td>
                <td v-if="entryColumnVisible('description')" class="px-3 py-2 text-xs">
                  <p class="max-w-xs text-gray-600 dark:text-gray-300">
                    {{ tx.description || '—' }}
                  </p>
                </td>
                <td
                  v-if="entryColumnVisible('reference')"
                  class="px-3 py-2 text-xs text-gray-500"
                >
                  {{ tx.reference || '—' }}
                </td>
                <td v-if="entryColumnVisible('receipt')" class="px-3 py-2">
                  <UButton
                    v-if="tx.receipt_file"
                    size="xs"
                    color="primary"
                    variant="soft"
                    icon="i-lucide-paperclip"
                    :to="`/api/youth/purse/transactions/receipt?file=${encodeURIComponent(tx.receipt_file)}`"
                    target="_blank"
                    external
                    :label="tx.receipt_name ? 'Receipt' : 'View'"
                    :title="tx.receipt_name ?? 'View receipt'"
                  />
                  <span v-else class="text-xs text-gray-400">—</span>
                </td>
                <td v-if="entryColumnVisible('approval')" class="px-3 py-2">
                  <div class="space-y-1">
                    <UBadge :color="approvalColor(tx)" variant="subtle" size="xs">
                      {{ approvalLabel(tx) }}
                    </UBadge>
                    <p
                      v-if="tx.entry_type === 'outflow'"
                      class="text-[11px] text-gray-500"
                    >
                      <template v-if="tx.approver_person_name">
                        Approver: {{ tx.approver_person_name }}
                        <span v-if="tx.approver_role"> · {{ tx.approver_role }}</span>
                      </template>
                      <template v-else>Approver not assigned</template>
                    </p>
                    <p
                      v-if="
                        actorMeta?.can_disburse &&
                        tx.entry_type === 'outflow' &&
                        (tx.approval_status ?? 'pending') === 'pending'
                      "
                      class="text-[11px] text-amber-600"
                    >
                      Awaiting linked approver — disburse becomes available after
                      approval.
                    </p>
                    <p v-if="tx.approved_by_name" class="text-[11px] text-gray-500">
                      Approved by {{ tx.approved_by_name }}
                    </p>
                    <p v-if="tx.disbursed_by_name" class="text-[11px] text-gray-500">
                      Disbursed by {{ tx.disbursed_by_name }}
                    </p>
                    <div class="flex flex-wrap gap-1">
                      <UButton
                        v-if="tx.can_approve"
                        size="xs"
                        color="success"
                        variant="soft"
                        icon="i-lucide-check"
                        label="Approve"
                        @click="updateApproval(tx, 'approve')"
                      />
                      <UButton
                        v-if="tx.can_disburse"
                        size="xs"
                        color="primary"
                        variant="soft"
                        icon="i-lucide-banknote"
                        label="Disburse"
                        @click="updateApproval(tx, 'disburse')"
                      />
                      <UButton
                        v-if="tx.can_reject"
                        size="xs"
                        color="error"
                        variant="ghost"
                        icon="i-lucide-x"
                        aria-label="Reject entry"
                        @click="updateApproval(tx, 'reject')"
                      />
                      <UButton
                        v-if="tx.can_reset"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-rotate-ccw"
                        label="Reset"
                        @click="updateApproval(tx, 'reset')"
                      />
                    </div>
                  </div>
                </td>
                <td
                  v-if="entryColumnVisible('amount')"
                  class="px-3 py-2 text-right font-medium tabular-nums"
                >
                  {{ money(tx.amount) }}
                </td>
                <td class="px-3 py-2">
                  <div class="flex justify-end gap-1">
                    <UButton
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-pencil"
                      aria-label="Edit entry"
                      @click="openTxForm(tx)"
                    />
                    <UButton
                      size="xs"
                      color="error"
                      variant="ghost"
                      icon="i-lucide-trash-2"
                      aria-label="Delete entry"
                      @click="removeTx(tx)"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </template>

    <UModal
      v-model:open="showAccountForm"
      title="Youth Purse account"
      description="Create a purse for an area, zone or branch, or update its opening balance."
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Purse level">
            <USelect
              v-model="accountForm.scope_level"
              :items="accountLevelOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Area / zone / branch" required>
            <USelect
              v-model="accountEntityModel"
              :items="accountEntityOptions"
              placeholder="Choose…"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Display name (optional)" class="sm:col-span-2">
            <UInput
              v-model="accountForm.name"
              placeholder="e.g. Area Youth Purse"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Opening balance (₦)">
            <UInput
              v-model.number="accountForm.opening_balance"
              type="number"
              step="0.01"
              class="w-full"
            />
          </UFormField>
        </div>
        <UAlert
          v-if="accountError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not save"
          :description="accountError"
        />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showAccountForm = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save account"
            :loading="accountSaving"
            @click="saveAccount"
          />
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="showTxForm"
      :title="editingTx ? 'Edit Youth Purse entry' : 'Add Youth Purse entry'"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Date" required>
            <UInput v-model="txForm.entry_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Type">
            <USelect
              v-model="txForm.entry_type"
              :items="entryTypeOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Category">
            <USelect v-model="txForm.category" :items="categoryOptions" class="w-full" />
          </UFormField>
          <UFormField label="Amount (₦)" required>
            <UInput
              v-model.number="txForm.amount"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Description" class="sm:col-span-2">
            <UInput v-model="txForm.description" class="w-full" />
          </UFormField>
          <UFormField label="Reference / approved by" class="sm:col-span-2">
            <UInput v-model="txForm.reference" class="w-full" />
          </UFormField>
          <UFormField
            v-if="txForm.entry_type === 'outflow'"
            label="Approver (Youth Leader or Youth Head)"
            required
            class="sm:col-span-2"
          >
            <USelect
              v-model="txForm.approver_person"
              :items="approverOptions"
              :loading="approversLoading"
              placeholder="Choose who must sign in and approve"
              class="w-full"
            />
            <p class="mt-1 text-xs text-gray-500">
              The assigned Youth Leader or Youth Head must sign in and approve this
              outflow. Only the Youth Secretary or an administrator can disburse it after
              approval.
            </p>
            <p v-if="approversError" class="mt-1 text-xs text-red-600">
              {{ approversError }}
            </p>
            <p
              v-else-if="!approversLoading && approverOptions.length === 0"
              class="mt-1 text-xs text-amber-600"
            >
              No Youth Leader or Youth Head with a linked portal login covers this purse
              yet.
            </p>
            <p v-if="approversWithoutLoginNames" class="mt-1 text-xs text-gray-500">
              No portal login linked: {{ approversWithoutLoginNames }}
            </p>
          </UFormField>
          <UFormField
            label="Receipt attachment (PDF or image, max 10 MB)"
            class="sm:col-span-2"
          >
            <div
              class="flex flex-wrap items-center gap-3 rounded-xl border-2 border-dashed border-primary-300 bg-primary-50/60 p-3 dark:border-primary-800 dark:bg-primary-950/30"
            >
              <input
                ref="receiptInput"
                type="file"
                accept="application/pdf,image/jpeg,image/png,image/webp"
                class="sr-only"
                aria-label="Attach receipt"
                @change="uploadReceipt"
              />
              <UButton
                size="sm"
                color="primary"
                variant="soft"
                icon="i-lucide-paperclip"
                :label="txForm.receipt_file ? 'Replace receipt' : 'Attach receipt'"
                :loading="receiptUploading"
                @click="receiptInput?.click()"
              />
              <div v-if="txForm.receipt_file" class="flex items-center gap-2 text-sm">
                <UIcon name="i-lucide-receipt" class="size-4 text-primary-600" />
                <a
                  :href="`/api/youth/purse/transactions/receipt?file=${encodeURIComponent(txForm.receipt_file)}`"
                  target="_blank"
                  rel="noopener"
                  class="font-medium text-primary-700 underline dark:text-primary-300"
                >
                  {{ txForm.receipt_name || 'View receipt' }}
                </a>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-x"
                  label="Remove"
                  @click="clearReceipt"
                />
              </div>
              <span v-else class="text-xs text-gray-500">
                Paperclip a scan or photo of the receipt — PDF, JPEG, PNG or WebP.
              </span>
            </div>
            <p v-if="receiptError" class="mt-1 text-xs text-red-600">
              {{ receiptError }}
            </p>
          </UFormField>
        </div>
        <UAlert
          v-if="txFormError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not save"
          :description="txFormError"
        />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showTxForm = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save entry"
            :loading="txSaving"
            @click="saveTx"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
