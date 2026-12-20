<script setup lang="ts">
const route = useRoute()
const id = String(route.params.id ?? '')
await navigateTo(`/events/${id}/print-queue`, { replace: true })
</script>

<template>
  <div />
</template>
