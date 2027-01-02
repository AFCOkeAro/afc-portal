<script setup lang="ts">
import {
  dateToMonthInput,
  formatNaira,
  formatSignedNaira,
  monthInputToDate,
} from '~/utils/finance-real'

interface WeeklyInflow {
  id?: string
  account: string
  bank_amount?: string | number | null
  cash_amount?: string | number | null
  note?: string | null
}

interface WeeklyInflowForm {
  account: string
  bank_amount: string
  cash_amount: string
  note: string
}

interface ChartAccountRow {
  id: string
  sage_code: string | null
  qb_code: string | null
  name: string
  section: string
  scope_level: string
  active: boolean
}

interface WeeklyRow {
  id: string
  branch: string
  branch_name: string | null
  period_month: string
  week_no: number
  week_date: string | null
  bank_amount: string | null
  cash_amount: string | null
  tithes_offerings: string | null
  no_entry: boolean
  late_approval_required: boolean
  approval_status: 'not_required' | 'pending' | 'approved' | 'rejected'
  late_reason?: string | null
  approved_by?: string | null
  approved_at?: string | null
  inflows?: WeeklyInflow[]
  notes: string | null
  status: 'draft' | 'submitted' | 'confirmed'
}

interface WeeklySummaryRow {
  period_month: string
  bank_total: number
  cash_total: number
  income: number
  mf: number | null
  area_retained: number
  savings_retained: number
  intervention: number
  faith_city: number
  total_due: number
  paid_total: number
  remittance_paid: number
  balance_due: number
  entries: number
  formula_version: string
}

interface SubmissionWeek {
  week_no: number
  week_date: string
  state: string
  status: string
  approval_status: string
  no_entry: boolean
  row_id: string | null
}

interface SubmissionBranch {
  branch: string
  branch_name: string
  zone_name: string | null
  weeks: SubmissionWeek[]
  pending_weeks: number
}

interface SubmissionChart {
  period_month: string
  weeks: Array<{ week_no: number; week_date: string }>
  branches: SubmissionBranch[]
  pending_branches: number
}

interface WeeklyMeta {
  total: number
  page: number
  limit: number
  amounts_visible: boolean
  formula: { version: string; effective_from: string } | null
  summary: WeeklySummaryRow[]
  submission_chart: SubmissionChart | null
}

const api = useApi()
const route = useRoute()
const now = new Date()
const { branchOptions } = useBranchOptions({ finance: true })

const year = ref(Number(route.query.year) || now.getFullYear())
const month = ref(typeof route.query.month === 'string' ? route.query.month : '')
const branch = ref(typeof route.query.branch === 'string' ? route.query.branch : 'all')
const status = ref('all')

const branchFilterOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...branchOptions.value,
])
const statusOptions = [
  { label: 'All statuses', value: 'all' },
  { label: 'Draft', value: 'draft' },
  { label: 'Submitted', value: 'submitted' },
  { label: 'Confirmed', value: 'confirmed' },
]

const query = computed(() => ({
  year: String(year.value),
  ...(month.value ? { month: month.value } : {}),
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
  ...(status.value !== 'all' ? { status: status.value } : {}),
  limit: 100,
}))

const { data: chartData } = await useAsyncData('finance-real-weekly-chart', () =>
  api.get<{ data: ChartAccountRow[] }>('/api/finance/chart', {
    query: { active: 'active' },
  }),
)
const branchChartAccounts = computed<ChartAccountRow[]>(() =>
  ((chartData.value?.data as ChartAccountRow[] | undefined) ?? []).filter(
    (account: ChartAccountRow) =>
      account.scope_level === 'branch' || account.scope_level === 'both',
  ),
)
const inflowAccountOptions = computed(() =>
  branchChartAccounts.value
    .filter(
      (account: ChartAccountRow) =>
        account.section === 'income' &&
        !account.name.toLowerCase().includes('tithes & offering') &&
        !account.name.toLowerCase().includes('bank withdrawal') &&
        !account.name.toLowerCase().includes('cash lodgement'),
    )
    .map((account: ChartAccountRow) => {
      const code = account.sage_code || account.qb_code || ''
      const name =
        account.sage_code === '700101-BR' && String(account.qb_code ?? '') === '2011043'
          ? 'Igbesa Contribution / Faith City Project'
          : account.name
      return {
        label: `${code ? `${code} · ` : ''}${name}`,
        value: account.id,
      }
    }),
)

