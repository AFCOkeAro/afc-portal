<script setup lang="ts">
/** Page heading with an optional action slot. Shared by every staff page. */
const props = defineProps<{
  title: string
  description?: string
}>()

useHead({
  title: computed(() => props.title),
})
</script>

<template>
  <div class="mb-4 flex flex-wrap items-start justify-between gap-3 sm:mb-6 sm:gap-4">
    <div class="min-w-0">
      <h1
        class="text-xl font-semibold tracking-tight text-gray-900 sm:text-2xl dark:text-white"
      >
        {{ title }}
      </h1>
      <p v-if="description" class="mt-1 text-sm text-gray-500 dark:text-gray-400">
        {{ description }}
      </p>
    </div>
    <div
      class="flex w-full max-w-full flex-wrap items-center gap-2 sm:w-auto sm:justify-end"
    >
      <slot name="actions" />
    </div>
  </div>
</template>
