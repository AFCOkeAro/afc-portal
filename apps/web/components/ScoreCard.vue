<script setup lang="ts">
import { CHART_COLORS, type ChartAccent } from '~/utils/charts'

/**
 * Colourful scorecard (dashboard-scorecard template, dependency-free).
 *
 * A headline figure on a tinted gradient with an optional delta pill and
 * sparkline. Wraps in a link when `to` is set so every figure stays one
 * tap from its filtered list.
 */
const props = withDefaults(
  defineProps<{
    label: string
    value: number | string
    hint?: string
    /** Signed change; rendered as an up/down pill. */
    delta?: number | null
    deltaSuffix?: string
    spark?: number[]
    accent?: ChartAccent
    to?: string
  }>(),
  { hint: '', delta: null, deltaSuffix: '', spark: () => [], accent: 'blue', to: '' },
)

const color = computed(() => CHART_COLORS[props.accent])

const sparkPath = computed(() => {
  const values = props.spark.filter((n) => Number.isFinite(n))
  if (values.length < 2) return ''
  const w = 120
  const h = 36
  const max = Math.max(...values)
  const min = Math.min(...values)
  const span = max - min || 1
  return values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * w
      const y = h - 4 - ((v - min) / span) * (h - 10)
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
})

const deltaUp = computed(() => (props.delta ?? 0) >= 0)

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
  <component :is="to ? 'NuxtLink' : 'div'" :to="to || undefined" class="block">
    <div
      class="relative overflow-hidden rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-800 dark:bg-gray-900"
    >
      <div
        class="pointer-events-none absolute inset-x-0 top-0 h-1"
        :style="{ background: `linear-gradient(90deg, ${color}, transparent)` }"
        aria-hidden="true"
      />
      <div
        class="pointer-events-none absolute -right-8 -top-8 size-28 rounded-full opacity-10"
        :style="{ background: color }"
        aria-hidden="true"
      />
      <p
        class="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400"
      >
        {{ label }}
      </p>
      <p class="mt-1 text-2xl font-bold tabular-nums text-gray-900 dark:text-white">
        {{ displayValue }}
      </p>
      <div class="mt-2 flex items-center justify-between gap-2">
        <p v-if="hint" class="min-w-0 truncate text-xs text-gray-500 dark:text-gray-400">
          {{ hint }}
        </p>
        <span
          v-if="delta !== null"
          class="inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold tabular-nums"
          :class="
            deltaUp
              ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'
              : 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'
          "
        >
          {{ deltaUp ? '▲' : '▼' }} {{ Math.abs(delta) }}{{ deltaSuffix }}
        </span>
      </div>
      <svg
        v-if="sparkPath"
        viewBox="0 0 120 36"
        class="mt-2 h-9 w-full"
        aria-hidden="true"
        preserveAspectRatio="none"
      >
        <path :d="sparkPath" fill="none" :stroke="color" stroke-width="2" />
      </svg>
    </div>
  </component>
</template>
