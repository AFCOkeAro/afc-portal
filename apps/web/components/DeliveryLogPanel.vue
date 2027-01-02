<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { Paginated } from '~/types/portal'

/**
 * Delivery-log list for staff (AFC-527, US-C2 AC4 + data-model-v4 §5.1).
 *
 * Permission-scoped reads of `communications` headers with per-status
 * recipient counts. Recipient internals (contact_value, error_detail,
 * provider_message_id) never cross the list route — roles without the
 * recipient grant see a null count block, never a partial one. Read-only:
 * this page enables no send path.
 */

const api = useApi()
const permissions = usePermissions()
const route = useRoute()

function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}

interface RecipientCounts {
  total: number
  queued: number
  sent: number
  delivered: number
  read: number
  failed: number
  excluded: number
  excluded_reasons: Record<string, number>
}

interface LogRow {
  id: string
  source_kind: string
  campaign: string | null
  event_invite: string | null
  branch_name: string | null
  status: string
  estimated_cost: number | null
  created_at: string
  recipient_counts: RecipientCounts | null
}

const sourceKind = ref(queryParam('source_kind') ?? 'all')
const status = ref(queryParam('status') ?? 'all')
const page = ref(1)
const limit = 25

/** Same-page strip navigation (AFC-588): query-only link, sync the filters. */
watch(
  () => route.query,
  (next: typeof route.query) => {
    const sourceNext = typeof next.source_kind === 'string' ? next.source_kind : null
    sourceKind.value = sourceNext ?? 'all'
    const statusNext = typeof next.status === 'string' ? next.status : null
    status.value = statusNext ?? 'all'
  },
)

const canRead = computed(() => permissions.can(COLLECTIONS.communications, 'read'))

const query = computed(() => ({
  page: page.value,
  limit,
  ...(sourceKind.value !== 'all' ? { source_kind: sourceKind.value } : {}),
  ...(status.value !== 'all' ? { status: status.value } : {}),
}))

const { data, pending, error } = await useAsyncData(
  'delivery-log',
  () =>
    api.get<{ data: LogRow[]; meta: { total: number } }>('/api/communications', {
      query: query.value,
    }),
  { watch: [query] },
)

const rows = computed(() => data.value?.data ?? [])

/** Table columns (board Dec 2026): toggleable + exported with the filters. */
const deliveryColumns: TableColumnDef<LogRow>[] = [
  { key: 'message', label: 'Message', value: (r) => r.id ?? '' },
  { key: 'source', label: 'Source', value: (r) => r.source_kind ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status ?? '' },
  {
    key: 'counts',
    label: 'Counts',
    value: (r) =>
      r.recipient_counts
        ? `${r.recipient_counts.total} total · ${r.recipient_counts.delivered} delivered · ${r.recipient_counts.read} read · ${r.recipient_counts.failed} failed · ${r.recipient_counts.excluded} excluded`
        : 'counts withheld for this role',
  },
  {
    key: 'created',
    label: 'Created',
    defaultVisible: false,
    value: (r) => r.created_at ?? '',
  },
  {
    key: 'branch',
    label: 'Branch',
    defaultVisible: false,
    value: (r) => r.branch_name ?? '',
  },
]
const {
  visibleKeys: deliveryVisibleKeys,
  orderedVisibleColumns: deliveryVisibleColumns,
  isVisible: deliveryColumnVisible,
} = useColumnVisibility('delivery-log', deliveryColumns)