const paymentAccountOptions = computed(() => inflowAccountOptions.value)

const { data, pending, error, refresh } = await useAsyncData(
  'finance-real-weekly',
  () =>
    api.get<{ data: WeeklyRow[]; meta: WeeklyMeta }>('/api/finance/weekly-remittances', {
      query: query.value,
    }),
  { watch: [query] },
)

const rows = computed<WeeklyRow[]>(() => (data.value?.data as WeeklyRow[]) ?? [])
const summary = computed<WeeklySummaryRow[]>(
  () => (data.value?.meta?.summary as WeeklySummaryRow[]) ?? [],
)
const amountsVisible = computed(() => data.value?.meta?.amounts_visible !== false)
const formulaVersion = computed(() => data.value?.meta?.formula?.version ?? null)

const showForm = ref(false)
const editingId = ref('')
const saving = ref(false)
const actingKey = ref<string | null>(null)
const formError = ref('')
const form = reactive({
  branch: '',
  period_month: '',
  week_no: 1,
  week_date: '',
  bank_amount: '',
  cash_amount: '',
  no_entry: false,
  notes: '',
  inflows: [] as WeeklyInflowForm[],
})

const todayIso = new Date().toISOString().slice(0, 10)
const formWeekOptions = computed(() =>
  Array.from({ length: weeksInMonth(form.period_month) }, (_, index) => ({
    label: `Week ${index + 1}`,
    value: index + 1,
  })),
)

function sundayForMonth(monthValue: string, weekNo: number): string {
  if (!/^\d{4}-\d{2}$/.test(monthValue)) return ''
  const [yearNo, monthNo] = monthValue.split('-').map(Number)
  const first = new Date(Date.UTC(yearNo!, monthNo! - 1, 1))
  const offset = (7 - first.getUTCDay()) % 7
  const date = new Date(
    Date.UTC(yearNo!, monthNo! - 1, 1 + offset + (Math.max(1, weekNo) - 1) * 7),
  )
  return date.toISOString().slice(0, 10)
}

function weeksInMonth(monthValue: string): number {
  if (!/^\d{4}-\d{2}$/.test(monthValue)) return 5
  const [yearNo, monthNo] = monthValue.split('-').map(Number)
  const days = new Date(Date.UTC(yearNo!, monthNo!, 0)).getUTCDate()
  let count = 0
  for (let day = 1; day <= days; day += 1) {
    if (new Date(Date.UTC(yearNo!, monthNo! - 1, day)).getUTCDay() === 0) count += 1
  }
  return count || 4
}

function rowBank(row: WeeklyRow): number {
  return Number(row.bank_amount ?? row.tithes_offerings ?? 0)
}
function rowCash(row: WeeklyRow): number {
  return Number(row.cash_amount ?? 0)
}
function rowTotal(row: WeeklyRow): number {
  return row.no_entry ? 0 : rowBank(row) + rowCash(row)
}
function inflowTotal(row: WeeklyRow): number {
  return (row.inflows ?? []).reduce(
    (total, inflow) =>
      total + Number(inflow.bank_amount ?? 0) + Number(inflow.cash_amount ?? 0),
    0,
  )
}
function approvalLabel(row: WeeklyRow): string {
  if (row.approval_status === 'pending') return 'Late — zone approval pending'
  if (row.approval_status === 'approved') return 'Late — approved'
  if (row.approval_status === 'rejected') return 'Late — rejected'
  return ''
}
function formatDate(value: string | null | undefined): string {
  return value ? value.slice(0, 10) : '—'
}

