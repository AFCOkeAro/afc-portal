<script setup lang="ts">
/**
 * Legacy Group & Department purse URL. The full purse now lives inside each
 * group/department page (Purse tab) so it is never outside the group.
 */
definePageMeta({ middleware: 'staff' })
const route = useRoute()
const department =
  typeof route.query.department === 'string' ? route.query.department : ''
await navigateTo(department ? `/departments/${department}?tab=purse` : '/departments', {
  replace: true,
})
</script>

<template>
  <div />
</template>
