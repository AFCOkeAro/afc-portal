<script setup lang="ts">
definePageMeta({ middleware: 'staff' })

const route = useRoute()
const isBareList = computed(() => route.path.replace(/\/$/, '') === '/campus/students')
if (isBareList.value) {
  await navigateTo('/youth/trackers/undergraduate', { replace: true })
}
</script>

<template>
  <div v-if="isBareList" />
  <NuxtPage v-else />
</template>