function openCreate(): void {
  editingId.value = ''
  formError.value = ''
  const defaultBranch =
    branch.value !== 'all' ? branch.value : (branchOptions.value[0]?.value ?? '')
  const defaultMonth =
    month.value || `${year.value}-${String(now.getMonth() + 1).padStart(2, '0')}`
  const existingWeeks = new Set(
    rows.value
      .filter(
        (r: WeeklyRow) =>
          r.period_month.slice(0, 7) === defaultMonth && r.branch === defaultBranch,
      )
      .map((r: WeeklyRow) => r.week_no),
  )
  let nextWeek = 1
  const weekCount = weeksInMonth(defaultMonth)
  const isCurrentMonth = defaultMonth === todayIso.slice(0, 7)
  if (isCurrentMonth) {
    const dueWeeks: number[] = []
    for (let weekNo = 1; weekNo <= weekCount; weekNo += 1) {
      const weekDate = sundayForMonth(defaultMonth, weekNo)
      if (weekDate && weekDate <= todayIso) dueWeeks.push(weekNo)
    }
    nextWeek =
      dueWeeks.find((weekNo) => !existingWeeks.has(weekNo)) ??
      dueWeeks[dueWeeks.length - 1] ??
      1
  } else {
    for (let weekNo = 1; weekNo <= weekCount; weekNo += 1) {
      if (!existingWeeks.has(weekNo)) {
        nextWeek = weekNo
        break
      }
    }
  }
  Object.assign(form, {
    branch: defaultBranch,
    period_month: defaultMonth,
    week_no: nextWeek,
    week_date: sundayForMonth(defaultMonth, nextWeek),
    bank_amount: '',
    cash_amount: '',
    no_entry: false,
    notes: '',
    inflows: [] as WeeklyInflowForm[],
  })
  showForm.value = true
}

function openEdit(row: WeeklyRow): void {
  editingId.value = row.id
  formError.value = ''
  Object.assign(form, {
    branch: row.branch,
    period_month: dateToMonthInput(row.period_month),
    week_no: row.week_no,
    week_date:
      row.week_date?.slice(0, 10) ??
      sundayForMonth(dateToMonthInput(row.period_month), row.week_no),
    bank_amount: row.bank_amount ?? row.tithes_offerings ?? '',
    cash_amount: row.cash_amount ?? '',
    no_entry: row.no_entry === true,
    notes: row.notes ?? '',
    inflows: (row.inflows ?? []).map((inflow: WeeklyInflow) => ({
      account: inflow.account,
      bank_amount: String(inflow.bank_amount ?? ''),
      cash_amount: String(inflow.cash_amount ?? ''),
      note: inflow.note ?? '',
    })),
  })
  showForm.value = true
}

