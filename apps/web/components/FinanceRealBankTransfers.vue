<script setup lang="ts">
import { FINANCE_QUARTERS, financeQuarterLabel, type FinanceQuarter } from '@afc/shared'
import { formatNaira } from '~/utils/finance-real'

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
const { branchOptions, areaOptions } = useBranchOptions({ finance: true })
const todayIso = new Date().toISOString().slice(0, 10)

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
const transferError = ref('')
const transferNotice = ref('')
const lastTransferDefaults = ref<{
  scope_type: 'branch' | 'area'
  scope_id: string
  transfer_date: string
  kind: 'bank_withdrawal' | 'cash_lodgement'
} | null>(null)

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
  data: transferData,
  pending: transfersPending,
  refresh: refreshTransfers,
} = await useAsyncData(
  'finance-bank-transfers-list',
  () =>
    api.get<{ data: TransferRow[]; meta: { total: number } }>('/api/finance/transfers', {
      query: listQuery.value,
    }),
  { watch: [listQuery] },
)
const transferRows = computed<TransferRow[]>(() => transferData.value?.data ?? [])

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
  transferNotice.value = ''
  const remembered = lastTransferDefaults.value
  Object.assign(transferForm, {
    scope_type: remembered?.scope_type ?? scopeType.value,
    scope_id:
      remembered?.scope_id ??
      (scopeId.value !== 'all'
        ? scopeId.value
        : (transferScopeOptions.value[0]?.value ?? '')),
    transfer_date: remembered?.transfer_date ?? todayIso,
    kind: remembered?.kind ?? 'bank_withdrawal',
    amount: '',
    reference: '',
    note: '',
  })
  showTransferForm.value = true
  void loadAvailableFunds()
}
async function saveTransfer(keepOpen = false): Promise<void> {
  transferError.value = ''
  transferNotice.value = ''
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
    const defaults = {
      scope_type: transferForm.scope_type,
      scope_id: transferForm.scope_id,
      transfer_date: transferForm.transfer_date,
      kind: transferForm.kind,
    }
    lastTransferDefaults.value = defaults
    if (keepOpen) {
      transferNotice.value =
        'Transfer saved. Record another with the same scope, date and type.'
      Object.assign(transferForm, { ...defaults, amount: '', reference: '', note: '' })
      await refreshTransfers()
      void loadAvailableFunds()
      return
    }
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
</script>

<template>
  <div class="grid gap-4">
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
        <UButton
          label="Refresh"
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          @click="refreshTransfers()"
        />
        <UButton
          label="Record transfer"
          icon="i-lucide-arrow-right-left"
          @click="openCreateTransfer"
        />
      </div>
      <p class="mt-2 text-xs text-gray-500">
        Record transfers between bank and cash. Withdrawals add to cash and reduce bank;
        lodgements do the opposite. Available funds are shown before saving.
      </p>
    </UCard>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold">Bank withdrawals and cash lodgements</h2>
            <p class="text-xs text-gray-500">
              {{ transferRows.length }} entry(ies) in these filters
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
        v-if="transferError && !showTransferForm"
        class="mb-3"
        color="error"
        variant="subtle"
        :description="transferError"
      />
      <div
        v-if="transfersPending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-6"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <EmptyState
        v-else-if="transferRows.length === 0"
        title="No bank withdrawals or cash lodgements"
        description="Record a transfer when cash is withdrawn from bank or lodged to bank."
      />
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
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
        <UAlert
          v-if="transferNotice"
          class="mb-3"
          color="success"
          variant="subtle"
          :title="transferNotice"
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
            color="neutral"
            variant="outline"
            label="Save & add another"
            :loading="savingTransfer"
            :disabled="savingTransfer"
            @click="saveTransfer(true)"
          />
          <UButton
            label="Save transfer"
            :loading="savingTransfer"
            :disabled="savingTransfer"
            @click="saveTransfer(false)"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
