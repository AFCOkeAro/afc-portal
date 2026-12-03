<script setup lang="ts">
withDefaults(
  defineProps<{
    label: string
    value: string | number | null
    hint?: string
  }>(),
  { hint: undefined },
)
</script>

<template>
  <div
    class="rounded-lg border border-gray-200 bg-white p-3 sm:p-4 dark:border-gray-800 dark:bg-gray-900"
  >
    <p class="text-xs text-gray-500 sm:text-sm dark:text-gray-400">{{ label }}</p>
    <p
      class="mt-1 text-xl font-semibold tabular-nums text-gray-900 sm:text-2xl dark:text-white"
    >
      {{ value ?? '—' }}
    </p>
    <p v-if="hint" class="mt-1 text-[10px] text-gray-500 sm:text-xs dark:text-gray-400">
      {{ hint }}
    </p>
  </div>
</template>
