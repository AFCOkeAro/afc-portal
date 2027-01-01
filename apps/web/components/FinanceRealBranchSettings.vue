<script setup lang="ts">
interface BranchSetting {
  branch: string
  branch_name: string
  pays_intervention: boolean
  opening_cash_balance: number
}

const api = useApi()
const branchSettingSearch = ref('')
const savingSettingBranch = ref('')
const savingOpeningCashBranch = ref('')
const openingCashDrafts = ref<Record<string, string | undefined>>({})
const formError = ref('')

const { data: settingData, refresh: refreshSettings } = await useAsyncData(
  'finance-branch-settings-page',
  () =>
    api.get<{
      data: BranchSetting[]
      meta?: { can_manage?: boolean; can_manage_opening_cash?: boolean }
    }>('/api/finance/branch-settings'),
)
const branchSettings = computed<BranchSetting[]>(() => settingData.value?.data ?? [])
const canManageIntervention = computed(() => Boolean(settingData.value?.meta?.can_manage))
const canManageOpeningCash = computed(() =>
  Boolean(settingData.value?.meta?.can_manage_opening_cash),
)
const filteredBranchSettings = computed(() => {
  const query = branchSettingSearch.value.trim().toLowerCase()
  if (!query) return branchSettings.value
  return branchSettings.value.filter((row: BranchSetting) =>
    row.branch_name.toLowerCase().includes(query),
  )
})

function openingCashValue(row: BranchSetting): string {
  return openingCashDrafts.value[row.branch] ?? String(row.opening_cash_balance ?? 0)
}
function setOpeningCashDraft(branch: string, value: string): void {
  openingCashDrafts.value = { ...openingCashDrafts.value, [branch]: value }
}

async function saveIntervention(branch: string, pays: boolean): Promise<void> {
  formError.value = ''
  savingSettingBranch.value = branch
  try {
    await api.patch('/api/finance/branch-settings', {
      branch,
      pays_intervention: pays,
    })
    await refreshSettings()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ??
      'Could not update the intervention branch setting'
  } finally {
    savingSettingBranch.value = ''
  }
}
async function saveOpeningCash(row: BranchSetting): Promise<void> {
  formError.value = ''
  const raw = openingCashValue(row).trim()
  const amount = Number(raw === '' ? 0 : raw)
  if (!Number.isFinite(amount) || amount < 0) {
    formError.value = 'Opening cash must be a zero or positive amount.'
    return
  }
  savingOpeningCashBranch.value = row.branch
  try {
    await api.patch('/api/finance/branch-settings', {
      branch: row.branch,
      opening_cash_balance: amount,
    })
    openingCashDrafts.value = {
      ...openingCashDrafts.value,
      [row.branch]: undefined,
    }
    await refreshSettings()
  } catch (cause) {
    formError.value =
      (cause as { message?: string }).message ??
      'Could not update the opening cash balance'
  } finally {
    savingOpeningCashBranch.value = ''
  }
}
</script>

<template>
  <div class="grid gap-4">
    <UCard>
      <template #header>
        <div>
          <h2 class="font-semibold">Branch settings</h2>
          <p class="text-xs text-gray-500">
            Branches that pay intervention funds have 10% of monthly Tithes &amp; Offering
            auto-added to remittances (currently Olomowewe). Opening cash is the branch
            cash on hand at the start of the live ledger and feeds available cash, expense
            and transfer checks, cash certificates and monthly summaries.
          </p>
        </div>
      </template>
      <UAlert
        v-if="!canManageIntervention && !canManageOpeningCash"
        color="info"
        variant="subtle"
        title="Read-only"
        description="Only an area admin or area treasurer can change the intervention setting. Finance users with branch update access can set opening cash."
      />
      <UAlert
        v-if="formError"
        class="mt-3"
        color="error"
        variant="subtle"
        :description="formError"
      />
      <UInput
        v-model="branchSettingSearch"
        placeholder="Search branches"
        icon="i-lucide-search"
        class="mt-3 max-w-md"
      />
      <div
        v-if="filteredBranchSettings.length"
        class="mt-3 max-h-[32rem] divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200 text-sm dark:divide-gray-800 dark:border-gray-800"
      >
        <div
          v-for="row in filteredBranchSettings"
          :key="row.branch"
          class="flex flex-wrap items-center justify-between gap-3 px-3 py-2"
        >
          <span class="font-medium">{{ row.branch_name }}</span>
          <div class="flex flex-wrap items-center gap-3">
            <div
              class="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300"
            >
              <label :for="`opening-cash-${row.branch}`">Opening cash (₦)</label>
              <UInput
                :id="`opening-cash-${row.branch}`"
                :model-value="openingCashValue(row)"
                type="number"
                min="0"
                step="0.01"
                size="xs"
                class="w-32"
                :disabled="
                  !canManageOpeningCash || savingOpeningCashBranch === row.branch
                "
                @update:model-value="setOpeningCashDraft(row.branch, String($event))"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                label="Save"
                :loading="savingOpeningCashBranch === row.branch"
                :disabled="
                  !canManageOpeningCash ||
                  savingOpeningCashBranch === row.branch ||
                  openingCashDrafts.value[row.branch] === undefined
                "
                @click="saveOpeningCash(row)"
              />
            </div>
            <label
              class="flex cursor-pointer items-center gap-2 text-xs text-gray-600 dark:text-gray-300"
            >
              <input
                type="checkbox"
                class="size-4 accent-primary-600"
                :checked="row.pays_intervention"
                :disabled="!canManageIntervention || savingSettingBranch === row.branch"
                @change="saveIntervention(row.branch, !row.pays_intervention)"
              />
              Pays intervention funds monthly
            </label>
          </div>
        </div>
      </div>
      <p v-else class="mt-3 text-xs text-gray-500">No matching branch.</p>
    </UCard>
  </div>
</template>
