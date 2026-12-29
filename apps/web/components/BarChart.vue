<script setup lang="ts">
import { chartColor, type ChartAccent } from '~/utils/charts'

/**
 * Vertical bar chart (dashboard template, dependency-free SVG).
 *
 * Bars scale to the largest value; each bar links out when `to` is set.
 */
const props = withDefaults(
  defineProps<{
    items: Array<{ label: string; value: number; to?: string; accent?: ChartAccent }>
    height?: number
    format?: (value: number) => string
  }>(),
  { height: 180, format: (value: number) => String(value) },
)

const max = computed(() => {
  let peak = 1
  for (const item of props.items) peak = Math.max(peak, item.value)
  return peak
})

const labelText = computed(() => {
  const parts: string[] = []
  for (const item of props.items) parts.push(`${item.label}: ${props.format(item.value)}`)
  return parts.join(', ')
})

function barColor(index: number, accent?: ChartAccent): string {
  return chartColor(index, accent)
}

function barHeight(value: number): number {
  return Math.max(value > 0 ? 6 : 2, (value / max.value) * (props.height - 44))
}

// Resolve NuxtLink up front: a string `:is="'NuxtLink'"` does not resolve
// via Nuxt's auto-imports in a dynamic component, so drill links rendered
// as inert unknown elements. (Found in Chromium Dec 2026.)
const linkComponent = resolveComponent('NuxtLink')
</script>

<template>
  <div
    class="flex items-end gap-2 overflow-x-auto pb-1"
    :style="{ height: `${height}px` }"
    role="img"
    :aria-label="labelText"
  >
    <component
      :is="item.to ? linkComponent : 'div'"
      v-for="(item, index) in items"
      :key="item.label"
      :to="item.to"
      class="flex min-w-12 flex-1 flex-col items-center justify-end gap-1"
      :class="
        item.to
          ? 'cursor-pointer rounded-t hover:bg-gray-50 dark:hover:bg-gray-800/60'
          : ''
      "
      :title="`${item.label}: ${format(item.value)}${item.to ? ' — open list' : ''}`"
    >
      <span class="text-xs font-semibold tabular-nums text-gray-700 dark:text-gray-200">
        {{ format(item.value) }}
      </span>
      <div
        class="w-full max-w-14 rounded-t-md"
        :style="{
          height: `${barHeight(item.value)}px`,
          background: `linear-gradient(180deg, ${barColor(index, item.accent)}, ${barColor(index, item.accent)}88)`,
        }"
      />
      <span class="max-w-full truncate text-[11px] text-gray-500 dark:text-gray-400">
        {{ item.label }}
      </span>
    </component>
  </div>
</template>
