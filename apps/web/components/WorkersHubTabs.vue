<script setup lang="ts">
/**
 * Workers hub tabs (restructure Phase 2): Directory + Claims.
 *
 * Claims stays capability-gated on worker_claims:read; the directory uses
 * the normal people:read gate. Plain route links, no new state.
 */
import { COLLECTIONS } from '@afc/shared'

defineProps<{
  active: 'directory' | 'claims'
}>()

const permissions = usePermissions()
const tabs = computed(() => {
  const items = [{ label: 'Directory', to: '/workers', key: 'directory' }]
  if (permissions.can(COLLECTIONS.workerClaims, 'read')) {
    items.push({ label: 'Claims', to: '/workers/claims', key: 'claims' })
  }
  return items
})
</script>

<template>
  <nav
    aria-label="Workers hub"
    class="mb-4 flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
  >
    <UButton
      v-for="tab in tabs"
      :key="tab.key"
      :to="tab.to"
      size="sm"
      :variant="active === tab.key ? 'soft' : 'ghost'"
      :color="active === tab.key ? 'primary' : 'neutral'"
      :label="tab.label"
    />
  </nav>
</template>
