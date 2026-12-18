<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const route = useRoute()
const requested = typeof route.query.module === 'string' ? route.query.module : ''
if (requested === 'youth') {
  await navigateTo('/youth/documents', { replace: true })
} else if (requested === 'events') {
  await navigateTo('/events/documents', { replace: true })
}
</script>

<template>
  <div>
    <DocumentsLibrary module="church_office">
      <template #tabs>
        <SectionHubTabs group="office" active="/documents" />
      </template>
    </DocumentsLibrary>
  </div>
</template>
