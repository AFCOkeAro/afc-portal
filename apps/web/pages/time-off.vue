<script setup lang="ts">
/** Old Time Off route now redirects to the Leave section (Dec 2026). */
const route = useRoute()
await navigateTo({ path: '/leave', query: route.query }, { replace: true })
</script>

<template>
  <div />
</template>
