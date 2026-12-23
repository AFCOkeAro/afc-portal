<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import FinanceAccountCodesPanel from '~/components/FinanceAccountCodesPanel.vue'

/** Finance account codes / chart of accounts (restructure Phase 2). */
definePageMeta({ middleware: 'staff' })
</script>

<template>
  <div>
    <PageHeader
      title="Account codes"
      description="Shared chart of accounts for finance reports, budgets and event finance."
    />
    <SectionHubTabs group="finance" active="/finance/account-codes" />
    <FinanceAccountCodesPanel />
  </div>
</template>
