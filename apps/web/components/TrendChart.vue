<script setup lang="ts">
import { chartColor, type ChartAccent } from '~/utils/charts'

/**
 * Multi-series trend chart (dashboard-comparison template, dependency-free).
 *
 * Area-filled lines with dots and a shared dashed zero/grid baseline.
 */
const props = withDefaults(
  defineProps<{
    series: Array<{
      label: string
      values: number[]
      accent?: ChartAccent
      dashed?: boolean
    }>
    labels: string[]
    height?: number
  }>(),
  { height: 200 },
)

const W = 600
const H = 200
const PAD = { left: 26, right: 26, top: 12, bottom: 26 }

const max = computed(() => {
  let peak = 0
  for (const s of props.series) for (const v of s.values) peak = Math.max(peak, v)
  return peak > 0 ? peak * 1.15 : 1
})

const labelText = computed(() => {
  const parts: string[] = []
  for (const s of props.series) parts.push(`${s.label}: ${s.values.join(', ')}`)
  return parts.join('; ')
})

function points(values: number[]): string {
  const innerW = W - PAD.left - PAD.right
  const innerH = H - PAD.top - PAD.bottom
  return values
    .map((v, i) => {
      const x =
        PAD.left + (values.length === 1 ? innerW / 2 : (i / (values.length - 1)) * innerW)
      const y = PAD.top + innerH - (Math.max(0, v) / max.value) * innerH
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
}

function area(values: number[]): string {
  const base = H - PAD.bottom
  const line = points(values)
  if (!line) return ''
  const [first, last] = [line.split(' ')[0], line.split(' ').slice(-1)[0]]
  return `M${first?.split(',')[0]},${base} L${line.replaceAll(' ', ' L')} L${last?.split(',')[0]},${base} Z`
}

const ticks = computed(() => {
  const shown = props.labels.filter(
    (_, i) => i % Math.ceil(props.labels.length / 6) === 0,
  )
  return shown
})

function tickX(index: number): number {
  const innerW = W - PAD.left - PAD.right
  return PAD.left + (index / Math.max(1, props.labels.length - 1)) * innerW
}
</script>

<template>
  <div>
    <svg
      :viewBox="`0 0 ${W} ${H}`"
      class="h-auto w-full"
      role="img"
      :aria-label="labelText"
    >
      <line
        :x1="PAD.left"
        :x2="W - PAD.right"
        :y1="H - PAD.bottom"
        :y2="H - PAD.bottom"
        class="stroke-gray-200 dark:stroke-gray-700"
        stroke-width="1"
      />
      <template v-for="(s, si) in series" :key="s.label">
        <path :d="area(s.values)" :fill="chartColor(si, s.accent)" opacity="0.14" />
        <polyline
          :points="points(s.values)"
          fill="none"
          :stroke="chartColor(si, s.accent)"
          stroke-width="2.5"
          stroke-linejoin="round"
          stroke-linecap="round"
          :stroke-dasharray="s.dashed ? '6 4' : undefined"
        />
        <circle
          v-for="(v, i) in s.values"
          :key="`${s.label}-${i}`"
          :cx="
            W && s.values.length === 1
              ? W / 2
              : PAD.left +
                (i / Math.max(1, s.values.length - 1)) * (W - PAD.left - PAD.right)
          "
          :cy="
            PAD.top +
            (H - PAD.top - PAD.bottom) -
            (Math.max(0, v) / max) * (H - PAD.top - PAD.bottom)
          "
          r="3"
          :fill="chartColor(si, s.accent)"
        >
          <title>{{ s.label }} · {{ labels[i] ?? '' }}: {{ v }}</title>
        </circle>
      </template>
      <text
        v-for="(label, i) in ticks"
        :key="`${label}-${i}`"
        :x="tickX(i * Math.ceil(labels.length / 6))"
        :y="H - 8"
        text-anchor="middle"
        class="fill-gray-400 text-[11px]"
      >
        {{ label }}
      </text>
    </svg>
    <ul v-if="series.length > 1" class="mt-1 flex flex-wrap gap-3 text-xs">
      <li v-for="(s, si) in series" :key="s.label" class="flex items-center gap-1.5">
        <span
          class="inline-block h-1 w-5 rounded-full"
          :style="{ background: chartColor(si, s.accent) }"
          aria-hidden="true"
        />
        <span class="text-gray-600 dark:text-gray-300">{{ s.label }}</span>
      </li>
    </ul>
  </div>
</template>
