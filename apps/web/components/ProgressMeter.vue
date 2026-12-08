<script setup lang="ts">
import { chartColor, type ChartAccent } from '~/utils/charts'

/**
 * Stacked progress meter (dashboard-progress template, dependency-free).
 *
 * One bar split into labelled segments with the headline figure beside it.
 */
const props = withDefaults(
  defineProps<{
    segments: Array<{ label: string; value: number; accent?: ChartAccent }>
    headline?: string
    hint?: string
  }>(),
  { headline: '', hint: '' },
)

const total = computed(() => {
  let sum = 0
  for (const segment of props.segments) sum += segment.value
  return sum
})

const labelText = computed(() => {
  const parts: string[] = []
  for (const segment of props.segments) parts.push(`${segment.label}: ${segment.value}`)
  return parts.join(', ')
})
</script>

<template>
  <div>
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <p
        v-if="headline"
        class="text-2xl font-bold tabular-nums text-gray-900 dark:text-white"
      >
        {{ headline }}
      </p>
      <p v-if="hint" class="text-xs text-gray-500 dark:text-gray-400">{{ hint }}</p>
    </div>
    <div
      class="mt-2 flex h-4 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
      role="img"
      :aria-label="labelText"
    >
      <div
        v-for="(segment, index) in segments"
        :key="segment.label"
        class="h-full"
        :style="{
          width: `${total > 0 ? (segment.value / total) * 100 : 0}%`,
          background: chartColor(index, segment.accent),
        }"
        :title="`${segment.label}: ${segment.value}`"
      />
    </div>
    <ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
      <li
        v-for="(segment, index) in segments"
        :key="segment.label"
        class="flex items-center gap-1.5"
      >
        <span
          class="inline-block size-2.5 rounded-full"
          :style="{ background: chartColor(index, segment.accent) }"
          aria-hidden="true"
        />
        <span class="text-gray-600 dark:text-gray-300">{{ segment.label }}</span>
        <span class="font-semibold tabular-nums text-gray-900 dark:text-white">
          {{ segment.value }}
        </span>
        <span v-if="total > 0" class="tabular-nums text-gray-400">
          ({{ Math.round((segment.value / total) * 100) }}%)
        </span>
      </li>
    </ul>
  </div>
</template>
