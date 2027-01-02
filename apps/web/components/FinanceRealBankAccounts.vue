<script setup lang="ts">
import { formatNaira } from '~/utils/finance-real'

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

const api = useApi()
const { confirm: confirmAction } = useConfirmDialog()
const { branchOptions, zoneOptions, areaOptions } = useBranchOptions({
  finance: true,
})

const bankLoading = ref(false)
const bankViewType = ref<'branch' | 'zone' | 'area'>('branch')
const bankViewTarget = ref('all')
const bankAccounts = ref<BankAccountOverviewRow[]>([])
const bankBalances = ref<BankScopeBalance[]>([])
const bankTotalOpening = ref(0)
const bankTotalCurrent = ref(0)
const bankError = ref('')
const bankSaving = ref(false)
const bankScopeType = ref<'branch' | 'zone' | 'area'>('branch')
const bankScopeId = ref('')
const bankForm = reactive({
  bank_name: '',
  account_name: '',
  account_number: '',
  opening_balance: '',
})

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

async function loadBankOverview(): Promise<void> {
  bankError.value = ''
  bankLoading.value = true
  try {
    const params: Record<string, string> = {}
    params.scope_type = bankViewType.value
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

watch(bankViewType, () => {
  bankViewTarget.value = 'all'
  void loadBankOverview()
})
watch(bankViewTarget, () => {
  void loadBankOverview()
})
watch(
  [bankScopeType, bankScopeOptions],
  () => {
    if (
      !bankScopeOptions.value.some(
        (option: { label: string; value: string }) => option.value === bankScopeId.value,
      )
    ) {
      bankScopeId.value = bankScopeOptions.value[0]?.value ?? ''
    }
  },
  { immediate: true },
)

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
    await loadBankOverview()
  } catch (cause) {
    bankError.value =
      (cause as { message?: string }).message ?? 'Could not save the bank account'
  } finally {
    bankSaving.value = false
  }
}

async function removeBankAccount(id: string): Promise<void> {
  const ok = await confirmAction({
    title: 'Remove bank account?',
    message:
      'This bank account will be removed from statements and available funds. This cannot be undone.',
    confirmLabel: 'Remove account',
  })
  if (!ok) return
  bankError.value = ''
  try {
    await api.remove(`/api/finance/bank-accounts/${id}`)
    await loadBankOverview()
  } catch (cause) {
    bankError.value =
      (cause as { message?: string }).message ?? 'Could not remove the bank account'
  }
}

onMounted(() => {
  void loadBankOverview()
})
</script>

<template>
  <div class="grid gap-4">
    <UCard>
      <template #header>
        <div>
          <h2 class="font-semibold">Bank accounts</h2>
          <p class="text-xs text-gray-500">
            Branch, zone and area bank accounts stay visible here and flow into the
            monthly statement's Bank accounts section, available funds and current
            balance.
          </p>
        </div>
      </template>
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
    </UCard>

    <div class="grid gap-3 sm:grid-cols-3">
      <div class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800">
        <p class="text-xs uppercase tracking-wide text-gray-500">Accounts listed</p>
        <p class="font-semibold">{{ bankAccounts.length }}</p>
        <p class="text-xs text-gray-500">{{ bankBalances.length }} scope level(s)</p>
      </div>
      <div class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800">
        <p class="text-xs uppercase tracking-wide text-gray-500">
          Configured opening balances
        </p>
        <p class="font-semibold">{{ formatNaira(bankTotalOpening) }}</p>
      </div>
      <div class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800">
        <p class="text-xs uppercase tracking-wide text-gray-500">Current bank balance</p>
        <p class="font-semibold">{{ formatNaira(bankTotalCurrent) }}</p>
        <p class="text-xs text-gray-500">From the latest recorded monthly summary</p>
      </div>
    </div>

    <UCard>
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold">Configured accounts</h2>
          <span class="text-xs text-gray-500">{{ bankAccounts.length }} account(s)</span>
        </div>
      </template>
      <p v-if="bankError" class="text-sm text-red-600">{{ bankError }}</p>
      <div
        v-if="bankLoading"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-6"
      >
        <UIcon name="i-lucide-loader-circle" class="size-5 animate-spin text-gray-400" />
      </div>
      <EmptyState
        v-else-if="bankAccounts.length === 0"
        title="No bank account configured for this selection"
        description="Add a branch, zone or area bank account below."
      />
      <div
        v-else
        class="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-800"
      >
        <table v-table-standard class="min-w-full text-left text-xs">
          <thead class="bg-gray-50 dark:bg-gray-900/70">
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
    </UCard>

    <UCard>
      <template #header>
        <div>
          <h3 class="text-sm font-semibold">Add a bank account</h3>
          <p class="text-xs text-gray-500">
            Configure branch, zone and area accounts used in statements and available
            funds.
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
          <UInput v-model="bankForm.bank_name" class="w-40" placeholder="e.g. GTBank" />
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
