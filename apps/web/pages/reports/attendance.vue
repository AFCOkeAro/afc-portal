<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })
</script>

<template>
  <div>
    <AttendanceReportView>
      <template #tabs>
        <SectionHubTabs group="reports" active="/reports/attendance" />
      </template>
    </AttendanceReportView>
  </div>
</template>
