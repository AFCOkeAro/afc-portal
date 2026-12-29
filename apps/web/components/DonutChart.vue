<script setup lang="ts">
import { chartColor, type ChartAccent } from '~/utils/charts'

/**
 * Donut chart with legend (dashboard template, dependency-free SVG).
 */
const props = withDefaults(
  defineProps<{
    segments: Array<{ label: string; value: number; accent?: ChartAccent; to?: string }>
    size?: number
    thickness?: number
    centerLabel?: string
  }>(),
  { size: 160, thickness: 26, centerLabel: '' },
)

const router = useRouter()

const total = computed(() => {
  let sum = 0
  for (const segment of props.segments) sum += segment.value
  return sum
})

function openLink(to?: string): void {
  if (to) void router.push(to)
}

const labelText = computed(() => {
  const parts: string[] = []
  for (const segment of props.segments) parts.push(`${segment.label}: ${segment.value}`)
  return parts.join(', ')
})

const rings = computed(() => {
  const radius = 50
  const circumference = 2 * Math.PI * radius
  let offset = 25
  return props.segments.map((segment, index) => {
    const fraction = total.value > 0 ? segment.value / total.value : 0
    const ring = {
      label: segment.label,
      value: segment.value,
      color: chartColor(index, segment.accent),
      to: segment.to,
      dasharray: `${(fraction * circumference).toFixed(2)} ${circumference.toFixed(2)}`,
      offset: (-offset * circumference) / 100,
      fraction: Math.round(fraction * 1000) / 10,
    }
    offset += fraction * 100
    return ring
  })
})
</script>

<template>
  <div class="flex flex-wrap items-center gap-4">
    <svg
      :width="size"
      :height="size"
      viewBox="0 0 120 120"
      role="img"
      :aria-label="labelText"
      class="-rotate-90"
    >
      <circle
        cx="60"
        cy="60"
        r="50"
        fill="none"
        class="stroke-gray-100 dark:stroke-gray-800"
        :stroke-width="thickness"
      />
      <circle
        v-for="ring in rings"
        :key="ring.label"
        cx="60"
        cy="60"
        r="50"
        fill="none"
        :stroke="ring.color"
        :stroke-width="thickness"
        :stroke-dasharray="ring.dasharray"
        :stroke-dashoffset="ring.offset"
        stroke-linecap="butt"
        :class="ring.to ? 'cursor-pointer' : ''"
        @click="openLink(ring.to)"
      >
        <title>{{ ring.label }}: {{ ring.value }} ({{ ring.fraction }}%)</title>
      </circle>
      <text
        v-if="centerLabel"
        x="60"
        y="60"
        text-anchor="middle"
        dominant-baseline="central"
        class="fill-gray-900 text-sm font-bold dark:fill-white"
        transform="rotate(90 60 60)"
      >
        {{ centerLabel }}
      </text>
    </svg>
    <ul class="min-w-36 flex-1 space-y-1.5 text-sm">
      <li v-for="ring in rings" :key="ring.label">
        <NuxtLink
          v-if="ring.to"
          :to="ring.to"
          class="flex items-center gap-2 rounded px-1 py-0.5 -mx-1 hover:bg-gray-50 hover:underline dark:hover:bg-gray-800"
        >
          <span
            class="inline-block size-3 shrink-0 rounded-sm"
            :style="{ background: ring.color }"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 truncate text-gray-600 dark:text-gray-300">
            {{ ring.label }}
          </span>
          <span class="shrink-0 font-semibold tabular-nums text-gray-900 dark:text-white">
            {{ ring.value }}
          </span>
        </NuxtLink>
        <div v-else class="flex items-center gap-2">
          <span
            class="inline-block size-3 shrink-0 rounded-sm"
            :style="{ background: ring.color }"
            aria-hidden="true"
          />
          <span class="min-w-0 flex-1 truncate text-gray-600 dark:text-gray-300">
            {{ ring.label }}
          </span>
          <span class="shrink-0 font-semibold tabular-nums text-gray-900 dark:text-white">
            {{ ring.value }}
          </span>
        </div>
      </li>
    </ul>
  </div>
</template>