function addDaysIso(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00`)
  if (Number.isNaN(date.getTime())) return iso
  date.setDate(date.getDate() + days)
  return date.toISOString().slice(0, 10)
}

function duplicateNextWeek(row: WeeklyRow): void {
  const baseDate =
    row.week_date?.slice(0, 10) ||
    sundayForMonth(dateToMonthInput(row.period_month), row.week_no)
  const nextDate = addDaysIso(baseDate, 7)
  const nextMonth = nextDate.slice(0, 7)
  const nextWeek = Math.min(
    weeksInMonth(nextMonth),
    Math.max(1, Math.floor((Number(nextDate.slice(8, 10)) - 1) / 7) + 1),
  )
  editingId.value = ''
  formError.value = ''
  Object.assign(form, {
    branch: row.branch,
    period_month: nextMonth,
    week_no: nextWeek,
    week_date: nextDate,
    bank_amount: row.bank_amount ?? row.tithes_offerings ?? '',
    cash_amount: row.cash_amount ?? '',
    no_entry: row.no_entry === true,
    notes: row.notes ?? '',
    inflows: (row.inflows ?? []).map((inflow: WeeklyInflow) => ({
      account: inflow.account,
      bank_amount: String(inflow.bank_amount ?? ''),
      cash_amount: String(inflow.cash_amount ?? ''),
      note: inflow.note ?? '',
    })),
  })
  showForm.value = true
}

function syncWeekDate(): void {
  if (!form.period_month) return
  const count = weeksInMonth(form.period_month)
  if (Number(form.week_no) > count) form.week_no = count
  form.week_date = sundayForMonth(form.period_month, Number(form.week_no) || 1)
}
function syncWeekNoFromDate(): void {
  if (!form.week_date || !form.period_month) return
  if (form.week_date.slice(0, 7) === form.period_month) {
    const day = Number(form.week_date.slice(8, 10))
    form.week_no = Math.min(
      weeksInMonth(form.period_month),
      Math.max(1, Math.floor((day - 1) / 7) + 1),
    )
  }
}
function addInflow(): void {
  form.inflows.push({ account: '', bank_amount: '', cash_amount: '', note: '' })
}
function removeInflow(index: number): void {
  form.inflows.splice(index, 1)
}
const formOtherInflowsTotal = computed(() =>
  form.inflows.reduce(
    (total: number, inflow: WeeklyInflowForm) =>
      total + Number(inflow.bank_amount || 0) + Number(inflow.cash_amount || 0),
    0,
  ),
)
async function save(): Promise<void> {
  formError.value = ''
  if (!form.branch) {
    formError.value = 'Choose a branch.'
    return
  }
  if (!form.period_month) {
    formError.value = 'Choose the month.'
    return
  }
  if (!form.week_date) form.week_date = sundayForMonth(form.period_month, form.week_no)
  if (form.week_date > todayIso) {
    formError.value = 'Income cannot be posted to a future date.'
    return
  }
  if (
    form.no_entry &&
    (Number(form.bank_amount || 0) > 0 || Number(form.cash_amount || 0) > 0)
  ) {
    formError.value =
      'A no-entry week cannot carry Tithes & Offering amounts — clear them first.'
    return
  }
  saving.value = true
  const payload = {
    branch: form.branch,
    period_month: monthInputToDate(form.period_month),
    week_no: Number(form.week_no) || 1,
    week_date: form.week_date,
    bank_amount: form.no_entry ? '0' : String(form.bank_amount || '0'),
    cash_amount: form.no_entry ? '0' : String(form.cash_amount || '0'),
    no_entry: form.no_entry,
    inflows: form.inflows
      .filter((inflow: WeeklyInflowForm) => inflow.account)
      .map((inflow: WeeklyInflowForm) => ({
        account: inflow.account,
        bank_amount: String(inflow.bank_amount || '0'),
        cash_amount: String(inflow.cash_amount || '0'),
        ...(inflow.note ? { note: inflow.note } : {}),
      })),
    ...(form.notes ? { notes: form.notes } : {}),
  }
  try {
    if (editingId.value) {
      await api.patch(`/api/finance/weekly-remittances/${editingId.value}`, payload)
    } else {
      await api.post('/api/finance/weekly-remittances', payload)
    }
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not save the weekly remittance.'
  } finally {
    saving.value = false
  }
}

async function advance(row: WeeklyRow, next: 'submitted' | 'confirmed'): Promise<void> {
  if (actingKey.value) return
  actingKey.value = `status:${row.id}:${next}`
  formError.value = ''
  try {
    await api.patch(`/api/finance/weekly-remittances/${row.id}`, { status: next })
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not update the remittance status.'
  } finally {
    actingKey.value = null
  }
}
async function decideApproval(
  row: WeeklyRow,
  approval: 'approved' | 'rejected',
): Promise<void> {
  if (actingKey.value) return
  actingKey.value = `approval:${row.id}:${approval}`
  formError.value = ''
  try {
    await api.patch(`/api/finance/weekly-remittances/${row.id}/approval`, {
      approval_status: approval,
    })
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not update late approval.'
  } finally {
    actingKey.value = null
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
      description="Weekly amounts and the WECA computation are shown only to finance roles."
    />
    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load weekly remittances"
      :description="error.message"
    />
    <UAlert v-if="formError" color="error" variant="subtle" :description="formError" />

    <UCard>
      <div class="flex flex-wrap items-end gap-2">
        <UFormField label="Year">
          <UInput
            v-model.number="year"
            type="number"
            min="2000"
            max="2100"
            class="w-28"
          />
        </UFormField>
        <UFormField label="Month">
          <UInput v-model="month" type="month" aria-label="Filter by month" />
        </UFormField>
        <UFormField label="Branch">
          <EntitySelect
            v-model="branch"
            :items="branchFilterOptions"
            class="w-56"
            aria-label="Filter by branch"
          />
        </UFormField>
        <UFormField label="Status">
          <USelect v-model="status" :items="statusOptions" class="w-36" />
        </UFormField>
        <UButton
          label="Refresh"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          @click="refresh()"
        />
        <UButton label="New week" icon="i-lucide-plus" @click="openCreate" />
      </div>
      <div class="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-500">
        <span v-if="formulaVersion"
          >Formula: <strong>{{ formulaVersion }}</strong></span
        >
        <span
          >Thresholds apply to the month total, not a single week. Bank + cash are summed
          per week and weeks sum into the month.</span
        >
        <span
          >Each week is confirmed separately; confirming a week locks it. The month
          summary sums the month's Sunday weeks.</span
        >
        <span
          >Date defaults to the Sunday of the recorded week; future dates are
          blocked.</span
        >
        <span
          >Delayed past-week lodging needs zone approval after week end. Mark a week “No
          entry” when there is no Tithes &amp; Offering.</span
        >
        <span
          >Saving a Daily Cash Worksheet auto-fills that week's remittance and other
          inflows; weeks follow the number of Sundays in the month.</span
        >
      </div>
    </UCard>

    <UCard v-if="summary.length > 0">
      <template #header>
        <h2 class="font-semibold">Monthly WECA position (2026 formula)</h2>
      </template>
      <div class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-2 py-2 font-medium">Month</th>
              <th class="px-2 py-2 font-medium">Bank total</th>
              <th class="px-2 py-2 font-medium">Cash total</th>
              <th class="px-2 py-2 font-medium">Income total</th>
              <th class="px-2 py-2 font-medium">Missionary Funds</th>
              <th class="px-2 py-2 font-medium">Intervention</th>
              <th class="px-2 py-2 font-medium">Faith City</th>
              <th class="px-2 py-2 font-medium">Total due</th>
              <th class="px-2 py-2 font-medium">Remitted</th>
              <th class="px-2 py-2 font-medium">Balance</th>
              <th class="px-2 py-2 font-medium">Area 5%</th>
              <th class="px-2 py-2 font-medium">Savings 5%</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in summary" :key="row.period_month">
              <td class="px-2 py-2 font-medium">{{ row.period_month }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.bank_total) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.cash_total) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.income) }}</td>
              <td class="px-2 py-2">
                {{ row.mf === null ? 'Below band' : formatNaira(row.mf) }}
              </td>
              <td class="px-2 py-2">{{ formatNaira(row.intervention) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.faith_city) }}</td>
              <td class="px-2 py-2 font-semibold">{{ formatNaira(row.total_due) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.remittance_paid) }}</td>
              <td class="px-2 py-2">{{ formatSignedNaira(row.balance_due) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.area_retained) }}</td>
              <td class="px-2 py-2">{{ formatNaira(row.savings_retained) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold">Weekly remittances</h2>
          <span class="text-xs text-gray-500">{{ rows.length }} row(s)</span>
        </div>
      </template>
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
        v-else-if="rows.length === 0"
        title="No weekly remittances in these filters"
        description="Capture the first week for the selected branch and month."
      />
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-2 py-2 font-medium">Month / week</th>
              <th class="px-2 py-2 font-medium">Week date</th>
              <th class="px-2 py-2 font-medium">Branch</th>
              <th class="px-2 py-2 font-medium">Bank</th>
              <th class="px-2 py-2 font-medium">Cash</th>
              <th class="px-2 py-2 font-medium">Week total</th>
              <th class="px-2 py-2 font-medium">Other inflows</th>
              <th class="px-2 py-2 font-medium">Status</th>
              <th class="px-2 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in rows" :key="row.id">
              <td class="px-2 py-2">
                {{ dateToMonthInput(row.period_month) }} · Week {{ row.week_no }}
                <UBadge v-if="row.no_entry" color="neutral" variant="subtle" size="xs"
                  >No entry</UBadge
                >
              </td>
              <td class="px-2 py-2">{{ formatDate(row.week_date) }}</td>
              <td class="px-2 py-2">{{ row.branch_name || '—' }}</td>
              <td class="px-2 py-2">
                {{ row.bank_amount === null ? 'Restricted' : formatNaira(rowBank(row)) }}
              </td>
              <td class="px-2 py-2">
                {{ row.cash_amount === null ? 'Restricted' : formatNaira(rowCash(row)) }}
              </td>
              <td class="px-2 py-2 font-medium">
                {{ row.bank_amount === null ? 'Restricted' : formatNaira(rowTotal(row)) }}
              </td>
              <td class="px-2 py-2">
                {{ amountsVisible ? formatNaira(inflowTotal(row)) : 'Restricted' }}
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
                  <UBadge
                    v-if="row.approval_status === 'pending'"
                    color="warning"
                    variant="subtle"
                  >
                    {{ approvalLabel(row) }}
                  </UBadge>
                  <UBadge
                    v-else-if="row.approval_status === 'approved'"
                    color="success"
                    variant="subtle"
                  >
                    {{ approvalLabel(row) }}
                  </UBadge>
                  <UBadge
                    v-else-if="row.approval_status === 'rejected'"
                    color="error"
                    variant="subtle"
                  >
                    {{ approvalLabel(row) }}
                  </UBadge>
                </div>
              </td>
              <td class="px-2 py-2">
                <div class="flex flex-wrap gap-1">
                  <UButton
                    v-if="row.status !== 'confirmed'"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="openEdit(row)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-copy"
                    label="Duplicate next week"
                    @click="duplicateNextWeek(row)"
                  />
                  <UButton
                    v-if="row.status === 'draft'"
                    size="xs"
                    color="warning"
                    variant="outline"
                    label="Submit week"
                    :loading="actingKey === `status:${row.id}:submitted`"
                    :disabled="actingKey !== null"
                    @click="advance(row, 'submitted')"
                  />
                  <UButton
                    v-if="row.status === 'submitted'"
                    size="xs"
                    color="success"
                    variant="outline"
                    label="Confirm week"
                    :loading="actingKey === `status:${row.id}:confirmed`"
                    :disabled="actingKey !== null"
                    @click="advance(row, 'confirmed')"
                  />
                  <template v-if="row.approval_status === 'pending'">
                    <UButton
                      size="xs"
                      color="success"
                      variant="outline"
                      label="Approve late"
                      :loading="actingKey === `approval:${row.id}:approved`"
                      :disabled="actingKey !== null"
                      @click="decideApproval(row, 'approved')"
                    />
                    <UButton
                      size="xs"
                      color="error"
                      variant="ghost"
                      label="Reject"
                      :loading="actingKey === `approval:${row.id}:rejected`"
                      :disabled="actingKey !== null"
                      @click="decideApproval(row, 'rejected')"
                    />
                  </template>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showForm"
      :title="editingId ? 'Edit weekly remittance' : 'Capture weekly remittance'"
      :dismissible="false"
      :ui="{ content: 'max-w-4xl' }"
    >
      <template #body>
        <UAlert
          v-if="formError"
          class="mb-3"
          color="error"
          variant="subtle"
          :description="formError"
        />
        <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <UFormField label="Branch" required>
            <EntitySelect
              v-model="form.branch"
              :items="branchOptions"
              class="w-full"
              placeholder="Choose branch"
            />
          </UFormField>
          <UFormField label="Month" required>
            <UInput
              v-model="form.period_month"
              type="month"
              class="w-full"
              @change="syncWeekDate"
            />
          </UFormField>
          <UFormField label="Week number" required>
            <USelect
              v-model="form.week_no"
              :items="formWeekOptions"
              class="w-full"
              @update:model-value="syncWeekDate"
            />
          </UFormField>
          <UFormField label="Week date (Sunday default)">
            <UInput
              v-model="form.week_date"
              type="date"
              :max="todayIso"
              class="w-full"
              @change="syncWeekNoFromDate"
            />
          </UFormField>
          <UFormField label="Bank amount">
            <UInput
              v-model="form.bank_amount"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
              :disabled="form.no_entry"
            />
          </UFormField>
          <UFormField label="Cash amount">
            <UInput
              v-model="form.cash_amount"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
              :disabled="form.no_entry"
            />
          </UFormField>
          <UFormField label="Week total">
            <UInput
              :model-value="
                form.no_entry
                  ? formatNaira(0)
                  : formatNaira(
                      Number(form.bank_amount || 0) + Number(form.cash_amount || 0),
                    )
              "
              disabled
              class="w-full"
            />
          </UFormField>
          <UFormField label="No-entry week" class="sm:col-span-2">
            <label
              class="flex cursor-pointer items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
            >
              <input
                v-model="form.no_entry"
                type="checkbox"
                class="size-4 accent-primary-600"
              />
              No Tithes &amp; Offering this week (still reports as a week)
            </label>
          </UFormField>
          <UFormField label="Notes" class="sm:col-span-2 lg:col-span-3">
            <UInput v-model="form.notes" class="w-full" />
          </UFormField>
        </div>

        <div class="mt-4">
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold">Other cash inflows</h3>
              <p class="text-xs text-gray-500">
                Choose available chart codes besides Tithes &amp; Offering; bank and cash
                sum into the monthly statement and summary.
              </p>
            </div>
            <UButton
              size="xs"
              variant="outline"
              icon="i-lucide-plus"
              label="Add other inflow"
              @click="addInflow"
            />
          </div>
          <p v-if="form.inflows.length === 0" class="text-xs text-gray-500">
            No other cash inflows recorded for this week. Total other inflows:
            {{ formatNaira(formOtherInflowsTotal) }}
          </p>
          <div
            v-for="(inflow, index) in form.inflows"
            :key="index"
            class="mb-3 grid gap-2 rounded-lg border border-gray-200 p-2 sm:grid-cols-5 dark:border-gray-800"
          >
            <UFormField label="Chart account" class="sm:col-span-2">
              <USelect
                v-model="inflow.account"
                :items="paymentAccountOptions"
                placeholder="Choose income code…"
                class="w-full"
                aria-label="Other inflow chart account"
              />
            </UFormField>
            <UFormField label="Bank">
              <UInput
                v-model="inflow.bank_amount"
                type="number"
                min="0"
                step="0.01"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Cash">
              <UInput
                v-model="inflow.cash_amount"
                type="number"
                min="0"
                step="0.01"
                class="w-full"
              />
            </UFormField>
            <div class="flex items-end">
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                label="Remove"
                @click="removeInflow(index)"
              />
            </div>
            <UFormField label="Note" class="sm:col-span-5">
              <UInput v-model="inflow.note" class="w-full" />
            </UFormField>
          </div>
          <p class="text-xs text-gray-500">
            Other inflows total: <strong>{{ formatNaira(formOtherInflowsTotal) }}</strong>
          </p>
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
          <UButton label="Save week" :loading="saving" @click="save" />
        </div>
      </template>
    </UModal>
  </div>
</template>
