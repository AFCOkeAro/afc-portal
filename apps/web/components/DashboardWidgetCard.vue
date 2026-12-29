<script setup lang="ts">
import type { QueryChartKind, QueryChartRow } from '~/components/QueryChart.vue'
import { downloadCsv } from '~/composables/useTableTools'

/**
 * Dashboard widget card: question title + chart (or loading/error state)
 * plus a "..." menu in view mode (export CSV, edit question) and an edit
 * footer slot while the dashboard is being edited.
 */
interface QueryLite {
  id: string
  name: string
  description?: string | null
  chart_type: string
  spec?: { goal?: number } | null
}
interface StateLite {
  loading: boolean
  error: string | null
  rows: QueryChartRow[]
  rowCount: number
  truncated: boolean
  appliedFilters?: string[]
  baseHref?: string | null
}

const props = withDefaults(
  defineProps<{
    query?: QueryLite | null
    state?: StateLite | null
    editable?: boolean
  }>(),
  { query: null, state: null, editable: false },
)

const kind = computed<QueryChartKind>(() => {
  const k = props.query?.chart_type
  return (
    ['scorecard', 'bar', 'donut', 'table', 'trend', 'progress'].includes(k ?? '')
      ? k
      : 'bar'
  ) as QueryChartKind
})

function exportCsv(): void {
  if (!props.query || !props.state) return
  const safe = props.query.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()
  downloadCsv(
    `${safe || 'widget'}-${new Date().toISOString().slice(0, 10)}.csv`,
    [props.query.name, 'Value'],
    props.state.rows.map((r) => [r.label, r.value]),
  )
}

const menuItems = computed(() => [
  [
    ...(props.state?.baseHref
      ? [
          {
            label: 'Open source list',
            icon: 'i-lucide-external-link',
            to: props.state.baseHref,
          },
        ]
      : []),
    {
      label: 'Export CSV',
      icon: 'i-lucide-download',
      onSelect: exportCsv,
    },
    {
      label: 'Edit question',
      icon: 'i-lucide-pencil',
      to: `/builder?edit=${props.query?.id ?? ''}`,
    },
  ],
])
</script>

<template>
  <article
    class="flex h-full min-h-0 flex-col rounded-xl border border-gray-200 bg-white p-4 shadow-xs dark:border-gray-800 dark:bg-gray-900"
  >
    <header class="mb-3 flex items-start justify-between gap-2">
      <div class="min-w-0">
        <h3 class="truncate text-sm font-semibold text-gray-900 dark:text-white">
          {{ query?.name ?? 'Missing saved question' }}
        </h3>
        <p
          v-if="query?.description"
          class="mt-0.5 line-clamp-2 text-xs text-gray-500 dark:text-gray-400"
        >
          {{ query.description }}
        </p>
      </div>
      <UDropdownMenu
        v-if="!editable && query"
        :items="menuItems"
        :content="{ align: 'end' }"
      >
        <UButton
          size="xs"
          color="neutral"
          variant="ghost"
          icon="i-lucide-ellipsis"
          aria-label="Widget actions"
        />
      </UDropdownMenu>
    </header>

    <div class="min-h-0 flex-1 overflow-auto">
      <div v-if="!query" class="py-6 text-sm text-gray-500 dark:text-gray-400">
        This widget points at a saved question that no longer exists. Edit the dashboard
        to replace it.
      </div>
      <div v-else-if="!state || state.loading" class="flex justify-center py-10">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <UAlert
        v-else-if="state.error"
        color="error"
        variant="subtle"
        title="Could not run this widget"
        :description="state.error"
      />
      <QueryChart
        v-else
        :rows="state.rows"
        :kind="kind"
        :title="query?.name ?? ''"
        :goal="query?.spec?.goal ?? null"
        :base-href="state.baseHref ?? null"
      />
    </div>

    <footer
      v-if="query && state && !state.loading && !state.error"
      class="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] text-gray-400"
    >
      <span>{{ state.rowCount.toLocaleString() }} rows in scope</span>
      <span v-if="state.truncated">· top groups shown</span>
      <span v-if="state.appliedFilters?.length">
        · applying {{ state.appliedFilters.join(', ') }}
      </span>
    </footer>

    <div
      v-if="$slots.footer"
      class="mt-3 border-t border-gray-100 pt-3 dark:border-gray-800"
    >
      <slot name="footer" />
    </div>
  </article>
</template>
