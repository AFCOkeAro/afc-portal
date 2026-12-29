<script setup lang="ts">
import { chartColor, type ChartAccent } from '~/utils/charts'

/**
 * Cohort funnel bars (dashboard-cohort-funnel template, dependency-free).
 *
 * Width-proportional stage bars with the conversion from the previous
 * stage on each row after the first.
 */
const props = withDefaults(
  defineProps<{
    steps: Array<{ label: string; value: number; hint?: string; accent?: ChartAccent }>
  }>(),
  {},
)

const max = computed(() => Math.max(1, ...props.steps.map((s) => s.value)))

function conversion(index: number): number | null {
  if (index === 0) return null
  const prev = props.steps[index - 1]?.value ?? 0
  if (prev <= 0) return null
  return Math.round((props.steps[index]!.value / prev) * 100)
}
</script>

<template>
  <ol class="space-y-2.5">
    <li v-for="(step, index) in steps" :key="step.label">
      <div class="flex items-baseline justify-between gap-2 text-sm">
        <span class="min-w-0 truncate font-medium text-gray-700 dark:text-gray-200">
          {{ step.label }}
        </span>
        <span class="flex shrink-0 items-center gap-2">
          <span
            v-if="conversion(index) !== null"
            class="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-300"
          >
            {{ conversion(index) }}%
          </span>
          <span class="font-bold tabular-nums text-gray-900 dark:text-white">
            {{ step.value }}
          </span>
        </span>
      </div>
      <div class="mt-1 h-3 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
        <div
          class="h-full rounded-full"
          :style="{
            width: `${Math.max(step.value > 0 ? 4 : 0, (step.value / max) * 100)}%`,
            background: `linear-gradient(90deg, ${chartColor(index, step.accent)}, ${chartColor(index, step.accent)}aa)`,
          }"
          role="img"
          :aria-label="`${step.label}: ${step.value}`"
        />
      </div>
      <p v-if="step.hint" class="mt-0.5 text-[11px] text-gray-500 dark:text-gray-400">
        {{ step.hint }}
      </p>
    </li>
  </ol>
</template>
