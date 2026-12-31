<script setup lang="ts">
import AnnualReportWorkspace from '~/components/AnnualReportWorkspace.vue'

definePageMeta({ middleware: 'staff' })
</script>

<template>
  <AnnualReportWorkspace view="quarters" />
</template>
