<script setup lang="ts">
import { FINANCE_QUARTERS, financeQuarterLabel, type FinanceQuarter } from '@afc/shared'
import { formatNaira, formatSignedNaira } from '~/utils/finance-real'

interface SummaryLine {
  account_id: string | null
  sage_code: string | null
  qb_code: string | null
  name: string
  section: string
  bank: number
  cash: number
  total: number
}

interface MonthlySummaryTotals {
  opening_bank: number
  opening_cash: number
  bank_inflow: number
  cash_inflow: number
  total_inflow: number
  bank_expenditure: number
  cash_expenditure: number
  total_expenditure: number
  bank_remittance: number
  cash_remittance: number
  total_remittance: number
  bank_outflow: number
  cash_outflow: number
  total_outflow: number
  closing_bank: number
  closing_cash: number
  closing_total: number
}

interface AttendanceSummary {
  total: number
  expected_weeks: number
  weeks_present: number
  incomplete: boolean
  missing_dates: string[]
  missing_weeks: number[]
}

interface RemittanceCompleteness {
  expected_weeks: number
  captured_weeks: number
  confirmed_weeks: number
  missing_weeks: number[]
  pending_approval_weeks: number[]
  no_entry_weeks: number[]
  incomplete: boolean
  weeks: Array<{
    week_no: number
    week_date: string
    status: string
    approval_status: string
    no_entry: boolean
    row_id: string | null
  }>
}

interface SummaryRow {
  scope_type: 'branch' | 'zone' | 'area'
  scope_id: string
  scope_name: string
  period_month: string
  is_consolidated: boolean
  formula_version: string
  lines: SummaryLine[]
  weekly_inflows?: Array<{
    week_no: number
    week_date: string
    bank: number
    cash: number
    tithes_total: number
    other_bank: number
    other_cash: number
    other_total: number
    total: number
    status: string
    approval_status: string
    no_entry: boolean
  }>
  bank_accounts?: Array<{
    id?: string
    bank_name: string
    account_name: string
    account_number: string | null
    opening_balance?: number | string | null
  }>
  zone_name?: string | null
  tithes_offerings: { bank: number; cash: number; total: number }
  mf: number | null
  mf_low?: number
  mf_high?: number
  area_retained: number
  savings_retained: number
  intervention_due: number
  faith_city: number
  total_due: number
  totals: MonthlySummaryTotals
  attendance: AttendanceSummary
  remittance: RemittanceCompleteness
  branch_settings: { pays_intervention: boolean }
  flags: string[]
  branch_count?: number
}

const api = useApi()
const route = useRoute()
const now = new Date()
const { branchOptions, zoneOptions, areaOptions } = useBranchOptions({
  finance: true,
})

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
const year = ref(Number(route.query.year) || now.getFullYear())
const month = ref(typeof route.query.month === 'string' ? route.query.month : '')
const quarters = ref<FinanceQuarter[]>([...FINANCE_QUARTERS])
const sortBy = ref('period_desc')
const selectedKey = ref('')
const showDetail = ref(false)
const formError = ref('')
const savingIntervention = ref(false)

const scopeOptions = computed(() =>
  scopeType.value === 'branch'
    ? [{ label: 'All branches', value: 'all' }, ...branchOptions.value]
    : scopeType.value === 'zone'
      ? zoneOptions.value
      : areaOptions.value,
)

watch(scopeType, () => {
  scopeId.value =
    scopeType.value === 'branch' ? 'all' : (scopeOptions.value[0]?.value ?? '')
  selectedKey.value = ''
})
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

