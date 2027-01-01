<script setup lang="ts">
/**
 * People hub tabs (Dashboard / People / Household / Map) + permission-gated
 * extras (Workers, Tags, Data import). One shared tab bar so the hub reads
 * as one surface; extras only render when the account holds the capability
 * the destination page needs.
 */
import { COLLECTIONS } from '@afc/shared'

defineProps<{
  active:
    | 'dashboard'
    | 'people'
    | 'households'
    | 'map'
    | 'workers'
    | 'tags'
    | 'imports'
    | string
}>()

const permissions = usePermissions()

const tabs = computed(() => {
  const canSeeHouseholds = permissions.can(COLLECTIONS.households, 'read')
  const base = [
    { label: 'Dashboard', to: '/people/dashboard', key: 'dashboard' },
    { label: 'People', to: '/people', key: 'people' },
    { label: 'Household', to: '/households', key: 'households' },
    { label: 'Map', to: '/map', key: 'map' },
  ].filter((entry) => entry.key !== 'households' || canSeeHouseholds)
  const extras = [
    {
      label: 'Workers',
      to: '/workers',
      key: 'workers',
      visible: permissions.can(COLLECTIONS.people, 'read'),
    },
    {
      label: 'Tags',
      to: '/tags',
      key: 'tags',
      visible: permissions.can(COLLECTIONS.people, 'update'),
    },
    {
      label: 'Data import',
      to: '/imports',
      key: 'imports',
      visible: permissions.can(COLLECTIONS.people, 'create'),
    },
  ]
  return [
    ...base,
    ...extras
      .filter((entry) => entry.visible)
      .map(({ label, to, key }) => ({ label, to, key })),
  ]
})
</script>

<template>
  <nav
    aria-label="People hub"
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
