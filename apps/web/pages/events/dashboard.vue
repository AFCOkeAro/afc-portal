<script setup lang="ts">
/**
 * Deep-link redirect (Dec 2026): the Programs dashboard merged into the
 * programmes list — /events now opens with the dashboard strip on top and
 * the click-through list below. The old /events/dashboard URL resolves
 * here so bookmarks keep working.
 */
definePageMeta({ middleware: 'staff' })

const route = useRoute()

await navigateTo(
  { path: '/events', query: { ...route.query } },
  { replace: true, redirectCode: 301 },
)
</script>

<template>
  <div />
</template>
