<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'

definePageMeta({ middleware: 'staff' })
</script>

<template>
  <div>
    <DocumentsLibrary module="youth">
      <template #tabs>
        <YouthHubTabs />
      </template>
    </DocumentsLibrary>
  </div>
</template>
