<script setup lang="ts">
/**
 * People hub tabs (People / Household).
 *
 * One shared tab bar so the two lists read as one hub. The active tab
 * is set by the page; the dashboard shows the same bar with neither tab
 * active. Navigation is plain route links.
 */
defineProps<{
  active: 'dashboard' | 'people' | 'households'
}>()

const tabs = [
  { label: 'Dashboard', to: '/people/dashboard', key: 'dashboard' },
  { label: 'People', to: '/people', key: 'people' },
  { label: 'Household', to: '/households', key: 'households' },
] as const
</script>

<template>
  <nav
    aria-label="People hub"
    class="mb-4 flex gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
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
