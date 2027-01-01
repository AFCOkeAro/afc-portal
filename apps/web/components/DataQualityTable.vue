<script setup lang="ts" generic="Row">
import type { DataQualityColumn } from '~/utils/dataQualityTable'

const props = defineProps<{
  tableKey: string
  title: string
  description?: string
  columns: DataQualityColumn<Row>[]
  rows: Row[]
  searchPlaceholder?: string
  filterLabel?: string
  filterOptions?: Array<{ label: string; value: string }>
  filterValue?: (row: Row) => string
}>()

const { visibleKeys, orderedVisibleColumns } = useColumnVisibility<Row>(
  props.tableKey,
  props.columns as Array<{
    key: string
    label: string
    defaultVisible?: boolean
    value?: (row: Row) => string | number | null | undefined
  }>,
)
const search = ref('')
const filter = ref(props.filterOptions?.[0]?.value ?? 'all')
const sortKey = ref<string>('')
const sortDir = ref<'asc' | 'desc'>('asc')
const page = ref(1)
const pageSize = 50

const filtered = computed<Row[]>(() => {
  const term = search.value.trim().toLowerCase()
  const selected = filter.value
  const rows = props.rows.filter((row) => {
    if (
      props.filterValue &&
      props.filterOptions &&
      selected !== 'all' &&
      props.filterValue(row) !== selected
    ) {
      return false
    }
    if (!term) return true
    return props.columns.some((column) =>
      String(column.value(row) ?? '')
        .toLowerCase()
        .includes(term),
    )
  })
  if (!sortKey.value) return rows
  const column = props.columns.find((entry) => entry.key === sortKey.value)
  if (!column) return rows
  const direction = sortDir.value === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const first = column.value(a)
    const second = column.value(b)
    if (typeof first === 'number' && typeof second === 'number') {
      return (first - second) * direction
    }
    return String(first ?? '').localeCompare(String(second ?? '')) * direction
  })
})

function sortBy(key: string): void {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortDir.value = 'asc'
  }
  page.value = 1
}
watch([search, filter], () => {
  page.value = 1
})
const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)))
const paged = computed(() => {
  const start = (page.value - 1) * pageSize
  return filtered.value.slice(start, start + pageSize)
})
watch(pageCount, (count: number) => {
  if (page.value > count) page.value = count
})

function exportCsv(): void {
  const columns = orderedVisibleColumns.value as Array<{
    label: string
    value?: (row: Row) => string | number | null | undefined
  }>
  downloadCsv(
    `${props.tableKey}-${new Date().toISOString().slice(0, 10)}.csv`,
    columns.map((column: { label: string }) => column.label),
    filtered.value.map((row: Row) => columns.map((column) => column.value?.(row) ?? '')),
  )
}
</script>

<template>
  <UCard :id="tableKey" class="mt-4 scroll-mt-28">
    <template #header>
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 class="font-semibold">{{ title }}</h2>
          <p v-if="description" class="text-xs text-gray-500">{{ description }}</p>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <ColumnVisibilityMenu v-model="visibleKeys" :columns="columns" />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-download"
            label="Export CSV"
            @click="exportCsv"
          />
        </div>
      </div>
    </template>
    <div class="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
      <UFormField label="Search" class="lg:col-span-2">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          :placeholder="searchPlaceholder ?? 'Search…'"
          class="w-full"
        />
      </UFormField>
      <UFormField v-if="filterOptions && filterLabel" :label="filterLabel">
        <USelect
          v-model="filter"
          :items="filterOptions"
          class="w-full"
          :aria-label="`Filter by ${filterLabel}`"
        />
      </UFormField>
      <div class="flex items-end text-xs text-gray-500" role="status">
        {{ filtered.length }} of {{ rows.length }} row(s)
      </div>
    </div>
    <div v-if="filtered.length === 0" class="py-4 text-sm text-gray-500">
      No rows match this selection.
    </div>
    <div v-else class="max-h-[28rem] overflow-auto">
      <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
        <thead class="sticky top-0 bg-white dark:bg-gray-900">
          <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
            <SortableTh
              v-for="column in orderedVisibleColumns"
              :key="column.key"
              :label="column.label"
              :column-key="column.key"
              :sort-key="sortKey"
              :sort-dir="sortDir"
              @sort="sortBy"
            />
          </tr>
        </thead>
        <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
          <tr v-for="(row, index) in paged" :key="index">
            <td
              v-for="column in orderedVisibleColumns"
              :key="column.key"
              class="px-3 py-1.5 align-top"
            >
              <NuxtLink
                v-if="column.link && column.link(row)"
                :to="column.link(row)!"
                class="font-medium text-primary-700 hover:underline dark:text-primary-300"
              >
                {{ column.value(row) ?? '—' }}
              </NuxtLink>
              <span v-else>{{ column.value(row) ?? '—' }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div
      v-if="pageCount > 1"
      class="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-500"
    >
      <span>
        Showing {{ (page - 1) * pageSize + 1 }}–{{
          Math.min(page * pageSize, filtered.length)
        }}
        of {{ filtered.length }}
      </span>
      <div class="flex items-center gap-2">
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="Previous"
          :disabled="page <= 1"
          @click="page -= 1"
        />
        <span>Page {{ page }} of {{ pageCount }}</span>
        <UButton
          size="xs"
          color="neutral"
          variant="outline"
          label="Next"
          :disabled="page >= pageCount"
          @click="page += 1"
        />
      </div>
    </div>
  </UCard>
</template>
