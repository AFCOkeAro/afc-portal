<script setup lang="ts">
import { formatNaira } from '~/utils/finance-real'

interface CertificateRow {
  id: string
  branch: string
  period_month: string
  week_no: number
  service_date: string | null
  denomination_counts: Record<string, number>
  other_contributions: Record<string, number>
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
  no_entry: boolean
  status: string
  payments: Array<Record<string, unknown>>
  certificate_id: string | null
}
interface CashPayload {
  data: {
    branch: string
    period_month: string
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

const api = useApi()
const { branchOptions } = useBranchOptions({ finance: true })
const now = new Date()
const branch = ref('')
const month = ref(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
const selectedWeek = ref(1)
const message = ref('')
const formError = ref('')
const saving = ref(false)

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

const form = reactive({
  service_date: '',
  counts: {} as Record<string, string>,
  others: {} as Record<string, string>,
  cash_before_bank: '',
  bank_balance: '',
  prepared_by_name: '',
  treasurer_name: '',
  witness_name: '',
})

function hydrate(): void {
  message.value = ''
  formError.value = ''
  const cert = currentCert.value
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
  form.service_date = cert?.service_date ?? currentWeek.value?.week_date ?? ''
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
const totalCash = computed(
  () =>
    Math.round(
      ((Number(form.cash_before_bank || 0) || 0) +
        (Number(form.bank_balance || 0) || 0)) *
        100,
    ) / 100,
)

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
  try {
    const counts: Record<string, number> = {}
    for (const deno of payload.value?.denominations ?? []) {
      counts[String(deno)] = Number(form.counts[String(deno)] || 0) || 0
    }
    const others: Record<string, number> = {}
    for (const category of payload.value?.other_categories ?? []) {
      others[category] = Number(form.others[category] || 0) || 0
    }
    await api.post('/api/finance/cash-certificates', {
      branch: branch.value,
      period_month: month.value,
      week_no: selectedWeek.value,
      service_date: form.service_date || null,
      denomination_counts: counts,
      other_contributions: others,
      cash_before_bank: Number(form.cash_before_bank || 0),
      bank_balance: Number(form.bank_balance || 0),
      prepared_by_name: form.prepared_by_name || undefined,
      treasurer_name: form.treasurer_name || undefined,
      witness_name: form.witness_name || undefined,
    })
    message.value = `S${selectedWeek.value} daily cash worksheet saved.`
    await refresh()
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
      <span v-if="payload?.formula_version" class="ml-auto text-xs text-gray-500"
        >Current formula: {{ payload.formula_version }} (template percentages are not
        used)</span
      >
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
      <h3 class="font-semibold">Schedule of weekly remittances — {{ month }}</h3>
      <p class="text-xs text-gray-500">
        Monthly schedule (MTH) driven by the current WECA formula. Total collected:
        {{ formatNaira(payload.total_collected) }}.
      </p>
      <div class="mt-3 overflow-x-auto">
        <table class="min-w-full text-sm">
          <thead class="text-left text-xs uppercase text-gray-500">
            <tr>
              <th class="px-2 py-1.5">Week</th>
              <th class="px-2 py-1.5">Sunday</th>
              <th class="px-2 py-1.5 text-right">Collected</th>
              <th class="px-2 py-1.5 text-right">Bank</th>
              <th class="px-2 py-1.5 text-right">Cash</th>
              <th class="px-2 py-1.5">Status</th>
              <th class="px-2 py-1.5">Cash worksheet</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="week in weeks" :key="week.week_no">
              <td class="px-2 py-1.5">S{{ week.week_no }}</td>
              <td class="px-2 py-1.5">{{ week.week_date || '—' }}</td>
              <td class="px-2 py-1.5 text-right">{{ formatNaira(week.collected) }}</td>
              <td class="px-2 py-1.5 text-right">{{ formatNaira(week.bank) }}</td>
              <td class="px-2 py-1.5 text-right">{{ formatNaira(week.cash) }}</td>
              <td class="px-2 py-1.5 text-xs">
                {{ week.no_entry ? 'No entry' : week.status }}
              </td>
              <td class="px-2 py-1.5 text-xs">
                {{ week.certificate_id ? 'Saved' : 'Not saved' }}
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
          <p class="text-gray-500">Area projects 5%</p>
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
          <p class="text-gray-500">Total remittance</p>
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
          v-for="week in weeks"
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
          <span v-if="week.certificate_id" class="ml-1">✓</span>
        </button>
      </div>
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 class="font-semibold">
            S{{ selectedWeek }} Daily Cash Worksheet — {{ month }}
          </h3>
          <p class="text-xs text-gray-500">
            Daily denomination reconciliation and analysis of other contributions. Values
            are in Naira.
          </p>
        </div>
        <UButton
          size="sm"
          :loading="saving"
          :label="`Save S${selectedWeek} worksheet`"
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
        v-if="formError"
        class="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200"
      >
        {{ formError }}
      </p>

      <div class="mt-4 grid gap-4 lg:grid-cols-2">
        <div>
          <h4 class="mb-2 text-sm font-semibold">
            Daily denomination reconciliation — Tithe &amp; Offering
          </h4>
          <table class="min-w-full text-sm">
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
                    class="w-24 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-right text-xs dark:border-gray-700"
                  />
                </td>
                <td class="px-2 py-1 text-right">
                  {{ formatNaira((Number(form.counts[String(deno)] || 0) || 0) * deno) }}
                </td>
              </tr>
            </tbody>
            <tfoot>
              <tr class="font-semibold">
                <td colspan="2" class="px-2 py-1.5 text-right">Total denomination</td>
                <td class="px-2 py-1.5 text-right">
                  {{ formatNaira(denominationTotal) }}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>

        <div>
          <h4 class="mb-2 text-sm font-semibold">Analysis of other contributions</h4>
          <table class="min-w-full text-sm">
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
                <td class="px-2 py-1.5 text-right">Total other contributions</td>
                <td class="px-2 py-1.5 text-right">{{ formatNaira(otherTotal) }}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>

      <div class="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label class="text-xs"
          >Service date
          <input
            v-model="form.service_date"
            type="date"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <label class="text-xs"
          >Cash available before bank (₦)
          <input
            v-model="form.cash_before_bank"
            type="number"
            step="0.01"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <label class="text-xs"
          >Bank balance (₦)
          <input
            v-model="form.bank_balance"
            type="number"
            step="0.01"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <div class="rounded-lg border border-gray-200 p-2 text-xs dark:border-gray-800">
          <p class="text-gray-500">Total cash available</p>
          <p class="text-base font-semibold">{{ formatNaira(totalCash) }}</p>
        </div>
        <label class="text-xs"
          >Prepared by
          <input
            v-model="form.prepared_by_name"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <label class="text-xs"
          >Treasurer
          <input
            v-model="form.treasurer_name"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
        <label class="text-xs"
          >Witness
          <input
            v-model="form.witness_name"
            class="mt-1 w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </label>
      </div>
    </div>
  </section>
</template>
