<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })
</script>

<template>
  <div>
    <DocumentsLibrary module="events">
      <template #tabs>
        <SectionHubTabs group="events" active="/events/documents" />
      </template>
    </DocumentsLibrary>
  </div>
</template>
