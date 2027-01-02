<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const route = useRoute()
if (route.query.new !== undefined) {
  await navigateTo('/minutes/new', { replace: true })
}

const api = useApi()
const { data, pending, error } = await useAsyncData('minutes-list', () =>
  api.get<{ data: Record<string, unknown>[] }>('/api/minutes'),
)

const rows = computed(() => data.value?.data ?? [])

/** Filters (board Dec 2026): the full set loads at once, so search/status
 *  filter client-side over the loaded rows. */
const searchInput = ref('')
const statusFilter = ref('all')
const statusOptions = [
  { label: 'All statuses', value: 'all' },
  { label: 'Draft', value: 'draft' },
  { label: 'Review', value: 'review' },
  { label: 'Accepted', value: 'accepted' },
]
const filteredRows = computed(() =>
  rows.value.filter((row: Record<string, unknown>) => {
    const q = searchInput.value.trim().toLowerCase()
    const matchesSearch =
      q === '' ||
      [row.title, row.location, row.meeting_date].some((value) =>
        String(value ?? '')
          .toLowerCase()
          .includes(q),
      )
    const matchesStatus =
      statusFilter.value === 'all' || String(row.status ?? '') === statusFilter.value
    return matchesSearch && matchesStatus
  }),
)

const minuteColumns: TableColumnDef<Record<string, unknown>>[] = [
  { key: 'title', label: 'Title', value: (r) => String(r.title ?? '') },
  { key: 'date', label: 'Date', value: (r) => String(r.meeting_date ?? '') },
  { key: 'time', label: 'Time', value: (r) => timeRange(r) },
  { key: 'location', label: 'Location', value: (r) => String(r.location ?? '') },
  { key: 'status', label: 'Status', value: (r) => String(r.status ?? '') },
]
const {
  visibleKeys: minuteVisibleKeys,
  orderedVisibleColumns: minuteVisibleColumns,
  isVisible: minuteColumnVisible,
} = useColumnVisibility('minutes', minuteColumns)

/** Export exactly the filtered set with the visible columns. */
function exportMinutesCsv(): void {
  const cols: TableColumnDef<Record<string, unknown>>[] = minuteVisibleColumns.value
  downloadCsv(
    `minutes-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    filteredRows.value.map((r: Record<string, unknown>) =>
      cols.map((c) => c.value?.(r) ?? ''),
    ),
  )
}

function timeRange(row: Record<string, unknown>): string {
  const start = typeof row.start_time === 'string' ? row.start_time.slice(0, 5) : ''
  const end = typeof row.end_time === 'string' ? row.end_time.slice(0, 5) : ''
  if (start && end) return `${start}–${end}`
  return start || end || '—'
}

const statusCounts = computed(() => {
  const counts = { draft: 0, review: 0, accepted: 0, total: rows.value.length }
  for (const row of rows.value) {
    const s = String(row.status ?? '').toLowerCase()
    if (s in counts) counts[s as keyof typeof counts]++
  }
  return counts
})

const stripItems = computed(() => [
  { label: 'Total', value: statusCounts.value.total },
  { label: 'Draft', value: statusCounts.value.draft },
  { label: 'Review', value: statusCounts.value.review },
  { label: 'Accepted', value: statusCounts.value.accepted },
])
</script>

<template>
  <div>
    <PageHeader
      title="Minutes"
      description="Minutes attach a file and attendees; writes are area-scoped per the matrix."
    >
      <template #actions>
        <PermissionGate :collection="COLLECTIONS.officeMinutes" action="create">
          <UButton label="New minutes" icon="i-lucide-plus" to="/minutes/new" />
        </PermissionGate>
      </template>
    </PageHeader>
    <SectionHubTabs group="office" active="/minutes" />

    <DashboardStrip :items="stripItems" />

    <UCard class="mt-4">
      <div class="mb-4 flex flex-wrap items-center gap-2">
        <UInput
          v-model="searchInput"
          icon="i-lucide-search"
          placeholder="Search title or location"
          aria-label="Search minutes"
          class="min-w-56 flex-1"
        />
        <USelect
          v-model="statusFilter"
          :items="statusOptions"
          class="w-44"
          aria-label="Filter by status"
        />
        <ColumnVisibilityMenu v-model="minuteVisibleKeys" :columns="minuteColumns" />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
          aria-label="Export filtered minutes as CSV"
          @click="exportMinutesCsv"
        />
      </div>

      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="mt-8 flex justify-center py-10"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <EmptyState
        v-else-if="filteredRows.length === 0"
        :title="rows.length === 0 ? 'No minutes yet' : 'No minutes match these filters'"
        description="Record the first meeting minutes for this scope."
      >
        <PermissionGate :collection="COLLECTIONS.officeMinutes" action="create">
          <UButton class="mt-4" label="New minutes" to="/minutes/new" />
        </PermissionGate>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <th v-if="minuteColumnVisible('title')" class="px-4 py-2">Title</th>
              <th v-if="minuteColumnVisible('date')" class="px-4 py-2">Date</th>
              <th v-if="minuteColumnVisible('time')" class="px-4 py-2">Time</th>
              <th v-if="minuteColumnVisible('location')" class="px-4 py-2">Location</th>
              <th v-if="minuteColumnVisible('status')" class="px-4 py-2">Status</th>
              <th class="px-4 py-2" />
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="row in filteredRows" :key="String(row.id)">
              <td
                v-if="minuteColumnVisible('title')"
                class="px-4 py-2 font-medium text-gray-900 dark:text-white"
              >
                {{ row.title }}
              </td>
              <td
                v-if="minuteColumnVisible('date')"
                class="px-4 py-2 text-gray-600 dark:text-gray-300"
              >
                {{ row.meeting_date }}
              </td>
              <td
                v-if="minuteColumnVisible('time')"
                class="px-4 py-2 text-gray-600 dark:text-gray-300"
              >
                {{ timeRange(row) }}
              </td>
              <td
                v-if="minuteColumnVisible('location')"
                class="px-4 py-2 text-gray-600 dark:text-gray-300"
              >
                {{ row.location ?? '—' }}
              </td>
              <td v-if="minuteColumnVisible('status')" class="px-4 py-2">
                <UBadge color="neutral" variant="subtle">{{ row.status }}</UBadge>
              </td>
              <td class="px-4 py-2 text-right">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  label="View"
                  :to="`/minutes/${row.id}`"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <UAlert
        v-if="error"
        class="mt-4"
        color="error"
        variant="subtle"
        title="Could not load minutes"
        :description="error.message"
      />
    </UCard>
  </div>
</template>
