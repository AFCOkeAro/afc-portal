<script setup lang="ts">
import {
  dateToMonthInput,
  formatNaira,
  formatSignedNaira,
  monthInputToDate,
} from '~/utils/finance-real'

interface WeeklyPayment {
  type: string
  account?: string | null
  amount: string
  teller?: string | null
  bank?: string | null
  paid_on?: string | null
  note?: string | null
}

interface WeeklyPaymentForm {
  account: string
  type: string
  amount: string
  teller: string
  bank: string
  paid_on: string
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
  payments: WeeklyPayment[]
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

interface WeeklyMeta {
  total: number
  page: number
  limit: number
  amounts_visible: boolean
  formula: { version: string; effective_from: string } | null
  summary: WeeklySummaryRow[]
}

const api = useApi()
const route = useRoute()
const now = new Date()
const { branchOptions } = useBranchOptions()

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
  ((chartData.value?.data ?? []) as ChartAccountRow[]).filter(
    (account: ChartAccountRow) =>
      account.scope_level === 'branch' || account.scope_level === 'both',
  ),
)
const paymentAccountOptions = computed(() => [
  ...branchChartAccounts.value.map((account: ChartAccountRow) => {
    const code = [account.sage_code, account.qb_code].filter(Boolean).join(' / ')
    return {
      label: `${code ? `${code} · ` : ''}${account.name}`,
      value: account.id,
    }
  }),
  {
    label: 'Manual · Faith City Project (2026 formula input — no chart code)',
    value: 'manual:faith_city',
  },
])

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
const formError = ref('')
const form = reactive({
  branch: '',
  period_month: '',
  week_no: 1,
  week_date: '',
  bank_amount: '',
  cash_amount: '',
  notes: '',
  payments: [] as WeeklyPaymentForm[],
})

function paymentAccountValue(payment: WeeklyPayment): string {
  if (payment.account) return payment.account
  if (payment.type === 'faith_city') return 'manual:faith_city'
  const namePart: Record<string, string> = {
    mf: 'missionary',
    intervention: 'intervention',
    area: 'joint activities',
    savings: 'savings',
    project: 'project',
  }
  const needle = namePart[payment.type]
  if (needle) {
    const match = branchChartAccounts.value.find((account: ChartAccountRow) =>
      account.name.toLowerCase().includes(needle),
    )
    if (match) return match.id
  }
  return 'manual:faith_city'
}

function paymentTypeForAccount(accountId: string): string {
  if (accountId.startsWith('manual:')) return accountId.slice('manual:'.length) || 'other'
  const account = branchChartAccounts.value.find(
    (row: ChartAccountRow) => row.id === accountId,
  )
  const name = (account?.name ?? '').toLowerCase()
  if (name.includes('intervention')) return 'intervention'
  if (name.includes('missionary')) return 'mf'
  if (name.includes('joint activities')) return 'area'
  if (name.includes('savings')) return 'savings'
  if (name.includes('project')) return 'project'
  return 'other'
}

function rowBank(row: WeeklyRow): number {
  return Number(row.bank_amount ?? row.tithes_offerings ?? 0)
}
function rowCash(row: WeeklyRow): number {
  return Number(row.cash_amount ?? 0)
}
function rowTotal(row: WeeklyRow): number {
  return rowBank(row) + rowCash(row)
}

function openCreate(): void {
  editingId.value = ''
  formError.value = ''
  const defaultBranch =
    branch.value !== 'all' ? branch.value : (branchOptions.value[0]?.value ?? '')
  const defaultMonth =
    month.value || `${year.value}-${String(now.getMonth() + 1).padStart(2, '0')}`
  Object.assign(form, {
    branch: defaultBranch,
    period_month: defaultMonth,
    week_no: rows.value.length
      ? Math.min(
          5,
          new Set(
            rows.value
              .filter(
                (r: WeeklyRow) =>
                  r.period_month.slice(0, 7) === defaultMonth &&
                  r.branch === defaultBranch,
              )
              .map((r: WeeklyRow) => r.week_no),
          ).size + 1,
        )
      : 1,
    week_date: '',
    tithes_offerings: '',
    notes: '',
    payments: [] as WeeklyPayment[],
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
    week_date: row.week_date ?? '',
    bank_amount: row.bank_amount ?? row.tithes_offerings ?? '',
    cash_amount: row.cash_amount ?? '',
    notes: row.notes ?? '',
    payments: ((row.payments ?? []) as WeeklyPayment[]).map((payment: WeeklyPayment) => ({
      account: paymentAccountValue(payment),
      type: payment.type,
      amount: payment.amount ?? '',
      teller: payment.teller ?? '',
      bank: payment.bank ?? '',
      paid_on: payment.paid_on ?? '',
      note: payment.note ?? '',
    })),
  })
  showForm.value = true
}

function addPayment(): void {
  form.payments.push({
    account: '',
    type: 'other',
    amount: '',
    teller: '',
    bank: '',
    paid_on: '',
    note: '',
  })
}

