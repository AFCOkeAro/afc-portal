<script setup lang="ts">
import { formatNaira, formatSignedNaira } from '~/utils/finance-real'

interface BankAccount {
  id: string
  bank_name: string
  account_name: string | null
  account_number: string | null
  opening_balance?: number | string | null
}
interface StatementLine {
  date: string | null
  transaction_no: string | null
  details: string | null
  withdrawal: number
  deposit: number
}
interface Statement {
  id: string
  bank_account: string
  period_month: string
  opening_balance: number
  transaction_from: string | null
  transaction_to: string | null
  remittance_paid_next_month: number | null
  source: 'manual' | 'csv' | 'excel'
  status: 'draft' | 'confirmed'
  lines: StatementLine[]
  closing_balance: number
}
interface ReconciliationPayload {
  data: {
    branch: string
    month: string
    bank_accounts: BankAccount[]
    statements: Statement[]
    reconciliation: {
      balance_per_bank_statement: number
      balance_per_financial_statement: number
      difference: number
      remittance_paid_next_month: number
      auto_remittance: number
      remittance_overridden: boolean
      unreconciled_difference: number
    }
    meta: { formula_version: string | null }
  }
}

const api = useApi()
const { branchOptions } = useBranchOptions({ finance: true })
const now = new Date()
const branch = ref('')
const month = ref(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`)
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
  'finance-bank-reconciliation',
  () =>
    branch.value
      ? api.get<ReconciliationPayload>('/api/finance/bank-reconciliation', {
          query: query.value,
        })
      : Promise.resolve(null),
  { watch: [query] },
)

const payload = computed(() => data.value?.data ?? null)
const accounts = computed(() => payload.value?.bank_accounts ?? [])
const statements = computed(() => payload.value?.statements ?? [])
const reconciliation = computed(() => payload.value?.reconciliation ?? null)
const selectedAccountId = ref('')
watch(
  accounts,
  (list: BankAccount[]) => {
    if (
      list.length > 0 &&
      !list.some((row: BankAccount) => row.id === selectedAccountId.value)
    ) {
      selectedAccountId.value = list[0]?.id ?? ''
    }
  },
  { immediate: true },
)
const selectedAccount = computed(
  () =>
    accounts.value.find((row: BankAccount) => row.id === selectedAccountId.value) ?? null,
)
const currentStatement = computed(
  () =>
    statements.value.find(
      (row: Statement) => row.bank_account === selectedAccountId.value,
    ) ?? null,
)

const form = reactive({
  id: '',
  opening_balance: '0',
  transaction_from: '',
  transaction_to: '',
  remittance_paid_next_month: '',
  source: 'manual' as 'manual' | 'csv' | 'excel',
  status: 'draft' as 'draft' | 'confirmed',
  lines: [] as StatementLine[],
})
const message = ref('')
const formError = ref('')
const saving = ref(false)
const importing = ref(false)

function hydrate(): void {
  const statement = currentStatement.value
  message.value = ''
  formError.value = ''
  if (statement) {
    form.id = statement.id
    form.opening_balance = String(statement.opening_balance ?? 0)
    form.transaction_from = statement.transaction_from ?? ''
    form.transaction_to = statement.transaction_to ?? ''
    form.remittance_paid_next_month =
      statement.remittance_paid_next_month === null ||
      statement.remittance_paid_next_month === undefined
        ? ''
        : String(statement.remittance_paid_next_month)
    form.source = statement.source
    form.status = statement.status
    form.lines = statement.lines.map((line: StatementLine) => ({
      date: line.date ?? '',
      transaction_no: line.transaction_no ?? '',
      details: line.details ?? '',
      withdrawal: Number(line.withdrawal ?? 0),
      deposit: Number(line.deposit ?? 0),
    }))
  } else {
    form.id = ''
    form.opening_balance = String(selectedAccount.value?.opening_balance ?? 0)
    form.transaction_from = ''
    form.transaction_to = ''
    form.remittance_paid_next_month = ''
    form.source = 'manual'
    form.status = 'draft'
    form.lines = []
  }
}
watch([selectedAccountId, currentStatement], hydrate, { immediate: true })

const computedClosing = computed(() => {
  const total = form.lines.reduce(
    (sum: number, line: StatementLine) =>
      sum + (Number(line.deposit ?? 0) || 0) - (Number(line.withdrawal ?? 0) || 0),
    Number(form.opening_balance ?? 0) || 0,
  )
  return Math.round((total + Number.EPSILON) * 100) / 100
})

function addLine(): void {
  form.lines.push({
    date: '',
    transaction_no: '',
    details: '',
    withdrawal: 0,
    deposit: 0,
  })
}
function removeLine(index: number): void {
  form.lines.splice(index, 1)
}

async function save(status: 'draft' | 'confirmed' = form.status): Promise<void> {
  if (!branch.value || !selectedAccountId.value) return
  saving.value = true
  formError.value = ''
  message.value = ''
  try {
    const body = {
      ...(form.id ? { id: form.id } : {}),
      branch: branch.value,
      bank_account: selectedAccountId.value,
      period_month: month.value,
      opening_balance: Number(form.opening_balance || 0),
      transaction_from: form.transaction_from || null,
      transaction_to: form.transaction_to || null,
      remittance_paid_next_month:
        String(form.remittance_paid_next_month).trim() === ''
          ? null
          : Number(form.remittance_paid_next_month),
      source: form.source,
      status,
      lines: form.lines.map((line: StatementLine) => ({
        date: line.date || null,
        transaction_no: line.transaction_no || null,
        details: line.details || null,
        withdrawal: Number(line.withdrawal || 0),
        deposit: Number(line.deposit || 0),
      })),
    }
    await api.post('/api/finance/bank-reconciliation', body)
    message.value = status === 'confirmed' ? 'Statement confirmed.' : 'Draft saved.'
    await refresh()
  } catch (cause) {
    formError.value = (cause as Error).message || 'Could not save the statement'
  } finally {
    saving.value = false
  }
}

async function removeStatement(): Promise<void> {
  if (!form.id) return
  if (!window.confirm('Delete this saved bank statement? This cannot be undone.')) return
  formError.value = ''
  try {
    await api.remove(`/api/finance/bank-reconciliation/${form.id}`)
    message.value = 'Statement deleted.'
    await refresh()
    hydrate()
  } catch (cause) {
    formError.value = (cause as Error).message || 'Could not delete the statement'
  }
}

async function importFile(event: Event): Promise<void> {
  const target = event.target as HTMLInputElement
  const file = target.files?.[0]
  if (!file) return
  importing.value = true
  formError.value = ''
  message.value = ''
  try {
    const base64 = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => {
        const result = String(reader.result ?? '')
        resolve(result.includes(',') ? result.slice(result.indexOf(',') + 1) : result)
      }
      reader.onerror = () => reject(new Error('Could not read the file'))
      reader.readAsDataURL(file)
    })
    const res = await api.post<{
      data: {
        rows: StatementLine[]
        opening_balance: number | null
        source: 'csv' | 'excel'
      }
    }>('/api/finance/bank-reconciliation/import', { filename: file.name, base64 })
    form.lines = res.data.rows.map((line: StatementLine) => ({
      date: line.date ?? '',
      transaction_no: line.transaction_no ?? '',
      details: line.details ?? '',
      withdrawal: Number(line.withdrawal ?? 0),
      deposit: Number(line.deposit ?? 0),
    }))
    if (res.data.opening_balance !== null && res.data.opening_balance !== undefined) {
      form.opening_balance = String(res.data.opening_balance)
    }
    form.source = res.data.source
    message.value = `Imported ${res.data.rows.length} transaction rows. Review and save.`
  } catch (cause) {
    formError.value = (cause as Error).message || 'Could not import the file'
  } finally {
    importing.value = false
    target.value = ''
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
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load bank reconciliation"
      :description="error.message"
    />

    <div v-if="reconciliation" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <div
        class="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
      >
        <p class="text-xs text-gray-500">Balance per bank statement</p>
        <p class="mt-1 text-lg font-semibold">
          {{ formatNaira(reconciliation.balance_per_bank_statement) }}
        </p>
      </div>
      <div
        class="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
      >
        <p class="text-xs text-gray-500">Balance per financial statement</p>
        <p class="mt-1 text-lg font-semibold">
          {{ formatNaira(reconciliation.balance_per_financial_statement) }}
        </p>
      </div>
      <div
        class="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
      >
        <p class="text-xs text-gray-500">Difference</p>
        <p class="mt-1 text-lg font-semibold">
          {{ formatSignedNaira(reconciliation.difference) }}
        </p>
      </div>
      <div
        class="rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
      >
        <p class="text-xs text-gray-500">Remittance paid next month</p>
        <p class="mt-1 text-lg font-semibold">
          {{ formatNaira(reconciliation.remittance_paid_next_month) }}
        </p>
        <p class="text-xs text-gray-500">
          Auto from financial statement: {{ formatNaira(reconciliation.auto_remittance) }}
          <span v-if="reconciliation.remittance_overridden">(manual override)</span>
        </p>
      </div>
    </div>
    <div
      v-if="reconciliation"
      class="rounded-xl border p-3 text-sm"
      :class="
        Math.abs(reconciliation.unreconciled_difference) < 0.01
          ? 'border-green-300 bg-green-50 text-green-900'
          : 'border-amber-300 bg-amber-50 text-amber-900'
      "
    >
      <strong>Unreconciled difference:</strong>
      {{ formatSignedNaira(reconciliation.unreconciled_difference) }}
      <span v-if="reconciliation.unreconciled_difference !== 0">
        — difference between bank statements and financial statement less current month
        remittance paid in the following month.</span
      >
      <span v-else> — bank statements and financial statement reconcile.</span>
    </div>

    <div
      v-if="!pending && accounts.length === 0"
      class="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"
    >
      No bank accounts are configured for this branch yet. Add them under Finance →
      Accounts → Bank accounts.
    </div>

    <div v-if="accounts.length > 0" class="flex flex-wrap gap-2">
      <button
        v-for="account in accounts"
        :key="account.id"
        class="rounded-lg border px-3 py-2 text-left text-xs transition"
        :class="
          selectedAccountId === account.id
            ? 'border-primary-500 bg-primary-50 text-primary-900 dark:bg-primary-950'
            : 'border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-900'
        "
        @click="selectedAccountId = account.id"
      >
        <span class="block font-semibold">{{ account.bank_name }}</span>
        <span class="block text-gray-500">{{
          account.account_number || account.account_name
        }}</span>
        <span
          v-if="statements.some((row: Statement) => row.bank_account === account.id)"
          class="mt-1 inline-block rounded bg-green-100 px-1.5 py-0.5 text-[10px] text-green-800"
          >Statement saved</span
        >
      </button>
    </div>

    <div
      v-if="selectedAccount"
      class="space-y-4 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900"
    >
      <div class="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 class="font-semibold">{{ selectedAccount.bank_name }} — {{ month }}</h3>
          <p class="text-xs text-gray-500">
            {{ selectedAccount.account_name }} ·
            {{ selectedAccount.account_number || 'No account number' }} · source:
            {{ form.source }} · status: {{ form.status }}
          </p>
        </div>
        <div class="flex flex-wrap gap-2">
          <UButton
            v-if="form.id"
            size="xs"
            color="error"
            variant="soft"
            label="Delete statement"
            @click="removeStatement"
          />
          <UButton
            size="xs"
            variant="soft"
            :loading="saving"
            label="Save draft"
            @click="save('draft')"
          />
          <UButton
            size="xs"
            :loading="saving"
            label="Confirm statement"
            @click="save('confirmed')"
          />
        </div>
      </div>

      <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <div>
          <label class="mb-1 block text-xs font-medium text-gray-500"
            >Opening balance</label
          >
          <input
            v-model="form.opening_balance"
            type="number"
            step="0.01"
            class="w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-gray-500"
            >Transactions from</label
          >
          <input
            v-model="form.transaction_from"
            type="date"
            class="w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-gray-500"
            >Transactions to</label
          >
          <input
            v-model="form.transaction_to"
            type="date"
            class="w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-gray-500"
            >Remittance paid next month (optional override)</label
          >
          <input
            v-model="form.remittance_paid_next_month"
            type="number"
            step="0.01"
            :placeholder="reconciliation ? `Auto ${reconciliation.auto_remittance}` : ''"
            class="w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm dark:border-gray-700 dark:bg-gray-950"
          />
        </div>
        <div>
          <label class="mb-1 block text-xs font-medium text-gray-500"
            >Import Excel / CSV</label
          >
          <input
            type="file"
            accept=".xlsx,.xls,.csv"
            class="w-full text-xs"
            :disabled="importing"
            @change="importFile"
          />
        </div>
      </div>

      <p
        v-if="message"
        class="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800 dark:bg-green-950 dark:text-green-200"
      >
        {{ message }}
      </p>
      <p
        v-if="formError"
        class="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200"
      >
        {{ formError }}
      </p>

      <div class="overflow-x-auto">
        <table
          v-table-standard
          class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
        >
          <thead>
            <tr class="text-left text-[11px] uppercase tracking-wide text-gray-500">
              <th class="px-2 py-1.5">Transaction date</th>
              <th class="px-2 py-1.5">Transaction no</th>
              <th class="px-2 py-1.5">Details</th>
              <th class="px-2 py-1.5">Withdrawal</th>
              <th class="px-2 py-1.5">Deposit</th>
              <th class="px-2 py-1.5 text-right">Running balance</th>
              <th class="px-2 py-1.5" />
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr class="bg-gray-50 font-medium dark:bg-gray-950">
              <td colspan="5" class="px-2 py-1.5">Opening balance</td>
              <td class="px-2 py-1.5 text-right">
                {{ formatNaira(form.opening_balance || 0) }}
              </td>
              <td />
            </tr>
            <tr v-for="(line, index) in form.lines" :key="index">
              <td class="px-1 py-1">
                <input
                  v-model="line.date"
                  placeholder="YYYY-MM-DD"
                  class="w-32 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-xs dark:border-gray-700"
                />
              </td>
              <td class="px-1 py-1">
                <input
                  v-model="line.transaction_no"
                  class="w-32 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-xs dark:border-gray-700"
                />
              </td>
              <td class="px-1 py-1">
                <input
                  v-model="line.details"
                  class="w-full min-w-48 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-xs dark:border-gray-700"
                />
              </td>
              <td class="px-1 py-1">
                <input
                  v-model.number="line.withdrawal"
                  type="number"
                  step="0.01"
                  class="w-28 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-right text-xs dark:border-gray-700"
                />
              </td>
              <td class="px-1 py-1">
                <input
                  v-model.number="line.deposit"
                  type="number"
                  step="0.01"
                  class="w-28 rounded border border-gray-200 bg-transparent px-1.5 py-1 text-right text-xs dark:border-gray-700"
                />
              </td>
              <td class="px-2 py-1 text-right text-xs">
                {{
                  formatNaira(
                    form.lines
                      .slice(0, index + 1)
                      .reduce(
                        (sum: number, row: StatementLine) =>
                          sum + (Number(row.deposit || 0) - Number(row.withdrawal || 0)),
                        Number(form.opening_balance || 0),
                      ),
                  )
                }}
              </td>
              <td class="px-1 py-1 text-right">
                <button
                  class="text-xs text-red-600 hover:underline"
                  @click="removeLine(index)"
                >
                  Remove
                </button>
              </td>
            </tr>
          </tbody>
          <tfoot>
            <tr class="font-semibold">
              <td colspan="5" class="px-2 py-2 text-right">Closing balance</td>
              <td class="px-2 py-2 text-right">{{ formatNaira(computedClosing) }}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <UButton
        size="xs"
        variant="soft"
        icon="i-lucide-plus"
        label="Add transaction line"
        @click="addLine"
      />
      <p class="text-xs text-gray-500">
        Template columns: Transaction Date, Transaction No, Transaction Details,
        Withdrawal, Deposit, Account Balance. Import supports Excel/CSV with these headers
        (or date, details, withdrawal, deposit).
      </p>
    </div>
  </section>
</template>
