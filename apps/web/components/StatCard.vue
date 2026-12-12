<script setup lang="ts">
const props = withDefaults(
  defineProps<{
    label: string
    value: string | number | null
    hint?: string
    /** Optional drill-down: the card links to its record list. */
    to?: string
  }>(),
  { hint: undefined, to: undefined },
)

/** Board convention (Dec 2026): thousands carry comma separators. Numbers
 * are formatted here; string values (money strings from the server) already
 * carry their own formatting and pass through untouched. */
const displayValue = computed((): string => {
  if (typeof props.value === 'number' && Number.isFinite(props.value)) {
    return props.value.toLocaleString('en-US')
  }
  return props.value == null ? '—' : String(props.value)
})
</script>

<template>
  <component
    :is="to ? 'NuxtLink' : 'div'"
    :to="to"
    class="block rounded-lg border border-gray-200 bg-white p-3 sm:p-4 transition dark:border-gray-800 dark:bg-gray-900"
    :class="
      to
        ? 'hover:border-primary-300 hover:bg-gray-50 dark:hover:border-primary-700 dark:hover:bg-gray-900/60'
        : ''
    "
  >
    <p class="text-xs text-gray-500 sm:text-sm dark:text-gray-400">{{ label }}</p>
    <p
      class="mt-1 text-xl font-semibold tabular-nums text-gray-900 sm:text-2xl dark:text-white"
    >
      {{ displayValue }}
    </p>
    <p v-if="hint" class="mt-1 text-[10px] text-gray-500 sm:text-xs dark:text-gray-400">
      {{ hint }}
    </p>
  </component>
</template>
