<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'

/**
 * Legacy Account codes URL now reads the imported Treasury workbook chart —
 * identical to /finance?tab=chart — so the two pages always tally.
 */
definePageMeta({ middleware: 'staff' })
</script>

<template>
  <div>
    <PageHeader
      title="Account codes"
      description="Imported chart of accounts from the Treasury workbooks — the same register as Finance → Chart of accounts."
    />
    <SectionHubTabs group="finance" active="/finance/account-codes" />
    <FinanceRealChart />
  </div>
</template>
