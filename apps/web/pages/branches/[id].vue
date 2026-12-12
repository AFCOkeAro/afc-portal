<script setup lang="ts">
/**
 * Branch profile (board request Dec 2026): the progress report — the old
 * detail page's data is all inside the profile payload now.
 */
definePageMeta({ middleware: 'staff' })
</script>

<template>
  <HierarchyProfileView />
</template>
