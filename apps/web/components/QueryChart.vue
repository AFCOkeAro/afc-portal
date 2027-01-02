<script setup lang="ts">
/**
 * QueryChart — renders a query-run result ({label, value} rows) in the
 * chosen chart kind. Shared by the builder preview and custom dashboards.
 */
export type QueryChartKind =
  'scorecard' | 'bar' | 'donut' | 'table' | 'trend' | 'progress'
export interface QueryChartRow {
  label: string
  value: number
  /** Raw bucket value (pre-label) and drill-through list URL. */
  key?: string
  href?: string
}

const props = withDefaults(
  defineProps<{
    rows: QueryChartRow[]
    kind: QueryChartKind
    title?: string
    /** Optional target for the progress chart. */
    goal?: number | null
    /** Drill-through URL for the whole result (cards / totals). */
    baseHref?: string | null
    /** Set false in the builder preview so clicks don't navigate away. */
    clickable?: boolean
  }>(),
  { title: '', goal: null, baseHref: null, clickable: true },
)

const totalHref = computed<string | null>(() => {
  if (!props.clickable) return null
  if (props.baseHref) return props.baseHref
  if (props.rows.length === 1) return props.rows[0]?.href ?? null
  return null
})

const total = computed(() => props.rows.reduce((acc, r) => acc + r.value, 0))

/**
 * Readability cap (Dec 2026): a pie/bar with dozens of groups is
 * unreadable — keep the top groups and fold the tail into "Other".
 * Tables always show every row.
 */
const visibleRows = computed<QueryChartRow[]>(() => {
  const cap = props.kind === 'bar' ? 12 : props.kind === 'donut' ? 10 : 0
  if (cap <= 0 || props.rows.length <= cap) return props.rows
  const head = props.rows.slice(0, cap - 1)
  const rest = props.rows.slice(cap - 1)
  const other = Math.round(rest.reduce((acc, r) => acc + r.value, 0) * 100) / 100
  return [...head, { label: 'Other', value: other }]
})
const barItems = computed(() =>
  visibleRows.value.map((r: QueryChartRow) => ({
    label: r.label,
    value: r.value,
    ...(props.clickable && r.href ? { to: r.href } : {}),
  })),
)
const donutSegments = computed(() =>
  visibleRows.value.map((r: QueryChartRow, i: number) => ({
    label: r.label,
    value: r.value,
    accent: (['blue', 'green', 'amber', 'rose', 'violet', 'teal'] as const)[i % 6]!,
    ...(props.clickable && r.href ? { to: r.href } : {}),
  })),
)
const trendSeries = computed(() => [
  { label: props.title || 'Value', values: props.rows.map((r) => r.value) },
])
const trendLabels = computed(() => props.rows.map((r) => r.label))

const progressPct = computed(() => {
  if (!props.goal || props.goal <= 0) return 0
  return Math.min(100, Math.round((total.value / props.goal) * 100))
})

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
      <template v-if="kind === 'scorecard'">
        <div>
          <p
            class="text-3xl font-bold tracking-tight tabular-nums text-gray-900 dark:text-white"
          >
            <NuxtLink
              v-if="totalHref"
              :to="totalHref"
              class="hover:text-primary-600 hover:underline dark:hover:text-primary-400"
            >
              {{ fmt(rows.length === 1 ? rows[0]!.value : total) }}
            </NuxtLink>
            <template v-else>
              {{ fmt(rows.length === 1 ? rows[0]!.value : total) }}
            </template>
          </p>
          <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
            {{ rows.length === 1 ? rows[0]!.label : `${rows.length} groups` }}
          </p>
          <NuxtLink
            v-if="totalHref"
            :to="totalHref"
            class="mt-2 inline-flex items-center gap-1 text-xs font-medium text-primary-600 hover:underline dark:text-primary-400"
          >
            Open list <UIcon name="i-lucide-arrow-up-right" class="size-3" />
          </NuxtLink>
        </div>
      </template>

      <div v-else-if="kind === 'progress'" class="space-y-3">
        <div>
          <p
            class="text-3xl font-bold tracking-tight tabular-nums text-gray-900 dark:text-white"
          >
            <NuxtLink
              v-if="totalHref"
              :to="totalHref"
              class="hover:text-primary-600 hover:underline dark:hover:text-primary-400"
            >
              {{ fmt(total) }}
            </NuxtLink>
            <template v-else>{{ fmt(total) }}</template>
          </p>
          <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
            <template v-if="goal && goal > 0">
              of {{ fmt(goal) }} goal · {{ progressPct }}%
            </template>
            <template v-else> No goal set — edit the question to add one </template>
          </p>
        </div>
        <div
          v-if="goal && goal > 0"
          class="h-4 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800"
          role="progressbar"
          :aria-valuenow="progressPct"
          aria-valuemin="0"
          aria-valuemax="100"
          :aria-label="`${title || 'Value'} towards goal`"
        >
          <div
            class="h-4 rounded-full bg-emerald-500 transition-all dark:bg-emerald-400"
            :style="{ width: `${progressPct}%` }"
          />
        </div>
        <div v-if="goal && goal > 0" class="flex justify-between text-xs text-gray-500">
          <span>0</span>
          <span>Goal {{ fmt(goal) }}</span>
        </div>
        <NuxtLink
          v-if="totalHref"
          :to="totalHref"
          class="inline-flex items-center gap-1 text-xs font-medium text-primary-600 hover:underline dark:text-primary-400"
        >
          Open list <UIcon name="i-lucide-arrow-up-right" class="size-3" />
        </NuxtLink>
      </div>

      <BarChart
        v-else-if="kind === 'bar'"
        :items="barItems"
        :format="fmt"
        :height="200"
      />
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
        <table v-table-standard class="min-w-full text-left text-sm">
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
              <td class="px-2 py-1.5 font-medium">
                <NuxtLink
                  v-if="clickable && row.href"
                  :to="row.href"
                  class="hover:text-primary-600 hover:underline"
                >
                  {{ row.label }}
                </NuxtLink>
                <template v-else>{{ row.label }}</template>
              </td>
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
      <p v-if="visibleRows.length < rows.length" class="mt-2 text-xs text-gray-400">
        Showing the top {{ visibleRows.length - 1 }} groups plus “Other” ({{
          rows.length
        }}
        groups in scope)
      </p>
    </template>
  </div>
</template>
