<script setup lang="ts">
/**
 * Deep-link alias for Admin → Approval Flow (restructure Phase 3).
 * The canonical page lives at /admin/approvals.
 */
definePageMeta({ middleware: 'staff' })

const route = useRoute()
await navigateTo(
  { path: '/admin/approvals', query: route.query },
  { replace: true, redirectCode: 301 },
)
</script>

<template>
  <div />
</template>
