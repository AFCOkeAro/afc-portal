<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import ProgrammeReportView from '~/components/ProgrammeReportView.vue'

definePageMeta({ middleware: 'staff' })
</script>

<template>
  <div>
    <PageHeader
      title="Programme reports"
      description="Special programmes — Easter Retreat, December Retreat, October Rally and historical programme sheets with dates, attendance breakdown, blessings and total cost."
    />
    <SectionHubTabs group="reports" active="/reports/programmes" />
    <ProgrammeReportView />
  </div>
</template>