const exportingDeliveries = ref(false)
/** Export exactly the filtered set (all pages) with the visible columns. */
async function exportDeliveriesCsv(): Promise<void> {
  exportingDeliveries.value = true
  try {
    const all = await fetchAllPages<LogRow>(
      (page) =>
        api.get<{ data: LogRow[]; meta: { total: number } }>('/api/communications', {
          query: { ...query.value, page, limit: 200 },
        }) as unknown as Promise<Paginated<LogRow>>,
    )
    const cols: TableColumnDef<LogRow>[] = deliveryVisibleColumns.value
    downloadCsv(
      `delivery-log-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      all.map((r) => cols.map((c) => c.value?.(r) ?? '')),
    )
  } finally {
    exportingDeliveries.value = false
  }
}
const total = computed(() => data.value?.meta.total ?? 0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

/** Dashboard strip (AFC-588): figures from list-meta counts, no new backend. */
async function countMessages(params: Record<string, string>): Promise<number> {
  const res = await api.get<{ data: LogRow[]; meta: { total: number } }>(
    '/api/communications',
    { query: { page: 1, limit: 1, ...params } },
  )
  return res.meta.total
}

const { data: stripCounts } = await useAsyncData('delivery-log-strip', () =>
  Promise.all([
    countMessages({}),
    countMessages({ status: 'sent' }),
    countMessages({ status: 'failed' }),
    countMessages({ status: 'queued' }),
  ]),
)

const stripItems = computed(() => [
  {
    label: 'Messages',
    value: stripCounts.value?.[0] ?? null,
    to: '/communications/history?view=messages&status=all',
    hint: 'Open filtered list',
  },
  {
    label: 'Sent',
    value: stripCounts.value?.[1] ?? null,
    to: '/communications/history?view=messages&status=sent',
    hint: 'Open filtered list',
  },
  {
    label: 'Failed',
    value: stripCounts.value?.[2] ?? null,
    to: '/communications/history?view=messages&status=failed',
    hint: 'Open filtered list',
  },
  {
    label: 'Queued',
    value: stripCounts.value?.[3] ?? null,
    to: '/communications/history?view=messages&status=queued',
    hint: 'Open filtered list',
  },
])

const sourceOptions = [
  { label: 'Any source', value: 'all' },
  { label: 'Manual', value: 'manual' },
  { label: 'Campaign', value: 'campaign' },
  { label: 'Invite', value: 'invite' },
  { label: 'Welcome form', value: 'welcome_form' },
  { label: 'Birthday webhook', value: 'birthday_webhook' },
]
const statusOptions = [
  { label: 'Any status', value: 'all' },
  { label: 'Queued', value: 'queued' },
  { label: 'Sending', value: 'sending' },
  { label: 'Sent', value: 'sent' },
  { label: 'Partial', value: 'partial' },
  { label: 'Failed', value: 'failed' },
  { label: 'Cancelled', value: 'cancelled' },
]
</script>

<template>
  <div>
    <DashboardStrip :items="stripItems" />

    <PermissionGate :collection="COLLECTIONS.communications" action="read">
      <div class="mb-4 grid max-w-2xl gap-3 sm:grid-cols-3">
        <UFormField label="Source">
          <USelect
            v-model="sourceKind"
            :items="sourceOptions"
            class="w-full"
            @update:model-value="page = 1"
          />
        </UFormField>
        <UFormField label="Status">
          <USelect
            v-model="status"
            :items="statusOptions"
            class="w-full"
            @update:model-value="page = 1"
          />
        </UFormField>
      </div>

      <UAlert
        v-if="error"
        class="mb-4"
        color="error"
        variant="subtle"
        title="Could not load the delivery log"
        :description="error.message"
      />

      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="mt-8 flex justify-center py-10"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <UCard v-else>
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h2 class="text-base font-semibold" tabindex="-1">Messages ({{ total }})</h2>
            <div class="flex gap-2">
              <ColumnVisibilityMenu
                v-model="deliveryVisibleKeys"
                :columns="deliveryColumns"
              />
              <UButton
                color="neutral"
                variant="outline"
                icon="i-lucide-download"
                label="Export CSV"
                :loading="exportingDeliveries"
                aria-label="Export filtered delivery log as CSV"
                @click="exportDeliveriesCsv"
              />
            </div>
          </div>
        </template>
        <p v-if="rows.length === 0" class="text-sm text-gray-600 dark:text-gray-300">
          No messages match.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th v-if="deliveryColumnVisible('message')" class="px-3 py-2 font-medium">
                  Message
                </th>
                <th v-if="deliveryColumnVisible('source')" class="px-3 py-2 font-medium">
                  Source
                </th>
                <th v-if="deliveryColumnVisible('status')" class="px-3 py-2 font-medium">
                  Status
                </th>
                <th v-if="deliveryColumnVisible('counts')" class="px-3 py-2 font-medium">
                  Counts
                </th>
                <th v-if="deliveryColumnVisible('created')" class="px-3 py-2 font-medium">
                  Created
                </th>
                <th v-if="deliveryColumnVisible('branch')" class="px-3 py-2 font-medium">
                  Branch
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in rows" :key="row.id">
                <td v-if="deliveryColumnVisible('message')" class="px-3 py-2">
                  <NuxtLink
                    :to="`/communications/${row.id}`"
                    class="font-mono text-teal-700 underline dark:text-teal-300"
                  >
                    {{ row.id.slice(0, 8) }}
                  </NuxtLink>
                  <p class="text-xs text-gray-500">
                    {{ row.branch_name ?? 'area-wide' }} · {{ row.created_at }}
                  </p>
                </td>
                <td v-if="deliveryColumnVisible('source')" class="px-3 py-2">
                  {{ row.source_kind }}
                </td>
                <td v-if="deliveryColumnVisible('status')" class="px-3 py-2">
                  <UBadge color="neutral" variant="subtle">{{ row.status }}</UBadge>
                </td>
                <td
                  v-if="deliveryColumnVisible('counts')"
                  class="px-3 py-2 text-xs tabular-nums text-gray-600 dark:text-gray-300"
                >
                  <span v-if="row.recipient_counts">
                    {{ row.recipient_counts.total }} total ·
                    {{ row.recipient_counts.delivered }} delivered ·
                    {{ row.recipient_counts.read }} read ·
                    {{ row.recipient_counts.failed }} failed ·
                    {{ row.recipient_counts.excluded }} excluded
                  </span>
                  <span v-else>counts withheld for this role</span>
                </td>
                <td
                  v-if="deliveryColumnVisible('created')"
                  class="px-3 py-2 text-xs text-gray-600 dark:text-gray-300"
                >
                  {{ row.created_at }}
                </td>
                <td
                  v-if="deliveryColumnVisible('branch')"
                  class="px-3 py-2 text-gray-600 dark:text-gray-300"
                >
                  {{ row.branch_name ?? 'area-wide' }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="mt-3 flex items-center gap-2">
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            label="Previous"
            :disabled="page <= 1"
            @click="page = Math.max(1, page - 1)"
          />
          <span class="text-xs text-gray-500">Page {{ page }} of {{ pageCount }}</span>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            label="Next"
            :disabled="page >= pageCount"
            @click="page = Math.min(pageCount, page + 1)"
          />
        </div>
      </UCard>
    </PermissionGate>

    <UAlert
      v-if="!canRead"
      color="warning"
      variant="subtle"
      title="No access"
      description="Your role cannot read the delivery log."
    />
  </div>
</template>