function removePayment(index: number): void {
  form.payments.splice(index, 1)
}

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
  saving.value = true
  const payload = {
    branch: form.branch,
    period_month: monthInputToDate(form.period_month),
    week_no: Number(form.week_no) || 1,
    ...(form.week_date ? { week_date: form.week_date } : {}),
    bank_amount: String(form.bank_amount || '0'),
    cash_amount: String(form.cash_amount || '0'),
    payments: form.payments
      .filter(
        (payment: WeeklyPaymentForm) => String(payment.amount ?? '').trim().length > 0,
      )
      .map((payment: WeeklyPaymentForm) => {
        const manual = !payment.account || payment.account.startsWith('manual:')
        return {
          type: manual
            ? paymentTypeForAccount(payment.account || 'manual:faith_city')
            : paymentTypeForAccount(payment.account),
          ...(!manual ? { account: payment.account } : {}),
          amount: String(payment.amount),
          ...(payment.teller ? { teller: payment.teller } : {}),
          ...(payment.bank ? { bank: payment.bank } : {}),
          ...(payment.paid_on ? { paid_on: payment.paid_on } : {}),
          ...(payment.note ? { note: payment.note } : {}),
        }
      }),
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
  formError.value = ''
  try {
    await api.patch(`/api/finance/weekly-remittances/${row.id}`, { status: next })
    await refresh()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ?? 'Could not update the remittance status.'
  }
}

function paymentTotal(row: WeeklyRow): number {
  return (row.payments ?? []).reduce(
    (sum, payment) => sum + Number(payment.amount || 0),
    0,
  )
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
          <USelect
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
        <span>Thresholds apply to the month total, not a single week.</span>
        <span
          >Each week is confirmed separately; confirming a week locks it. The month
          summary sums weeks 1–5.</span
        >
      </div>
    </UCard>

    <UCard v-if="summary.length > 0">
      <template #header>
        <h2 class="font-semibold">Monthly WECA position (2026 formula)</h2>
      </template>
      <div class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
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
        title="No weekly remittances in these filters"
        description="Capture the first week for the selected branch and month."
      />
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-2 py-2 font-medium">Month</th>
              <th class="px-2 py-2 font-medium">Week</th>
              <th class="px-2 py-2 font-medium">Branch</th>
              <th class="px-2 py-2 font-medium">Bank</th>
              <th class="px-2 py-2 font-medium">Cash</th>
              <th class="px-2 py-2 font-medium">Week total</th>
              <th class="px-2 py-2 font-medium">Payments</th>
              <th class="px-2 py-2 font-medium">Status</th>
              <th class="px-2 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in rows" :key="row.id">
              <td class="px-2 py-2">{{ dateToMonthInput(row.period_month) }}</td>
              <td class="px-2 py-2">Week {{ row.week_no }}</td>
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
                {{ amountsVisible ? formatNaira(paymentTotal(row)) : 'Restricted' }}
              </td>
              <td class="px-2 py-2">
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
                    v-if="row.status === 'draft'"
                    size="xs"
                    color="warning"
                    variant="outline"
                    label="Submit week"
                    @click="advance(row, 'submitted')"
                  />
                  <UButton
                    v-if="row.status === 'submitted'"
                    size="xs"
                    color="success"
                    variant="outline"
                    label="Confirm week"
                    @click="advance(row, 'confirmed')"
                  />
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
          <UFormField label="Branch" required>
            <USelect
              v-model="form.branch"
              :items="branchOptions"
              class="w-full"
              placeholder="Choose branch"
            />
          </UFormField>
          <UFormField label="Month" required>
            <UInput v-model="form.period_month" type="month" class="w-full" />
          </UFormField>
          <UFormField label="Week number" required>
            <USelect
              v-model="form.week_no"
              :items="[1, 2, 3, 4, 5].map((n) => ({ label: `Week ${n}`, value: n }))"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Week date">
            <UInput v-model="form.week_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Bank amount" required>
            <UInput
              v-model="form.bank_amount"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Cash amount" required>
            <UInput
              v-model="form.cash_amount"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Week total">
            <UInput
              :model-value="
                formatNaira(Number(form.bank_amount || 0) + Number(form.cash_amount || 0))
              "
              disabled
              class="w-full"
            />
          </UFormField>
          <UFormField label="Notes" class="sm:col-span-2">
            <UInput v-model="form.notes" class="w-full" />
          </UFormField>
        </div>
        <div class="mt-4">
          <div class="mb-2 flex items-center justify-between gap-2">
            <h3 class="text-sm font-semibold">Payments</h3>
            <UButton
              size="xs"
              variant="outline"
              icon="i-lucide-plus"
              label="Add payment"
              @click="addPayment"
            />
          </div>
          <p v-if="form.payments.length === 0" class="text-xs text-gray-500">
            No payment logged yet for this week.
          </p>
          <div
            v-for="(payment, index) in form.payments"
            :key="index"
            class="mb-3 grid gap-2 rounded-lg border border-gray-200 p-2 sm:grid-cols-3 dark:border-gray-800"
          >
            <UFormField label="Chart account">
              <EntitySelect
                v-model="payment.account"
                :items="paymentAccountOptions"
                placeholder="Choose chart account…"
                class="w-full"
                aria-label="Payment chart account"
              />
            </UFormField>
            <UFormField label="Amount">
              <UInput
                v-model="payment.amount"
                type="number"
                min="0"
                step="0.01"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Teller / reference">
              <UInput v-model="payment.teller" class="w-full" />
            </UFormField>
            <UFormField label="Bank">
              <UInput v-model="payment.bank" class="w-full" />
            </UFormField>
            <UFormField label="Paid on">
              <UInput v-model="payment.paid_on" type="date" class="w-full" />
            </UFormField>
            <UFormField label="Note">
              <UInput v-model="payment.note" class="w-full" />
            </UFormField>
            <div class="sm:col-span-3">
              <UButton
                size="xs"
                color="error"
                variant="ghost"
                icon="i-lucide-trash-2"
                label="Remove payment"
                @click="removePayment(index)"
              />
            </div>
          </div>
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
