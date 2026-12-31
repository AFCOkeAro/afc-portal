<script setup lang="ts">
interface BranchSetting {
  branch: string
  branch_name: string
  pays_intervention: boolean
}

const api = useApi()
const branchSettingSearch = ref('')
const savingSettingBranch = ref('')
const formError = ref('')

const { data: settingData, refresh: refreshSettings } = await useAsyncData(
  'finance-branch-settings-page',
  () =>
    api.get<{ data: BranchSetting[]; meta?: { can_manage?: boolean } }>(
      '/api/finance/branch-settings',
    ),
)
const branchSettings = computed<BranchSetting[]>(() => settingData.value?.data ?? [])
const canManageIntervention = computed(() => Boolean(settingData.value?.meta?.can_manage))
const filteredBranchSettings = computed(() => {
  const query = branchSettingSearch.value.trim().toLowerCase()
  if (!query) return branchSettings.value
  return branchSettings.value.filter((row: BranchSetting) =>
    row.branch_name.toLowerCase().includes(query),
  )
})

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
</script>

<template>
  <div class="grid gap-4">
    <UCard>
      <template #header>
        <div>
          <h2 class="font-semibold">Branch settings</h2>
          <p class="text-xs text-gray-500">
            Branches that pay intervention funds have 10% of monthly Tithes &amp; Offering
            auto-added to remittances (currently Olomowewe). Only an area admin or area
            treasurer can change this setting.
          </p>
        </div>
      </template>
      <UAlert
        v-if="!canManageIntervention"
        color="info"
        variant="subtle"
        title="Read-only"
        description="Only an area admin or area treasurer can change the intervention-fund setting."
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
              :disabled="!canManageIntervention || savingSettingBranch === row.branch"
              @change="saveIntervention(row.branch, !row.pays_intervention)"
            />
            Pays intervention funds monthly
          </label>
        </div>
      </div>
      <p v-else class="mt-3 text-xs text-gray-500">No matching branch.</p>
    </UCard>
  </div>
</template>