const query = computed(() => ({
  year: String(year.value),
  ...(month.value ? { month: month.value } : { quarters: quarters.value.join(',') }),
  scope_type: scopeType.value,
  ...(scopeId.value && scopeId.value !== 'all' ? { scope_id: scopeId.value } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'finance-monthly-summaries',
  () =>
    api.get<{
      data: SummaryRow[]
      meta: {
        months: string[]
        formula_version: string
        can_manage_intervention?: boolean
      }
    }>('/api/finance/monthly-summaries', { query: query.value }),
  { watch: [query] },
)

const rows = computed<SummaryRow[]>(() => data.value?.data ?? [])
const months = computed(() => data.value?.meta?.months ?? [])
const formulaVersion = computed(() => data.value?.meta?.formula_version ?? null)

const sortedRows = computed<SummaryRow[]>(() => {
  const copy = [...rows.value]
  const scopeOrder = (row: SummaryRow) =>
    row.is_consolidated ? 0 : row.scope_type === 'branch' ? 1 : 2
  copy.sort((a, b) => {
    const periodCompare = a.period_month.localeCompare(b.period_month)
    if (sortBy.value === 'period_asc') {
      return (
        periodCompare ||
        scopeOrder(a) - scopeOrder(b) ||
        a.scope_name.localeCompare(b.scope_name)
      )
    }
    if (sortBy.value === 'branch') {
      return (
        scopeOrder(a) - scopeOrder(b) ||
        a.scope_name.localeCompare(b.scope_name) ||
        periodCompare
      )
    }
    if (sortBy.value === 'income_desc') {
      return b.totals.total_inflow - a.totals.total_inflow || periodCompare
    }
    if (sortBy.value === 'balance_desc') {
      return b.totals.closing_total - a.totals.closing_total || periodCompare
    }
    if (sortBy.value === 'attention') {
      const flagDiff = b.flags.length - a.flags.length
      if (flagDiff !== 0) return flagDiff
      return periodCompare || a.scope_name.localeCompare(b.scope_name)
    }
    return (
      -periodCompare ||
      scopeOrder(a) - scopeOrder(b) ||
      a.scope_name.localeCompare(b.scope_name)
    )
  })
  return copy
})

function rowKey(row: SummaryRow): string {
  return `${row.scope_type}|${row.scope_id}|${row.period_month}|${row.is_consolidated ? 'c' : 'b'}`
}
const selected = computed<SummaryRow | null>(
  () =>
    sortedRows.value.find((row: SummaryRow) => rowKey(row) === selectedKey.value) ??
    sortedRows.value[0] ??
    null,
)

interface BranchSetting {
  branch: string
  branch_name: string
  pays_intervention: boolean
}
const { data: settingData, refresh: refreshSettings } = await useAsyncData(
  'finance-summary-branch-settings',
  () => api.get<{ data: BranchSetting[] }>('/api/finance/branch-settings'),
)
const branchSettings = computed<BranchSetting[]>(() => settingData.value?.data ?? [])
const canManageIntervention = computed(() =>
  Boolean(
    (settingData.value as { meta?: { can_manage?: boolean } } | null)?.meta?.can_manage ??
    data.value?.meta?.can_manage_intervention,
  ),
)
const settingBranch = ref('')
watch(
  branchSettings,
  (rows: BranchSetting[]) => {
    if (rows.length > 0 && !rows.some((row) => row.branch === settingBranch.value)) {
      settingBranch.value = rows[0]?.branch ?? ''
    }
  },
  { immediate: true },
)
const selectedSetting = computed<BranchSetting | null>(
  () =>
    branchSettings.value.find(
      (row: BranchSetting) => row.branch === settingBranch.value,
    ) ?? null,
)
const detailRows = computed(() => selected.value?.lines ?? [])
const selectedWeeklyTotals = computed(() => {
  const weeks = selected.value?.weekly_inflows ?? []
  return {
    bank: weeks.reduce((total: number, week: { bank: number }) => total + week.bank, 0),
    cash: weeks.reduce((total: number, week: { cash: number }) => total + week.cash, 0),
    otherBank: weeks.reduce(
      (total: number, week: { other_bank: number }) => total + week.other_bank,
      0,
    ),
    otherCash: weeks.reduce(
      (total: number, week: { other_cash: number }) => total + week.other_cash,
      0,
    ),
    total: weeks.reduce(
      (total: number, week: { total: number }) => total + week.total,
      0,
    ),
  }
})
const detailSections = computed(() => {
  const groups = new Map<string, SummaryLine[]>()
  for (const line of detailRows.value) {
    const list = groups.get(line.section) ?? []
    list.push(line)
    groups.set(line.section, list)
  }
  return [...groups.entries()].map(([section, lines]) => ({
    section,
    label: SECTION_LABELS[section] ?? section,
    lines,
  }))
})
const SECTION_LABELS: Record<string, string> = {
  income: 'Cash inflow',
  intercompany: 'Inter-company',
  capital: 'Capital expenditure',
  programme: 'Programme expenditure',
  recurrent: 'Revenue / recurrent expenditure',
  remittance: 'Remittances',
}

const selectedRemittanceExtras = computed<SummaryLine[]>(() => {
  const row = selected.value
  if (!row) return []
  const extras: SummaryLine[] = []
  const remittanceLines: SummaryLine[] = row.lines.filter(
    (line: SummaryLine) => line.section === 'remittance',
  )
  const has = (text: string) =>
    remittanceLines.some((line: SummaryLine) => line.name.toLowerCase().includes(text))
  if (row.area_retained > 0) {
    extras.push({
      account_id: null,
      sage_code: null,
      qb_code: null,
      name: '5% Area Projects',
      section: 'remittance',
      bank: 0,
      cash: 0,
      total: row.area_retained,
    })
  }
  if (row.savings_retained > 0) {
    extras.push({
      account_id: null,
      sage_code: null,
      qb_code: null,
      name: '5% Savings Fund',
      section: 'remittance',
      bank: 0,
      cash: 0,
      total: row.savings_retained,
    })
  }
  if (row.faith_city > 0 && !has('faith city')) {
    extras.push({
      account_id: null,
      sage_code: null,
      qb_code: null,
      name: 'Faith City Project (Igbesa Contribution)',
      section: 'remittance',
      bank: 0,
      cash: 0,
      total: row.faith_city,
    })
  }
  return extras
})
function overallRemittance(row: SummaryRow): number {
  return (
    Number(row.totals.total_remittance ?? 0) +
    Number(row.area_retained ?? 0) +
    Number(row.savings_retained ?? 0) +
    Number(row.faith_city ?? 0)
  )
}

const sortOptions = [
  { label: 'Period (newest first)', value: 'period_desc' },
  { label: 'Period (oldest first)', value: 'period_asc' },
  { label: 'Branch / scope name', value: 'branch' },
  { label: 'Total inflow (high to low)', value: 'income_desc' },
  { label: 'Closing balance (high to low)', value: 'balance_desc' },
  { label: 'Needs attention first', value: 'attention' },
]

function flagLabel(flag: string): string {
  const labels: Record<string, string> = {
    attendance_incomplete: 'Attendance incomplete',
    remittance_incomplete: 'Remittance incomplete',
    late_approval_pending: 'Late approval pending',
  }
  return labels[flag] ?? flag.replace(/_/g, ' ')
}

function monthLabel(value: string): string {
  const [y, m] = value.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleString('en-US', {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  })
}

function openDetails(row: SummaryRow): void {
  selectedKey.value = rowKey(row)
  showDetail.value = true
}

function downloadWorkbook(): void {
  const params = new URLSearchParams()
  params.set('year', String(year.value))
  if (month.value) params.set('month', month.value)
  else params.set('quarters', quarters.value.join(','))
  params.set('scope_type', scopeType.value)
  if (scopeId.value && scopeId.value !== 'all') params.set('scope_id', scopeId.value)
  const url = `/api/finance/monthly-summaries/export.xlsx?${params.toString()}`
  if (typeof window !== 'undefined') window.location.href = url
}

function downloadYearlySummaryWorkbook(): void {
  const params = new URLSearchParams()
  params.set('year', String(year.value))
  params.set('scope_type', scopeType.value)
  if (scopeId.value && scopeId.value !== 'all') params.set('scope_id', scopeId.value)
  if (typeof window !== 'undefined') {
    window.location.href = `/api/finance/monthly-summaries/export-yearly.xlsx?${params.toString()}`
  }
}

function downloadYearlyStatementWorkbook(): void {
  const params = new URLSearchParams()
  params.set('year', String(year.value))
  params.set('scope_type', scopeType.value)
  if (scopeId.value && scopeId.value !== 'all') params.set('scope_id', scopeId.value)
  if (typeof window !== 'undefined') {
    window.location.href = `/api/finance/monthly-summaries/export-yearly-statement.xlsx?${params.toString()}`
  }
}

function downloadSummaryWorkbook(): void {
  const params = new URLSearchParams()
  params.set('year', String(year.value))
  if (month.value) params.set('month', month.value)
  else params.set('quarters', quarters.value.join(','))
  params.set('scope_type', scopeType.value)
  if (scopeId.value && scopeId.value !== 'all') params.set('scope_id', scopeId.value)
  if (typeof window !== 'undefined') {
    window.location.href = `/api/finance/monthly-summaries/export-summary.xlsx?${params.toString()}`
  }
}
interface BankAccountOverviewRow {
  id: string
  scope_type: 'branch' | 'zone' | 'area'
  scope_id: string
  scope_name: string
  bank_name: string
  account_name: string
  account_number: string | null
  opening_balance: number
  current_balance: number
}
interface BankScopeBalance {
  scope_type: 'branch' | 'zone' | 'area'
  scope_id: string
  scope_name: string
  account_count: number
  opening_balance_total: number
  current_balance: number
}
const showBankModal = ref(false)
const showBranchSettings = ref(false)
const bankLoading = ref(false)
const bankViewType = ref<'branch' | 'zone' | 'area'>(scopeType.value)
const bankViewTarget = ref('all')
const bankAccounts = ref<BankAccountOverviewRow[]>([])
const bankBalances = ref<BankScopeBalance[]>([])
const bankTotalOpening = ref(0)
const bankTotalCurrent = ref(0)
const bankError = ref('')
const bankSaving = ref(false)
const bankScopeType = ref<'branch' | 'zone' | 'area'>(scopeType.value)
const bankScopeId = ref('')
const bankForm = reactive({
  bank_name: '',
  account_name: '',
  account_number: '',
  opening_balance: '',
})
const branchSettingSearch = ref('')
const savingSettingBranch = ref('')

const bankViewOptions = computed(() =>
  bankViewType.value === 'branch'
    ? [{ label: 'All branches', value: 'all' }, ...branchOptions.value]
    : bankViewType.value === 'zone'
      ? [{ label: 'All zones', value: 'all' }, ...zoneOptions.value]
      : [{ label: 'All areas', value: 'all' }, ...areaOptions.value],
)
const bankScopeOptions = computed(() =>
  bankScopeType.value === 'branch'
    ? branchOptions.value
    : bankScopeType.value === 'zone'
      ? zoneOptions.value
      : areaOptions.value,
)
watch(bankViewType, () => {
  bankViewTarget.value = 'all'
  void loadBankOverview()
})
watch(bankViewTarget, () => {
  if (showBankModal.value) void loadBankOverview()
})
watch([bankScopeType, bankScopeOptions], () => {
  if (
    !bankScopeOptions.value.some(
      (option: { label: string; value: string }) => option.value === bankScopeId.value,
    )
  ) {
    bankScopeId.value = bankScopeOptions.value[0]?.value ?? ''
  }
})
const filteredBranchSettings = computed(() => {
  const query = branchSettingSearch.value.trim().toLowerCase()
  if (!query) return branchSettings.value
  return branchSettings.value.filter((row: BranchSetting) =>
    row.branch_name.toLowerCase().includes(query),
  )
})

async function loadBankOverview(): Promise<void> {
  bankError.value = ''
  bankLoading.value = true
  try {
    const params: Record<string, string> = {}
    if (bankViewType.value) params.scope_type = bankViewType.value
    if (bankViewTarget.value && bankViewTarget.value !== 'all') {
      params.scope_id = bankViewTarget.value
    }
    const res = await api.get<{
      data: {
        accounts: BankAccountOverviewRow[]
        balances: BankScopeBalance[]
        total_opening_balance: number
        total_current_balance: number
      }
    }>('/api/finance/bank-accounts/overview', { query: params })
    bankAccounts.value = res.data?.accounts ?? []
    bankBalances.value = res.data?.balances ?? []
    bankTotalOpening.value = res.data?.total_opening_balance ?? 0
    bankTotalCurrent.value = res.data?.total_current_balance ?? 0
  } catch (cause) {
    bankError.value =
      (cause as { message?: string }).message ?? 'Could not load bank accounts'
  } finally {
    bankLoading.value = false
  }
}
function openBankModal(): void {
  bankViewType.value = scopeType.value
  bankViewTarget.value =
    scopeType.value === 'branch' && scopeId.value === 'all'
      ? 'all'
      : scopeId.value &&
          bankViewOptions.value.some(
            (o: { label: string; value: string }) => o.value === scopeId.value,
          )
        ? scopeId.value
        : 'all'
  bankScopeType.value = bankViewType.value
  bankScopeId.value = bankScopeOptions.value[0]?.value ?? ''
  showBankModal.value = true
  void loadBankOverview()
}
function openBranchSettings(): void {
  branchSettingSearch.value = ''
  showBranchSettings.value = true
}
async function addBankAccount(): Promise<void> {
  bankError.value = ''
  if (!bankScopeId.value) {
    bankError.value = 'Choose a branch, zone or area.'
    return
  }
  if (!bankForm.bank_name.trim() || !bankForm.account_name.trim()) {
    bankError.value = 'Enter the bank name and account name.'
    return
  }
  bankSaving.value = true
  try {
    await api.post('/api/finance/bank-accounts', {
      scope_type: bankScopeType.value,
      scope_id: bankScopeId.value,
      bank_name: bankForm.bank_name.trim(),
      account_name: bankForm.account_name.trim(),
      ...(bankForm.account_number.trim()
        ? { account_number: bankForm.account_number.trim() }
        : {}),
      opening_balance: Number(bankForm.opening_balance || 0),
    })
    bankForm.bank_name = ''
    bankForm.account_name = ''
    bankForm.account_number = ''
    bankForm.opening_balance = ''
    await Promise.all([loadBankOverview(), refresh()])
  } catch (cause) {
    bankError.value =
      (cause as { message?: string }).message ?? 'Could not save the bank account'
  } finally {
    bankSaving.value = false
  }
}
async function removeBankAccount(id: string): Promise<void> {
  bankError.value = ''
  try {
    await api.remove(`/api/finance/bank-accounts/${id}`)
    await Promise.all([loadBankOverview(), refresh()])
  } catch (cause) {
    bankError.value =
      (cause as { message?: string }).message ?? 'Could not remove the bank account'
  }
}

async function saveIntervention(branch: string, pays: boolean): Promise<void> {
  formError.value = ''
  savingIntervention.value = true
  savingSettingBranch.value = branch
  try {
    await api.patch('/api/finance/branch-settings', {
      branch,
      pays_intervention: pays,
    })
    await Promise.all([refresh(), refreshSettings()])
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ??
      'Could not update the intervention branch setting'
  } finally {
    savingIntervention.value = false
    savingSettingBranch.value = ''
  }
}
function _toggleSelectedSetting(): void {
  const row = selectedSetting.value
  if (!row) return
  void saveIntervention(row.branch, !row.pays_intervention)
}
</script>

<template>
  <div class="grid gap-4">
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load monthly summaries"
      :description="error.message"
    />
    <UAlert v-if="formError" color="error" variant="subtle" :description="formError" />

    <UCard>
      <div class="flex flex-wrap items-end gap-2">
        <UFormField label="Level">
          <USelect
            v-model="scopeType"
            :items="[
              { label: 'Branch', value: 'branch' },
              { label: 'Zone consolidated', value: 'zone' },
              { label: 'Area consolidated', value: 'area' },
            ]"
            class="w-44"
          />
        </UFormField>
        <UFormField label="Branch / Zone / Area">
          <USelect v-model="scopeId" :items="scopeOptions" class="w-60" />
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
        <UFormField label="Sort">
          <USelect v-model="sortBy" :items="sortOptions" class="w-56" />
        </UFormField>
        <UButton
          label="Refresh"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          @click="refresh()"
        />
        <UButton
          label="Download monthly statement XLSX"
          icon="i-lucide-download"
          :disabled="rows.length === 0"
          @click="downloadWorkbook"
        />
        <UButton
          label="Download monthly summary XLSX"
          icon="i-lucide-table-2"
          color="neutral"
          variant="outline"
          :disabled="rows.length === 0"
          @click="downloadSummaryWorkbook"
        />
        <UButton
          label="Download yearly consolidated summary XLSX"
          icon="i-lucide-calendar-range"
          color="neutral"
          variant="outline"
          :disabled="!year"
          @click="downloadYearlySummaryWorkbook"
        />
        <UButton
          label="Download yearly consolidated statement XLSX"
          icon="i-lucide-landmark"
          color="neutral"
          variant="outline"
          :disabled="!year"
          @click="downloadYearlyStatementWorkbook"
        />
        <UButton
          label="Bank accounts"
          icon="i-lucide-landmark"
          color="neutral"
          variant="outline"
          @click="openBankModal"
        />
        <UButton
          v-if="canManageIntervention"
          label="Branch settings"
          icon="i-lucide-settings-2"
          color="neutral"
          variant="outline"
          @click="openBranchSettings"
        />
      </div>
      <div class="mt-2 flex flex-wrap gap-3 text-xs text-gray-500">
        <span v-if="formulaVersion"
          >Formula: <strong>{{ formulaVersion }}</strong></span
        >
        <span
          >Auto-generated from weekly remittances, other inflows, expenses and transfers —
          no manual statement entry.</span
        >
        <span v-if="months.length > 0"
          >Months: {{ months.map(monthLabel).join(', ') }}</span
        >
      </div>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold">Monthly financial summary</h2>
          <span class="text-xs text-gray-500">{{ sortedRows.length }} row(s)</span>
        </div>
      </template>
      <div v-if="pending" class="flex justify-center py-8">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <EmptyState
        v-else-if="sortedRows.length === 0"
        title="No monthly financial summaries in this filter"
        description="Capture weekly remittances, other inflows or expenses for the selected branch, year and months."
      />
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-2 py-2 font-medium">Period</th>
              <th class="px-2 py-2 font-medium">Scope</th>
              <th class="px-2 py-2 font-medium">Tithes &amp; Offering</th>
              <th class="px-2 py-2 font-medium">Other inflows</th>
              <th class="px-2 py-2 font-medium">Total cash inflow</th>
              <th class="px-2 py-2 font-medium">Expenses</th>
              <th class="px-2 py-2 font-medium">Remittances</th>
              <th class="px-2 py-2 font-medium">Closing bank</th>
              <th class="px-2 py-2 font-medium">Closing cash</th>
              <th class="px-2 py-2 font-medium">Attendance</th>
              <th class="px-2 py-2 font-medium">Weekly remittance</th>
              <th class="px-2 py-2 font-medium">Flags</th>
              <th class="px-2 py-2 font-medium"></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="row in sortedRows"
              :key="rowKey(row)"
              :class="selectedKey === rowKey(row) ? 'bg-gray-50 dark:bg-gray-900/40' : ''"
            >
              <td class="px-2 py-2 font-medium">{{ monthLabel(row.period_month) }}</td>
              <td class="px-2 py-2">
                <span class="font-medium">{{ row.scope_name }}</span>
                <span class="block text-xs text-gray-500">
                  {{
                    row.is_consolidated
                      ? `${row.scope_type} consolidated`
                      : row.scope_type
                  }}
                  <template v-if="row.is_consolidated && row.branch_count">
                    · {{ row.branch_count }} branch(es)
                  </template>
                </span>
              </td>
              <td class="px-2 py-2">
                <span class="block">{{ formatNaira(row.tithes_offerings.total) }}</span>
                <span class="block text-xs text-gray-500">
                  Bank {{ formatNaira(row.tithes_offerings.bank) }} · Cash
                  {{ formatNaira(row.tithes_offerings.cash) }}
                </span>
              </td>
              <td class="px-2 py-2">
                {{
                  formatNaira(
                    Math.max(0, row.totals.total_inflow - row.tithes_offerings.total),
                  )
                }}
              </td>
              <td class="px-2 py-2 font-medium">
                {{ formatNaira(row.totals.total_inflow) }}
              </td>
              <td class="px-2 py-2">{{ formatNaira(row.totals.total_expenditure) }}</td>
              <td class="px-2 py-2">
                <span class="block font-medium">{{
                  formatNaira(overallRemittance(row))
                }}</span>
                <span class="block text-xs text-gray-500">
                  incl. 5% projects {{ formatNaira(row.area_retained) }} · 5% savings
                  {{ formatNaira(row.savings_retained) }}
                </span>
              </td>
              <td class="px-2 py-2">{{ formatNaira(row.totals.closing_bank) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.totals.closing_cash) }}</td>
              <td class="px-2 py-2">
                <span class="block font-medium">{{ row.attendance.total }}</span>
                <UBadge
                  :color="row.attendance.incomplete ? 'warning' : 'success'"
                  variant="subtle"
                  size="xs"
                >
                  {{ row.attendance.incomplete ? 'Incomplete' : 'Complete' }}
                  · {{ row.attendance.weeks_present }}/{{ row.attendance.expected_weeks }}
                  wks
                </UBadge>
              </td>
              <td class="px-2 py-2">
                <UBadge
                  :color="row.remittance.incomplete ? 'warning' : 'success'"
                  variant="subtle"
                  size="xs"
                >
                  {{ row.remittance.confirmed_weeks }}/{{ row.remittance.expected_weeks }}
                  confirmed
                </UBadge>
                <span
                  v-if="row.remittance.missing_weeks.length"
                  class="mt-1 block text-xs text-amber-700"
                >
                  Missing week {{ row.remittance.missing_weeks.join(', ') }}
                </span>
                <span
                  v-if="row.remittance.pending_approval_weeks.length"
                  class="mt-1 block text-xs text-amber-700"
                >
                  Approval pending week
                  {{ row.remittance.pending_approval_weeks.join(', ') }}
                </span>
              </td>
              <td class="px-2 py-2">
                <div class="flex flex-wrap gap-1">
                  <UBadge
                    v-for="flag in row.flags"
                    :key="flag"
                    color="warning"
                    variant="subtle"
                    size="xs"
                  >
                    {{ flagLabel(flag) }}
                  </UBadge>
                  <UBadge
                    v-if="row.flags.length === 0"
                    color="success"
                    variant="subtle"
                    size="xs"
                  >
                    Complete
                  </UBadge>
                </div>
              </td>
              <td class="px-2 py-2 text-right">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  :label="'Details'"
                  @click="openDetails(row)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showBankModal"
      title="Bank accounts"
      :ui="{ content: 'max-w-6xl' }"
    >
      <template #body>
        <div class="grid gap-4">
          <div class="flex flex-wrap items-end gap-2">
            <UFormField label="View level">
              <USelect
                v-model="bankViewType"
                :items="[
                  { label: 'Branch', value: 'branch' },
                  { label: 'Zone', value: 'zone' },
                  { label: 'Area', value: 'area' },
                ]"
                class="w-36"
              />
            </UFormField>
            <UFormField label="Target">
              <USelect v-model="bankViewTarget" :items="bankViewOptions" class="w-60" />
            </UFormField>
            <UButton
              label="Refresh"
              icon="i-lucide-refresh-cw"
              color="neutral"
              variant="outline"
              :loading="bankLoading"
              @click="loadBankOverview"
            />
          </div>

          <div class="grid gap-3 sm:grid-cols-3">
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">Accounts listed</p>
              <p class="font-semibold">{{ bankAccounts.length }}</p>
              <p class="text-xs text-gray-500">
                {{ bankBalances.length }} scope level(s)
              </p>
            </div>
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">
                Configured opening balances
              </p>
              <p class="font-semibold">{{ formatNaira(bankTotalOpening) }}</p>
            </div>
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">
                Current bank balance
              </p>
              <p class="font-semibold">{{ formatNaira(bankTotalCurrent) }}</p>
              <p class="text-xs text-gray-500">
                From the latest recorded monthly summary
              </p>
            </div>
          </div>

          <p v-if="bankError" class="text-sm text-red-600">{{ bankError }}</p>
          <div v-if="bankLoading" class="flex justify-center py-6">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-5 animate-spin text-gray-400"
            />
          </div>
          <div
            v-else-if="bankAccounts.length"
            class="max-h-72 overflow-auto rounded-lg border border-gray-200 dark:border-gray-800"
          >
            <table class="min-w-full text-left text-xs">
              <thead class="sticky top-0 bg-gray-50 dark:bg-gray-900/70">
                <tr class="uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-2 font-medium">Scope</th>
                  <th class="px-2 py-2 font-medium">Bank / account</th>
                  <th class="px-2 py-2 font-medium">Account number</th>
                  <th class="px-2 py-2 text-right font-medium">Opening balance</th>
                  <th class="px-2 py-2 text-right font-medium">Current balance</th>
                  <th class="px-2 py-2 font-medium"></th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="account in bankAccounts" :key="account.id">
                  <td class="px-2 py-2">
                    <span class="font-medium">{{ account.scope_name }}</span>
                    <span class="block text-gray-500">{{ account.scope_type }}</span>
                  </td>
                  <td class="px-2 py-2">
                    <span class="font-medium">{{ account.bank_name }}</span>
                    <span class="block text-gray-500">{{ account.account_name }}</span>
                  </td>
                  <td class="px-2 py-2">{{ account.account_number || '—' }}</td>
                  <td class="px-2 py-2 text-right">
                    {{ formatNaira(account.opening_balance) }}
                  </td>
                  <td class="px-2 py-2 text-right font-medium">
                    {{ formatNaira(account.current_balance) }}
                  </td>
                  <td class="px-2 py-2 text-right">
                    <UButton
                      size="xs"
                      color="error"
                      variant="ghost"
                      icon="i-lucide-trash-2"
                      label="Remove"
                      @click="removeBankAccount(account.id)"
                    />
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <p v-else class="text-xs text-gray-500">
            No bank account configured for this selection.
          </p>

          <UCard>
            <template #header>
              <div>
                <h3 class="text-sm font-semibold">Add a bank account</h3>
                <p class="text-xs text-gray-500">
                  Branch, zone and area bank accounts stay visible here and flow into the
                  monthly statement's Bank accounts section, available funds and current
                  balance.
                </p>
              </div>
            </template>
            <div class="flex flex-wrap items-end gap-2">
              <UFormField label="Scope">
                <USelect
                  v-model="bankScopeType"
                  :items="[
                    { label: 'Branch', value: 'branch' },
                    { label: 'Zone', value: 'zone' },
                    { label: 'Area', value: 'area' },
                  ]"
                  class="w-32"
                />
              </UFormField>
              <UFormField label="Target">
                <USelect v-model="bankScopeId" :items="bankScopeOptions" class="w-56" />
              </UFormField>
              <UFormField label="Bank name">
                <UInput
                  v-model="bankForm.bank_name"
                  class="w-40"
                  placeholder="e.g. GTBank"
                />
              </UFormField>
              <UFormField label="Account name">
                <UInput
                  v-model="bankForm.account_name"
                  class="w-52"
                  placeholder="Branch account name"
                />
              </UFormField>
              <UFormField label="Account number">
                <UInput v-model="bankForm.account_number" class="w-40" />
              </UFormField>
              <UFormField label="Opening balance">
                <UInput
                  v-model="bankForm.opening_balance"
                  type="number"
                  min="0"
                  step="0.01"
                  class="w-36"
                />
              </UFormField>
              <UButton
                label="Add account"
                icon="i-lucide-plus"
                :loading="bankSaving"
                :disabled="!bankScopeId"
                @click="addBankAccount"
              />
            </div>
          </UCard>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="showBranchSettings"
      title="Branch settings"
      :ui="{ content: 'max-w-2xl' }"
    >
      <template #body>
        <div class="grid gap-3">
          <div>
            <h3 class="text-sm font-semibold">Branch intervention-fund setting</h3>
            <p class="text-xs text-gray-500">
              Branches that pay intervention funds have 10% of monthly Tithes &amp;
              Offering auto-added to remittances (currently Olomowewe). Only an area admin
              or area treasurer can change this setting.
            </p>
          </div>
          <UInput
            v-model="branchSettingSearch"
            placeholder="Search branches"
            icon="i-lucide-search"
          />
          <div
            v-if="filteredBranchSettings.length"
            class="max-h-96 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200 text-sm dark:divide-gray-800 dark:border-gray-800"
          >
            <div
              v-for="row in filteredBranchSettings"
              :key="row.branch"
              class="flex items-center justify-between gap-3 px-3 py-2"
            >
              <span class="font-medium">{{ row.branch_name }}</span>
              <label
                class="flex cursor-pointer items-center gap-2 text-xs text-gray-600 dark:text-gray-300"
              >
                <input
                  type="checkbox"
                  class="size-4 accent-primary-600"
                  :checked="row.pays_intervention"
                  :disabled="savingSettingBranch === row.branch"
                  @change="saveIntervention(row.branch, !row.pays_intervention)"
                />
                Pays intervention funds monthly
              </label>
            </div>
          </div>
          <p v-else class="text-xs text-gray-500">No matching branch.</p>
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="showDetail"
      title="Monthly financial summary details"
      :ui="{ content: 'max-w-6xl' }"
    >
      <template #body>
        <div v-if="selected" class="grid gap-4">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-lg font-semibold">
                {{ selected.scope_name }} · {{ monthLabel(selected.period_month) }}
              </h2>
              <p class="text-xs text-gray-500">
                {{
                  selected.is_consolidated ? 'Consolidated summary' : selected.scope_type
                }}
                · formula {{ selected.formula_version }}
              </p>
            </div>
            <UButton
              size="sm"
              color="neutral"
              variant="outline"
              :to="{ path: '/finance', query: { tab: 'expenses' } }"
              label="Expenses &amp; cash controls"
            />
          </div>

          <UAlert
            v-if="
              selected.scope_type === 'branch' &&
              !selected.is_consolidated &&
              !canManageIntervention
            "
            color="info"
            variant="subtle"
            :description="`Intervention fund: ${selected.branch_settings.pays_intervention ? 'enabled' : 'not enabled'} — only an area admin or area treasurer can change this setting.`"
          />

          <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">
                Tithes &amp; Offering (month)
              </p>
              <p class="font-semibold">
                {{ formatNaira(selected.tithes_offerings.total) }}
              </p>
              <p class="text-xs text-gray-500">
                Bank {{ formatNaira(selected.tithes_offerings.bank) }} · Cash
                {{ formatNaira(selected.tithes_offerings.cash) }}
              </p>
            </div>
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">
                Total cash inflow
              </p>
              <p class="font-semibold">{{ formatNaira(selected.totals.total_inflow) }}</p>
              <p class="text-xs text-gray-500">
                Bank {{ formatNaira(selected.totals.bank_inflow) }} · Cash
                {{ formatNaira(selected.totals.cash_inflow) }} · Opening
                {{
                  formatNaira(selected.totals.opening_bank + selected.totals.opening_cash)
                }}
              </p>
            </div>
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">
                WECA 2026 formula
              </p>
              <p class="font-semibold">
                MF: {{ selected.mf === null ? 'Below band' : formatNaira(selected.mf) }}
              </p>
              <p class="text-xs text-gray-500">
                Intervention {{ formatNaira(selected.intervention_due) }} · Faith City
                {{ formatNaira(selected.faith_city) }}
              </p>
              <p class="text-xs text-gray-500">
                5% Area projects {{ formatNaira(selected.area_retained) }} · 5% Savings
                {{ formatNaira(selected.savings_retained) }}
              </p>
            </div>
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">
                Total remittance
              </p>
              <p class="font-semibold">{{ formatNaira(overallRemittance(selected)) }}</p>
              <p class="text-xs text-gray-500">
                Remittances {{ formatNaira(selected.totals.total_remittance) }} · 5%
                projects {{ formatNaira(selected.area_retained) }} · 5% savings
                {{ formatNaira(selected.savings_retained) }} · Faith City
                {{ formatNaira(selected.faith_city) }}
              </p>
            </div>
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">Closing balance</p>
              <p class="font-semibold">
                {{ formatNaira(selected.totals.closing_total) }}
              </p>
              <p class="text-xs text-gray-500">
                Bank {{ formatNaira(selected.totals.closing_bank) }} · Cash
                {{ formatNaira(selected.totals.closing_cash) }}
              </p>
            </div>
            <div
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <p class="text-xs uppercase tracking-wide text-gray-500">
                Attendance (devotional)
              </p>
              <p class="font-semibold">{{ selected.attendance.total }}</p>
              <p class="text-xs text-gray-500">
                {{ selected.attendance.weeks_present }}/{{
                  selected.attendance.expected_weeks
                }}
                weeks present
              </p>
              <p
                v-if="selected.attendance.missing_dates.length"
                class="mt-1 text-xs text-amber-700"
              >
                Missing: {{ selected.attendance.missing_dates.join(', ') }}
              </p>
            </div>
          </div>

          <div
            v-if="selected.weekly_inflows?.length"
            class="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-800"
          >
            <table class="min-w-full text-left text-xs">
              <thead class="bg-gray-50 dark:bg-gray-900/50">
                <tr class="uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-2 font-medium">Cash inflow by week</th>
                  <th class="px-2 py-2 text-right font-medium">Tithes bank</th>
                  <th class="px-2 py-2 text-right font-medium">Tithes cash</th>
                  <th class="px-2 py-2 text-right font-medium">Other bank</th>
                  <th class="px-2 py-2 text-right font-medium">Other cash</th>
                  <th class="px-2 py-2 text-right font-medium">Week total</th>
                  <th class="px-2 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="week in selected.weekly_inflows" :key="week.week_no">
                  <td class="px-2 py-2 font-medium">
                    Week {{ week.week_no }} · {{ week.week_date }}
                  </td>
                  <td class="px-2 py-2 text-right">{{ formatNaira(week.bank) }}</td>
                  <td class="px-2 py-2 text-right">{{ formatNaira(week.cash) }}</td>
                  <td class="px-2 py-2 text-right">{{ formatNaira(week.other_bank) }}</td>
                  <td class="px-2 py-2 text-right">{{ formatNaira(week.other_cash) }}</td>
                  <td class="px-2 py-2 text-right font-semibold">
                    {{ formatNaira(week.total) }}
                  </td>
                  <td class="px-2 py-2">
                    <span v-if="week.no_entry" class="text-gray-500">No entry</span>
                    <span v-else>{{ week.status }}</span>
                  </td>
                </tr>
                <tr class="bg-gray-50 font-semibold dark:bg-gray-900/50">
                  <td class="px-2 py-2">Total cash inflow</td>
                  <td class="px-2 py-2 text-right">
                    {{ formatNaira(selectedWeeklyTotals.bank) }}
                  </td>
                  <td class="px-2 py-2 text-right">
                    {{ formatNaira(selectedWeeklyTotals.cash) }}
                  </td>
                  <td class="px-2 py-2 text-right">
                    {{ formatNaira(selectedWeeklyTotals.otherBank) }}
                  </td>
                  <td class="px-2 py-2 text-right">
                    {{ formatNaira(selectedWeeklyTotals.otherCash) }}
                  </td>
                  <td class="px-2 py-2 text-right">
                    {{ formatNaira(selectedWeeklyTotals.total) }}
                  </td>
                  <td class="px-2 py-2"></td>
                </tr>
              </tbody>
            </table>
          </div>

          <div
            v-if="selected.bank_accounts?.length"
            class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
          >
            <p class="text-xs uppercase tracking-wide text-gray-500">
              Configured bank accounts
            </p>
            <ul class="mt-1 grid gap-1 sm:grid-cols-2">
              <li
                v-for="account in selected.bank_accounts"
                :key="`${account.bank_name}-${account.account_name}`"
              >
                <span class="font-medium">{{ account.bank_name }}</span> ·
                {{ account.account_name }}
                <span v-if="account.account_number" class="text-gray-500">
                  ({{ account.account_number }})</span
                >
                <span class="block text-xs text-gray-500">
                  Opening balance
                  {{ formatNaira(Number(account.opening_balance ?? 0)) }}
                </span>
              </li>
            </ul>
          </div>

          <div class="grid gap-3 lg:grid-cols-2">
            <UCard v-for="group in detailSections" :key="group.section">
              <template #header>
                <h3 class="text-sm font-semibold">{{ group.label }}</h3>
              </template>
              <div class="overflow-x-auto">
                <table class="min-w-full text-left text-xs">
                  <thead>
                    <tr class="uppercase tracking-wide text-gray-500">
                      <th class="px-1 py-1 font-medium">Code / Description</th>
                      <th class="px-1 py-1 text-right font-medium">Bank</th>
                      <th class="px-1 py-1 text-right font-medium">Cash</th>
                      <th class="px-1 py-1 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                    <tr
                      v-for="line in group.lines"
                      :key="`${line.account_id ?? line.name}-${line.name}`"
                    >
                      <td class="px-1 py-1">
                        <span class="font-medium">{{ line.name }}</span>
                        <span class="block text-gray-500">{{
                          line.sage_code || line.qb_code || ''
                        }}</span>
                      </td>
                      <td class="px-1 py-1 text-right">
                        {{ formatSignedNaira(line.bank) }}
                      </td>
                      <td class="px-1 py-1 text-right">
                        {{ formatSignedNaira(line.cash) }}
                      </td>
                      <td class="px-1 py-1 text-right font-medium">
                        {{ formatNaira(line.total) }}
                      </td>
                    </tr>
                    <template v-if="group.section === 'remittance'">
                      <tr
                        v-for="line in selectedRemittanceExtras"
                        :key="`extra-${line.name}`"
                        class="bg-gray-50/60 dark:bg-gray-900/30"
                      >
                        <td class="px-1 py-1 font-medium">{{ line.name }}</td>
                        <td class="px-1 py-1 text-right">{{ formatNaira(0) }}</td>
                        <td class="px-1 py-1 text-right">{{ formatNaira(0) }}</td>
                        <td class="px-1 py-1 text-right font-medium">
                          {{ formatNaira(line.total) }}
                        </td>
                      </tr>
                    </template>
                  </tbody>
                  <tfoot v-if="group.section === 'remittance'">
                    <tr
                      class="border-t border-gray-200 font-semibold dark:border-gray-700"
                    >
                      <td class="px-1 py-2" colspan="3">Total remittance</td>
                      <td class="px-1 py-2 text-right">
                        {{ formatNaira(overallRemittance(selected)) }}
                      </td>
                    </tr>
                  </tfoot>
                  <tfoot v-else-if="group.section === 'income'">
                    <tr
                      class="border-t border-gray-200 font-semibold dark:border-gray-700"
                    >
                      <td class="px-1 py-2" colspan="3">Total cash inflow</td>
                      <td class="px-1 py-2 text-right">
                        {{ formatNaira(selected.totals.total_inflow) }}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </UCard>
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>
