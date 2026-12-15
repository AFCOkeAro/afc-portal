<script setup lang="ts">
/**
 * QueryChart — renders a query-run result ({label, value} rows) in the
 * chosen chart kind. Shared by the builder preview and custom dashboards.
 */
export type QueryChartKind = 'scorecard' | 'bar' | 'donut' | 'table' | 'trend'
export interface QueryChartRow {
  label: string
  value: number
}

const props = withDefaults(
  defineProps<{
    rows: QueryChartRow[]
    kind: QueryChartKind
    title?: string
  }>(),
  { title: '' },
)

const total = computed(() => props.rows.reduce((acc, r) => acc + r.value, 0))
const barItems = computed(() =>
  props.rows.map((r) => ({ label: r.label, value: r.value })),
)
const donutSegments = computed(() =>
  props.rows.map((r, i) => ({
    label: r.label,
    value: r.value,
    accent: (['blue', 'green', 'amber', 'rose', 'violet', 'teal'] as const)[i % 6]!,
  })),
)
const trendSeries = computed(() => [
  { label: props.title || 'Value', values: props.rows.map((r) => r.value) },
])
const trendLabels = computed(() => props.rows.map((r) => r.label))

function fmt(value: number): string {
  return Number.isInteger(value)
    ? value.toLocaleString()
    : value.toLocaleString(undefined, { maximumFractionDigits: 2 })
}
</script>

<template>
  <div>
    <p v-if="rows.length === 0" class="py-4 text-sm text-gray-500">
      No rows match this query in your scope.
    </p>
    <template v-else>
      <ScoreCard
        v-if="kind === 'scorecard'"
        :label="title || 'Total'"
        :value="rows.length === 1 ? fmt(rows[0]!.value) : fmt(total)"
        :hint="rows.length === 1 ? rows[0]!.label : `${rows.length} groups`"
        accent="blue"
      />
      <BarChart v-else-if="kind === 'bar'" :items="barItems" :format="fmt" />
      <DonutChart
        v-else-if="kind === 'donut'"
        :segments="donutSegments"
        :center-label="fmt(total)"
      />
      <TrendChart
        v-else-if="kind === 'trend'"
        :series="trendSeries"
        :labels="trendLabels"
      />
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th class="px-2 py-1 font-medium">{{ title || 'Group' }}</th>
              <th class="px-2 py-1 text-right font-medium">Value</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(row, index) in rows"
              :key="row.label"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td class="px-2 py-1.5 font-medium">{{ row.label }}</td>
              <td class="px-2 py-1.5 text-right tabular-nums">{{ fmt(row.value) }}</td>
            </tr>
            <tr
              v-if="rows.length > 1"
              class="border-t-2 border-gray-200 font-semibold dark:border-gray-700"
            >
              <td class="px-2 py-1.5">Total</td>
              <td class="px-2 py-1.5 text-right tabular-nums">{{ fmt(total) }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
  </div>
</template>
