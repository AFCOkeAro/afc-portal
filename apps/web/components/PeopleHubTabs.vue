<script setup lang="ts">
/**
 * People hub tabs (Dashboard / People / Household).
 *
 * One shared tab bar so the hub reads as one surface: the dashboard for
 * figures, maps and recents, the two lists for the rosters. The active tab
 * is set by the page; navigation is plain route links.
 */
defineProps<{
  active: 'dashboard' | 'people' | 'households' | 'map'
}>()

const tabs = [
  { label: 'Dashboard', to: '/people/dashboard', key: 'dashboard' },
  { label: 'People', to: '/people', key: 'people' },
  { label: 'Household', to: '/households', key: 'households' },
  { label: 'Map', to: '/map', key: 'map' },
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
