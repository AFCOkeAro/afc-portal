<script setup lang="ts">
import { formatNaira } from '~/utils/finance-real'

interface CashInflowRow {
  account: string
  bank_amount: string
  cash_amount: string
  note: string
}
interface CertificateRow {
  id: string
  branch: string
  period_month: string
  week_no: number
  service_date: string | null
  denomination_counts: Record<string, number>
  other_contributions: Record<string, number>
  other_inflows: Array<Record<string, unknown>>
  bank_amount: number
  no_entry: boolean
  notes: string | null
  cash_before_bank: number
  bank_balance: number
  total_cash: number
  prepared_by_name: string | null
  treasurer_name: string | null
  witness_name: string | null
}
interface WeekRow {
  week_no: number
  week_date: string | null
  collected: number
  bank: number
  cash: number
  other_contributions_total: number
  other_inflows_total: number
  source: 'weekly' | 'worksheet' | 'missing'
  no_entry: boolean
  notes: string | null
  status: string
  approval_status: string
  late_approval_required: boolean
  late_reason: string | null
  payments: Array<Record<string, unknown>>
  certificate_id: string | null
  weekly_id: string | null
}
interface CashPayload {
  data: {
    branch: string
    period_month: string
    week_count: number
    sundays: string[]
    certificates: CertificateRow[]
    weeks: WeekRow[]
    total_collected: number
    distribution: {
      mf_low: number
      mf_high: number
      intervention: number
      area_projects: number
      savings: number
      faith_city: number
      total_remittance: number
    } | null
    formula_version: string | null
    denominations: number[]
    other_categories: string[]
  }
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
interface BalancePosition {
  branch: string
  period_month: string
  week_no: number
  service_date: string
  bank_accounts_configured: boolean
  bank_account_count: number
  bank_opening_total: number
  available_bank: number
  available_cash: number
  saved_bank_receipts: number
  saved_cash_receipts: number
  prior_bank: number
  prior_cash: number
}
interface SaveResult {
  data: Record<string, unknown>
  meta?: {
    week_count: number
    denomination_total: number
    other_contributions_total: number
    other_inflows_total: number
    weekly_sync: {
      weekly_sync: 'created' | 'updated' | 'confirmed_locked' | 'future_skipped'
      weekly_total: number
      week_date: string
    }
  }
}

const api = useApi()
const { branchOptions } = useBranchOptions({ finance: true })
const now = new Date()
const branch = ref('')
const month = ref(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
const selectedWeek = ref(1)
const message = ref('')
const syncNote = ref('')
const formError = ref('')
const scheduleError = ref('')
const saving = ref(false)
const actingKey = ref<string | null>(null)
const balancePosition = ref<BalancePosition | null>(null)
const balanceLoading = ref(false)
const balanceError = ref('')
const balanceMessage = ref('')
const autoBalancesActive = ref(true)
const balancesEditedManually = ref(false)
let balanceSeq = 0
let balanceTimer: ReturnType<typeof setTimeout> | null = null

watch(
  branchOptions,
  (options: Array<{ label: string; value: string }>) => {
    if (
      options.length > 0 &&
      !options.some((option: { value: string }) => option.value === branch.value)
    ) {
      branch.value = options[0]?.value ?? ''
    }
  },
  { immediate: true },
)
const { data: chartData } = await useAsyncData('finance-cash-certificate-chart', () =>
  api.get<{ data: ChartAccountRow[] }>('/api/finance/chart', {
    query: { active: 'active' },
  }),
)
const incomeAccounts = computed<ChartAccountRow[]>(() =>
  ((chartData.value?.data as ChartAccountRow[] | undefined) ?? []).filter(
    (account: ChartAccountRow) =>
      (account.scope_level === 'branch' || account.scope_level === 'both') &&
      account.section === 'income' &&
      !account.name.toLowerCase().includes('tithes & offering') &&
      !account.name.toLowerCase().includes('bank withdrawal') &&
      !account.name.toLowerCase().includes('cash lodgement'),
  ),
)
const inflowAccountOptions = computed(() =>
  incomeAccounts.value.map((account: ChartAccountRow) => {
    const code = account.sage_code || account.qb_code || ''
    const name =
      account.sage_code === '700101-BR' && String(account.qb_code ?? '') === '2011043'
        ? 'Igbesa Contribution / Faith City Project'
        : account.name
    return { label: `${code ? `${code} · ` : ''}${name}`, value: account.id }
  }),
)

const query = computed(() => ({ branch: branch.value, month: month.value }))
const { data, pending, error, refresh } = await useAsyncData(
  'finance-cash-certificates',
  () =>
    branch.value
      ? api.get<CashPayload>('/api/finance/cash-certificates', { query: query.value })
      : Promise.resolve(null),
  { watch: [query] },
)
const payload = computed(() => data.value?.data ?? null)
const weeks = computed(() => payload.value?.weeks ?? [])
const certificates = computed(() => payload.value?.certificates ?? [])
const currentWeek = computed(
  () => weeks.value.find((row: WeekRow) => row.week_no === selectedWeek.value) ?? null,
)
const currentCert = computed(
  () =>
    certificates.value.find(
      (row: CertificateRow) => Number(row.week_no) === selectedWeek.value,
    ) ?? null,
)
watch(
  weeks,
  (rows: WeekRow[]) => {
    if (
      rows.length > 0 &&
      !rows.some((row: WeekRow) => row.week_no === selectedWeek.value)
    ) {
      selectedWeek.value = rows[0]?.week_no ?? 1
    }
  },
  { immediate: true },
)

const form = reactive({
  service_date: '',
  counts: {} as Record<string, string>,
  others: {} as Record<string, string>,
  other_inflows: [] as CashInflowRow[],
  bank_amount: '',
  no_entry: false,
  notes: '',
  cash_before_bank: '',
  bank_balance: '',
  prepared_by_name: '',
  treasurer_name: '',
  witness_name: '',
})

function hydrate(): void {
  formError.value = ''
  const cert = currentCert.value
  autoBalancesActive.value = !cert
  balancesEditedManually.value = false
  const countMap: Record<string, string> = {}
  for (const deno of payload.value?.denominations ?? []) {
    countMap[String(deno)] = String(cert?.denomination_counts?.[String(deno)] ?? '')
  }
  form.counts = countMap
  const otherMap: Record<string, string> = {}
  for (const category of payload.value?.other_categories ?? []) {
    otherMap[category] = String(cert?.other_contributions?.[category] ?? '')
  }
  form.others = otherMap
  form.other_inflows = (cert?.other_inflows ?? []).map(
    (row: Record<string, unknown>) => ({
      account: String(row.account ?? ''),
      bank_amount: String(row.bank_amount ?? ''),
      cash_amount: String(row.cash_amount ?? ''),
      note: String(row.note ?? ''),
    }),
  )
  form.service_date = cert?.service_date ?? currentWeek.value?.week_date ?? ''
  form.bank_amount = cert
    ? String(cert.bank_amount ?? '')
    : currentWeek.value?.source === 'weekly'
      ? String(currentWeek.value.bank ?? '')
      : ''
  form.no_entry = cert?.no_entry === true || currentWeek.value?.no_entry === true
  form.notes = cert?.notes ?? currentWeek.value?.notes ?? ''
  form.cash_before_bank =
    cert?.cash_before_bank !== undefined && cert?.cash_before_bank !== null
      ? String(cert.cash_before_bank)
      : ''
  form.bank_balance =
    cert?.bank_balance !== undefined && cert?.bank_balance !== null
      ? String(cert.bank_balance)
      : ''
  form.prepared_by_name = cert?.prepared_by_name ?? ''
  form.treasurer_name = cert?.treasurer_name ?? ''
  form.witness_name = cert?.witness_name ?? ''
}
watch(selectedWeek, () => {
  message.value = ''
  syncNote.value = ''
  balanceMessage.value = ''
  balanceError.value = ''
})
watch([payload, selectedWeek], hydrate, { immediate: true })

const denominationTotal = computed(() => {
  let total = 0
  for (const deno of payload.value?.denominations ?? []) {
    total += (Number(form.counts[String(deno)] || 0) || 0) * deno
  }
  return total
})
const otherTotal = computed(() => {
  let total = 0
  for (const category of payload.value?.other_categories ?? []) {
    total += Number(form.others[category] || 0) || 0
  }
  return total
})
const otherInflowsTotal = computed(() =>
  form.other_inflows.reduce(
    (total: number, row: CashInflowRow) =>
      total + Number(row.bank_amount || 0) + Number(row.cash_amount || 0),
    0,
  ),
)
const totalCash = computed(
  () =>
    Math.round(
      ((Number(form.cash_before_bank || 0) || 0) +
        (Number(form.bank_balance || 0) || 0)) *
        100,
    ) / 100,
)
const weeklyTotal = computed(() => {
  if (form.no_entry) return 0
  return (
    Math.round(((Number(form.bank_amount || 0) || 0) + denominationTotal.value) * 100) /
    100
  )
})
function roundMoneyValue(value: number): number {
  return Math.round(value * 100) / 100
}
const currentBankReceipts = computed(() => {
  const inflows = form.other_inflows.reduce(
    (total: number, row: CashInflowRow) => total + (Number(row.bank_amount || 0) || 0),
    0,
  )
  const weeklyBank = form.no_entry ? 0 : Number(form.bank_amount || 0) || 0
  return roundMoneyValue(inflows + weeklyBank)
})
const currentCashReceipts = computed(() => {
  const inflows = form.other_inflows.reduce(
    (total: number, row: CashInflowRow) => total + (Number(row.cash_amount || 0) || 0),
    0,
  )
  const denominations = form.no_entry ? 0 : denominationTotal.value
  return roundMoneyValue(inflows + denominations + otherTotal.value)
})
const suggestedBankBalance = computed<number | null>(() => {
  const position = balancePosition.value
  if (!position || !position.bank_accounts_configured) return null
  return roundMoneyValue(position.prior_bank + currentBankReceipts.value)
})
const suggestedCashBeforeBank = computed<number | null>(() => {
  const position = balancePosition.value
  if (!position) return null
  return roundMoneyValue(position.prior_cash + currentCashReceipts.value)
})
function markBalancesManual(): void {
  autoBalancesActive.value = false
  balancesEditedManually.value = true
  balanceMessage.value = ''
}
function applySuggestedBalances(force = false): void {
  if (!force && !autoBalancesActive.value) return
  if (!balancePosition.value) return
  if (suggestedBankBalance.value !== null) {
    form.bank_balance = String(suggestedBankBalance.value)
  } else {
    form.bank_balance = ''
  }
  if (suggestedCashBeforeBank.value !== null) {
    form.cash_before_bank = String(suggestedCashBeforeBank.value)
  }
}
async function loadBalancePosition(): Promise<void> {
  if (!branch.value || !month.value) {
    balancePosition.value = null
    balanceLoading.value = false
    return
  }
  const seq = ++balanceSeq
  balanceLoading.value = true
  balanceError.value = ''
  try {
    const res = await api.get<{ data: BalancePosition }>(
      '/api/finance/cash-certificates/position',
      {
        query: {
          branch: branch.value,
          period_month: month.value,
          week_no: selectedWeek.value,
          ...(form.service_date ? { service_date: form.service_date } : {}),
        },
      },
    )
    if (seq !== balanceSeq) return
    balancePosition.value = res.data
    applySuggestedBalances()
  } catch (cause) {
    if (seq !== balanceSeq) return
    balancePosition.value = null
    balanceError.value = (cause as Error).message || 'Could not read account balances'
  } finally {
    if (seq === balanceSeq) balanceLoading.value = false
  }
}
function scheduleBalancePositionLoad(delay = 150): void {
  if (balanceTimer) clearTimeout(balanceTimer)
  balanceTimer = setTimeout(() => {
    balanceTimer = null
    void loadBalancePosition()
  }, delay)
}
async function refreshBalancesFromAccounts(): Promise<void> {
  balanceMessage.value = ''
  balanceError.value = ''
  await loadBalancePosition()
  if (!balancePosition.value) return
  autoBalancesActive.value = true
  balancesEditedManually.value = false
  applySuggestedBalances(true)
  const position = balancePosition.value
  balanceMessage.value = position.bank_accounts_configured
    ? `Balances refreshed from ${position.bank_account_count} branch bank account(s) and the cash ledger as of ${position.service_date}.`
    : `No active branch bank account is configured — Bank Balance left blank. Add one under Finance → Accounts → Bank accounts.`
}
watch([suggestedBankBalance, suggestedCashBeforeBank, autoBalancesActive], () => {
  if (autoBalancesActive.value) applySuggestedBalances()
})
watch(
  [branch, month, selectedWeek, () => form.service_date],
  () => {
    scheduleBalancePositionLoad()
  },
  { immediate: true },
)

function onNoEntryChange(): void {
  if (!form.no_entry) return
  for (const deno of payload.value?.denominations ?? []) {
    form.counts[String(deno)] = ''
  }
  form.bank_amount = ''
}
function approvalLabel(week: WeekRow): string {
  if (week.approval_status === 'pending') return 'Late — zone approval pending'
  if (week.approval_status === 'approved') return 'Late — approved'
  if (week.approval_status === 'rejected') return 'Late — rejected'
  return ''
}
async function advanceWeek(
  week: WeekRow,
  next: 'submitted' | 'confirmed',
): Promise<void> {
  if (!week.weekly_id || actingKey.value) return
  actingKey.value = `status:${week.weekly_id}:${next}`
  scheduleError.value = ''
  try {
    await api.patch(`/api/finance/weekly-remittances/${week.weekly_id}`, { status: next })
    await refresh()
  } catch (cause) {
    scheduleError.value =
      (cause as { message?: string }).message ?? 'Could not update the remittance status.'
  } finally {
    actingKey.value = null
  }
}
async function decideApproval(
  week: WeekRow,
  approval: 'approved' | 'rejected',
): Promise<void> {
  if (!week.weekly_id || actingKey.value) return
  actingKey.value = `approval:${week.weekly_id}:${approval}`
  scheduleError.value = ''
  try {
    await api.patch(`/api/finance/weekly-remittances/${week.weekly_id}/approval`, {
      approval_status: approval,
    })
    await refresh()
  } catch (cause) {
    scheduleError.value =
      (cause as { message?: string }).message ?? 'Could not update late approval.'
  } finally {
    actingKey.value = null
  }
}

function addOtherInflow(): void {
  form.other_inflows.push({ account: '', bank_amount: '', cash_amount: '', note: '' })
}
function removeOtherInflow(index: number): void {
  form.other_inflows.splice(index, 1)
}

const categoryLabels: Record<string, string> = {
  project: 'Project',
  retreat: 'Retreat',
  special_program: 'Special Program',
  bus: 'Bus',
  father_day: 'Father Day',
  mother_day: 'Mother Day',
  camp_meeting: 'Camp Meeting',
  new_month: 'New Month',
  others: 'Others',
}

async function save(): Promise<void> {
  if (!branch.value) return
  saving.value = true
  formError.value = ''
  message.value = ''
  syncNote.value = ''
  try {
    const counts: Record<string, number> = {}
    for (const deno of payload.value?.denominations ?? []) {
      counts[String(deno)] = form.no_entry
        ? 0
        : Number(form.counts[String(deno)] || 0) || 0
    }
    const others: Record<string, number> = {}
    for (const category of payload.value?.other_categories ?? []) {
      others[category] = Number(form.others[category] || 0) || 0
    }
    const res = await api.post<SaveResult>('/api/finance/cash-certificates', {
      branch: branch.value,
      period_month: month.value,
      week_no: selectedWeek.value,
      service_date: form.service_date || null,
      denomination_counts: counts,
      other_contributions: others,
      other_inflows: form.other_inflows
        .filter((row: CashInflowRow) => row.account)
        .map((row: CashInflowRow) => ({
          account: row.account,
          bank_amount: Number(row.bank_amount || 0),
          cash_amount: Number(row.cash_amount || 0),
          note: row.note || null,
        })),
      bank_amount: form.no_entry ? 0 : Number(form.bank_amount || 0),
      no_entry: form.no_entry,
      notes: form.notes.trim() || null,
      cash_before_bank: Number(form.cash_before_bank || 0),
      bank_balance: Number(form.bank_balance || 0),
      prepared_by_name: form.prepared_by_name || undefined,
      treasurer_name: form.treasurer_name || undefined,
      witness_name: form.witness_name || undefined,
    })
    await refresh()
    message.value = `S${selectedWeek.value} Daily Cash Worksheet saved.`
    const sync = res.meta?.weekly_sync
    if (sync?.weekly_sync === 'confirmed_locked') {
      syncNote.value =
        'The weekly remittance for this week is already confirmed and locked, so it was not changed.'
    } else if (sync?.weekly_sync === 'future_skipped') {
      syncNote.value =
        'This week is in the future; the weekly remittance will not be auto-filled yet.'
    } else if (sync?.weekly_sync) {
      syncNote.value = `Weekly remittance S${selectedWeek.value} auto-filled to ${formatNaira(sync.weekly_total)} (${sync.weekly_sync}).`
    }
  } catch (cause) {
    formError.value = (cause as Error).message || 'Could not save the cash worksheet'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <section class="space-y-4">
    <div
      class="flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
    >
      <div>
        <label class="mb-1 block text-xs font-medium text-gray-500">Branch</label>
        <select
          v-model="branch"
          class="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
        >
          <option
            v-for="option in branchOptions"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </option>
        </select>
      </div>
      <div>
        <label class="mb-1 block text-xs font-medium text-gray-500">Month</label>
        <input
          v-model="month"
          type="month"
          class="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
        />
      </div>
      <UButton
        size="sm"
        variant="soft"
        icon="i-lucide-refresh-cw"
        label="Refresh"
        :loading="pending"
        @click="refresh()"
      />
      <span v-if="payload" class="text-xs text-gray-500">
        {{ payload.week_count }} Sundays this month · S1–S{{ payload.week_count }}
      </span>
      <span v-if="payload?.formula_version" class="ml-auto text-xs text-gray-500">
        Current formula: {{ payload.formula_version }} (template percentages are not used)
      </span>
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load cash certificates"
      :description="error.message"
    />

    <div
      v-if="payload"
      class="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
    >
      <h3 class="font-semibold">Schedule of Weekly Remittances — {{ month }}</h3>
      <p class="text-xs text-gray-500">
        Monthly schedule (MTH) driven by the current WECA formula. Use the single Daily
        Cash Worksheet below to capture the week's bank/cash, other contributions,
        no-entry flag and note — saving S1–S{{ payload.week_count }} auto-fills or updates
        the matching weekly remittance. Total collected:
        {{ formatNaira(payload.total_collected) }}.
      </p>
      <p
        v-if="scheduleError"
        class="mt-2 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200"
      >
        {{ scheduleError }}
      </p>
      <div class="mt-3 overflow-x-auto">
        <table v-table-standard class="min-w-full text-sm">
          <thead class="text-left text-xs uppercase text-gray-500">
            <tr>
              <th class="px-2 py-1.5">Week</th>
              <th class="px-2 py-1.5">Sunday</th>
              <th class="px-2 py-1.5 text-right">Collected</th>
              <th class="px-2 py-1.5 text-right">Bank</th>
              <th class="px-2 py-1.5 text-right">Cash</th>
              <th class="px-2 py-1.5 text-right">Other Contributions</th>
              <th class="px-2 py-1.5 text-right">Other Inflows</th>
              <th class="px-2 py-1.5">Status</th>
              <th class="px-2 py-1.5">Note</th>
              <th class="px-2 py-1.5">Cash Worksheet</th>
              <th class="px-2 py-1.5">Weekly Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="week in weeks" :key="week.week_no">
              <td class="px-2 py-1.5">S{{ week.week_no }}</td>
              <td class="px-2 py-1.5">{{ week.week_date || '—' }}</td>
              <td class="px-2 py-1.5 text-right">{{ formatNaira(week.collected) }}</td>
              <td class="px-2 py-1.5 text-right">{{ formatNaira(week.bank) }}</td>
              <td class="px-2 py-1.5 text-right">{{ formatNaira(week.cash) }}</td>
              <td class="px-2 py-1.5 text-right">
                {{ formatNaira(week.other_contributions_total) }}
              </td>
              <td class="px-2 py-1.5 text-right">
                {{ formatNaira(week.other_inflows_total) }}
              </td>
              <td class="px-2 py-1.5 text-xs">
                <template v-if="week.no_entry">No Entry</template>
                <template v-else-if="week.status === 'worksheet'"
                  >Worksheet Only</template
                >
                <template v-else>{{ week.status }}</template>
                <span
                  v-if="approvalLabel(week)"
                  class="mt-1 block text-[10px] text-amber-700"
                  >{{ approvalLabel(week) }}</span
                >
              </td>
              <td class="px-2 py-1.5 text-xs">{{ week.notes || '—' }}</td>
              <td class="px-2 py-1.5 text-xs">
                {{ week.certificate_id ? 'Saved' : 'Not Saved' }}
              </td>
              <td class="px-2 py-1.5 text-xs">
                <div class="flex flex-wrap gap-1">
                  <UButton
                    v-if="week.weekly_id && week.status === 'draft'"
                    size="xs"
                    color="warning"
                    variant="outline"
                    label="Submit week"
                    :loading="actingKey === `status:${week.weekly_id}:submitted`"
                    :disabled="actingKey !== null"
                    @click="advanceWeek(week, 'submitted')"
                  />
                  <UButton
                    v-if="week.weekly_id && week.status === 'submitted'"
                    size="xs"
                    color="success"
                    variant="outline"
                    label="Confirm week"
                    :loading="actingKey === `status:${week.weekly_id}:confirmed`"
                    :disabled="actingKey !== null"
                    @click="advanceWeek(week, 'confirmed')"
                  />
                  <template v-if="week.weekly_id && week.approval_status === 'pending'">
                    <UButton
                      size="xs"
                      color="success"
                      variant="outline"
                      label="Approve late"
                      :loading="actingKey === `approval:${week.weekly_id}:approved`"
                      :disabled="actingKey !== null"
                      @click="decideApproval(week, 'approved')"
                    />
                    <UButton
                      size="xs"
                      color="error"
                      variant="ghost"
                      label="Reject"
                      :loading="actingKey === `approval:${week.weekly_id}:rejected`"
                      :disabled="actingKey !== null"
                      @click="decideApproval(week, 'rejected')"
                    />
                  </template>
                  <span
                    v-if="!week.weekly_id || week.status === 'confirmed'"
                    class="text-gray-500"
                    >—</span
                  >
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div
        v-if="payload.distribution"
        class="mt-3 grid gap-2 text-xs sm:grid-cols-3 lg:grid-cols-6"
      >
        <div class="rounded-lg border border-gray-100 p-2 dark:border-gray-800">
          <p class="text-gray-500">WECA MF (20%/10%)</p>
          <p class="font-semibold">
            {{ formatNaira(payload.distribution.mf_low) }} /
            {{ formatNaira(payload.distribution.mf_high) }}
          </p>
        </div>
        <div class="rounded-lg border border-gray-100 p-2 dark:border-gray-800">
          <p class="text-gray-500">Intervention 10%</p>
          <p class="font-semibold">
            {{ formatNaira(payload.distribution.intervention) }}
          </p>
        </div>
        <div class="rounded-lg border border-gray-100 p-2 dark:border-gray-800">
          <p class="text-gray-500">Area Projects 5%</p>
          <p class="font-semibold">
            {{ formatNaira(payload.distribution.area_projects) }}
          </p>
        </div>
        <div class="rounded-lg border border-gray-100 p-2 dark:border-gray-800">
          <p class="text-gray-500">Savings 5%</p>
          <p class="font-semibold">{{ formatNaira(payload.distribution.savings) }}</p>
        </div>
        <div class="rounded-lg border border-gray-100 p-2 dark:border-gray-800">
          <p class="text-gray-500">Faith City</p>
          <p class="font-semibold">{{ formatNaira(payload.distribution.faith_city) }}</p>
        </div>
        <div class="rounded-lg border border-gray-100 p-2 dark:border-gray-800">
          <p class="text-gray-500">Total Remittance</p>
          <p class="font-semibold">
            {{ formatNaira(payload.distribution.total_remittance) }}
          </p>
        </div>
      </div>
    </div>

    <div
      v-if="payload"
      class="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
    >
      <div class="mb-3 flex flex-wrap gap-1">
        <button
          v-for="(week, index) in weeks"
          :key="week.week_no"
          class="rounded-md px-3 py-1.5 text-xs font-medium"
          :class="
            selectedWeek === week.week_no
              ? 'bg-primary-100 text-primary-900'
              : 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200'
          "
          @click="selectedWeek = week.week_no"
        >
          S{{ week.week_no }}
          <span class="ml-1 text-[10px] opacity-70">{{ payload.sundays[index] }}</span>
          <span v-if="week.certificate_id" class="ml-1">✓</span>
        </button>
      </div>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 class="font-semibold">
            S{{ selectedWeek }} Daily Cash Worksheet &amp; Weekly Remittance — {{ month }}
          </h3>
          <p class="text-xs text-gray-500">
            Daily denomination reconciliation (Tithes &amp; Offering) and Analysis of
            Other Contributions. Values are in Naira.
          </p>
        </div>
        <UButton
          size="sm"
          :loading="saving"
          :label="`Save S${selectedWeek} Cash Certificate & Weekly Remittance`"
          @click="save"
        />
      </div>
      <p
        v-if="message"
        class="mt-3 rounded-md bg-green-50 px-3 py-2 text-sm text-green-800 dark:bg-green-950 dark:text-green-200"
      >
        {{ message }}
      </p>
      <p
        v-if="syncNote"
        class="mt-2 rounded-md bg-blue-50 px-3 py-2 text-sm text-blue-800 dark:bg-blue-950 dark:text-blue-200"
      >
        {{ syncNote }}
      </p>
      <p
        v-if="formError"
        class="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200"
      >
        {{ formError }}
      </p>

      <div
        class="mt-4 grid gap-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800 sm:grid-cols-2 lg:grid-cols-4"
      >
        <label class="text-xs">
          Bank Amount — Tithes &amp; Offering (₦)
          <input
            v-model="form.bank_amount"
            type="number"
            min="0"
            step="0.01"
            :disabled="form.no_entry"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm disabled:opacity-50 dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <label
          class="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-xs dark:border-gray-800"
        >
          <input
            v-model="form.no_entry"
            type="checkbox"
            class="size-4 accent-primary-600"
            @change="onNoEntryChange"
          />
          No-entry week (no Tithes &amp; Offering this week; still counts as a reported
          week)
        </label>
        <label class="text-xs sm:col-span-2">
          Weekly remittance note
          <input
            v-model="form.notes"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
            placeholder="Optional note for this week's remittance"
          />
        </label>
        <div
          class="rounded-lg border border-gray-200 p-2 text-xs dark:border-gray-800 sm:col-span-2 lg:col-span-4"
        >
          Weekly Tithes &amp; Offering total:
          <strong>{{ formatNaira(weeklyTotal) }}</strong>
          <span v-if="form.no_entry" class="ml-2 text-gray-500">No entry</span>
          <span v-else class="ml-2 text-gray-500">
            Bank {{ formatNaira(Number(form.bank_amount || 0) || 0) }} + Cash
            {{ formatNaira(denominationTotal) }}
          </span>
        </div>
      </div>

      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <div>
          <h4 class="mb-2 text-sm font-semibold">
            Daily Denomination Reconciliation — Tithe &amp; Offering
          </h4>
          <table v-table-standard class="min-w-full text-sm">
            <thead class="text-left text-xs uppercase text-gray-500">
              <tr>
                <th class="px-2 py-1">Denom</th>
                <th class="px-2 py-1">Pieces</th>
                <th class="px-2 py-1 text-right">Amount</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="deno in payload.denominations" :key="deno">
                <td class="px-2 py-1">{{ deno }}</td>
                <td class="px-2 py-1">
                  <input
                    v-model="form.counts[String(deno)]"
                    type="number"
                    min="0"
                    step="1"
                    :disabled="form.no_entry"
                    class="w-24 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-right text-xs disabled:opacity-50 dark:border-gray-700"
                  />
                </td>
                <td class="px-2 py-1 text-right">
                  {{ formatNaira((Number(form.counts[String(deno)] || 0) || 0) * deno) }}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="font-semibold">
                <td colspan="2" class="px-2 py-1.5 text-right">Total Denomination</td>
                <td class="px-2 py-1.5 text-right">
                  {{ formatNaira(denominationTotal) }}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div>
          <h4 class="mb-2 text-sm font-semibold">Analysis of Other Contributions</h4>
          <p class="mb-2 text-xs text-gray-500">
            Posts to 802008-BR · Other Contributions. Add other chart-of-account inflows
            below.
          </p>
          <table v-table-standard class="min-w-full text-sm">
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="category in payload.other_categories" :key="category">
                <td class="px-2 py-1">{{ categoryLabels[category] || category }}</td>
                <td class="px-2 py-1 text-right">
                  <input
                    v-model="form.others[category]"
                    type="number"
                    min="0"
                    step="0.01"
                    class="w-32 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-right text-xs dark:border-gray-700"
                  />
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="font-semibold">
                <td class="px-2 py-1.5 text-right">Total Other Contributions</td>
                <td class="px-2 py-1.5 text-right">{{ formatNaira(otherTotal) }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h4 class="text-sm font-semibold">Other Income / Cash Inflows</h4>
            <p class="text-xs text-gray-500">
              Choose the other chart-of-account income lines for this week's bank/cash
              inflows. They sync to weekly remittances and the monthly summary.
            </p>
          </div>
          <UButton
            size="xs"
            variant="outline"
            icon="i-lucide-plus"
            label="Add Other Inflow"
            @click="addOtherInflow"
          />
        </div>
        <p v-if="form.other_inflows.length === 0" class="mt-2 text-xs text-gray-500">
          No additional chart-of-account inflows for this week.
        </p>
        <div
          v-for="(row, index) in form.other_inflows"
          :key="index"
          class="mt-2 grid gap-2 rounded-lg border border-gray-200 p-2 sm:grid-cols-12 dark:border-gray-800"
        >
          <label class="text-xs sm:col-span-4">
            Chart Account
            <select
              v-model="row.account"
              class="mt-1 w-full rounded border border-gray-200 bg-transparent px-2 py-1.5 text-xs dark:border-gray-700"
            >
              <option value="" disabled>Choose income code...</option>
              <option
                v-for="option in inflowAccountOptions"
                :key="option.value"
                :value="option.value"
              >
                {{ option.label }}
              </option>
            </select>
          </label>
          <label class="text-xs sm:col-span-2">
            Bank
            <input
              v-model="row.bank_amount"
              type="number"
              min="0"
              step="0.01"
              class="mt-1 w-full rounded border border-gray-200 bg-transparent px-2 py-1.5 text-right text-xs dark:border-gray-700"
            />
          </label>
          <label class="text-xs sm:col-span-2">
            Cash
            <input
              v-model="row.cash_amount"
              type="number"
              min="0"
              step="0.01"
              class="mt-1 w-full rounded border border-gray-200 bg-transparent px-2 py-1.5 text-right text-xs dark:border-gray-700"
            />
          </label>
          <label class="text-xs sm:col-span-3">
            Note
            <input
              v-model="row.note"
              class="mt-1 w-full rounded border border-gray-200 bg-transparent px-2 py-1.5 text-xs dark:border-gray-700"
            />
          </label>
          <div class="flex items-end sm:col-span-1">
            <button
              type="button"
              class="text-xs text-red-600 hover:underline"
              @click="removeOtherInflow(index)"
            >
              Remove
            </button>
          </div>
        </div>
        <p class="mt-2 text-xs text-gray-500">
          Other Income / Cash Inflows Total:
          <strong>{{ formatNaira(otherInflowsTotal) }}</strong>
        </p>
      </div>

      <div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label class="text-xs">
          Service Date
          <input
            v-model="form.service_date"
            type="date"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <label class="text-xs">
          Cash Available Before Bank (₦)
          <input
            v-model="form.cash_before_bank"
            type="number"
            step="0.01"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
            @input="markBalancesManual"
          />
        </label>
        <label class="text-xs">
          Bank Balance (₦)
          <input
            v-model="form.bank_balance"
            type="number"
            step="0.01"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
            @input="markBalancesManual"
          />
        </label>
        <div class="rounded-lg border border-gray-200 p-2 text-xs dark:border-gray-800">
          <p class="text-gray-500">Total Cash Available</p>
          <p class="text-base font-semibold">{{ formatNaira(totalCash) }}</p>
        </div>
        <label class="text-xs">
          Prepared By
          <input
            v-model="form.prepared_by_name"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <label class="text-xs">
          Treasurer
          <input
            v-model="form.treasurer_name"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <label class="text-xs">
          Witness
          <input
            v-model="form.witness_name"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
      </div>
      <div
        class="mt-3 flex flex-wrap items-start justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 text-xs dark:border-gray-800 dark:bg-gray-950"
      >
        <div class="space-y-0.5">
          <p v-if="balanceLoading" class="text-gray-500">
            Checking configured accounts and cash balance…
          </p>
          <p v-else-if="balanceError" class="text-red-600 dark:text-red-300">
            {{ balanceError }}
          </p>
          <template v-else-if="balancePosition">
            <p
              v-if="!balancePosition.bank_accounts_configured"
              class="text-amber-700 dark:text-amber-300"
            >
              No active branch bank account configured — Bank Balance stays blank until
              one is added in Finance → Accounts → Bank accounts.
            </p>
            <p v-else class="text-gray-600 dark:text-gray-300">
              Suggested from {{ balancePosition.bank_account_count }} branch bank
              account(s) and the cash ledger as of {{ balancePosition.service_date }}.
            </p>
            <p class="text-gray-500">
              Current week receipts included: Bank
              {{ formatNaira(currentBankReceipts) }} · Cash
              {{ formatNaira(currentCashReceipts) }}.
            </p>
            <p v-if="balancesEditedManually" class="text-amber-700 dark:text-amber-300">
              Manual override active — click Refresh from accounts to use the calculated
              balances.
            </p>
          </template>
          <p v-if="balanceMessage" class="text-emerald-700 dark:text-emerald-300">
            {{ balanceMessage }}
          </p>
        </div>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          label="Refresh from accounts"
          :loading="balanceLoading"
          @click="refreshBalancesFromAccounts"
        />
      </div>
    </div>
  </section>
</template>
