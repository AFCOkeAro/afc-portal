<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { Paginated } from '~/types/portal'
import DeliveryLogPanel from '~/components/DeliveryLogPanel.vue'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

/**
 * Communication history for staff (comms history UI).
 *
 * One row per send: date/time, recipient, platform/channel, delivery status
 * and open status (webhook receipts advance sent → delivered → read).
 * Contact values, error detail and provider ids stay redacted per role via
 * the route's field restrictions (data-model-v4 §5.1); roles without the
 * recipient grant see withheld placeholders, never partial rows.
 * Read-only: this page enables no send path.
 */

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const route = useRoute()
const router = useRouter()

function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}

interface HistoryRow {
  id: string
  communication: string
  contact_value: string | null
  channel: string
  consent_basis: string
  message_rendered: string | null
  template_body: string | null
  status: string
  exclusion_reason: string | null
  provider_message_id: string | null
  error_detail: string | null
  sent_at: string | null
  delivered_at: string | null
  read_at: string | null
  created_at: string
  communication_source: string | null
  campaign_name: string | null
  event_title: string | null
  branch_name: string | null
}

type CommsView = 'messages' | 'deliveries'
const view = ref<CommsView>(queryParam('view') === 'messages' ? 'messages' : 'deliveries')

function setView(next: CommsView): void {
  view.value = next
  void router.replace({ query: { ...route.query, view: next } })
}

watch(
  () => route.query.view,
  (next: unknown) => {
    const value = Array.isArray(next) ? next[0] : next
    if ((value === 'messages' || value === 'deliveries') && value !== view.value) {
      view.value = value
    }
  },
)

const channel = ref(queryParam('channel') ?? 'all')
const status = ref(queryParam('status') ?? 'all')
const from = ref(queryParam('from') ?? '')
const to = ref(queryParam('to') ?? '')
const search = ref(queryParam('search') ?? '')
const page = ref(1)
const limit = 25
const expandedId = ref<string | null>(null)
const resendingId = ref<string | null>(null)
const resendNotice = ref('')
const resendError = ref('')

function toggleRow(id: string): void {
  expandedId.value = expandedId.value === id ? null : id
}

async function resendRow(row: { id: string; status: string }): Promise<void> {
  if (row.status !== 'failed' || resendingId.value) return
  resendingId.value = row.id
  resendNotice.value = ''
  resendError.value = ''
  try {
    const result = await api.post<{ data: { resent: boolean; channel: string } }>(
      `/api/communications/recipients/${row.id}/resend`,
      {},
    )
    resendNotice.value = `Resent via ${result.data.channel}. A new history row tracks the retry.`
    expandedId.value = null
    await refresh()
  } catch (cause) {
    const error = cause as { message?: string }
    resendError.value = error.message ?? 'Could not resend this message'
  } finally {
    resendingId.value = null
  }
}

const canRead = computed(() => permissions.can(COLLECTIONS.communications, 'read'))

const query = computed(() => ({
  page: page.value,
  limit,
  ...(channel.value !== 'all' ? { channel: channel.value } : {}),
  ...(status.value !== 'all' ? { status: status.value } : {}),
  ...(from.value ? { from: from.value } : {}),
  ...(to.value ? { to: to.value } : {}),
  ...(search.value.trim() ? { search: search.value.trim() } : {}),
}))

const { data, pending, error, refresh } = await useAsyncData(
  'comms-history',
  () =>
    api.get<{ data: HistoryRow[]; meta: { total: number } }>(
      '/api/communications/history',
      { query: query.value },
    ),
  { watch: [query] },
)

const rows = computed(() => data.value?.data ?? [])

/** Table columns (board Dec 2026): toggleable + exported with the filters.
 *  The expand-details column is always present; the expanded row spans the
 *  visible columns plus that one. */
const historyColumns: TableColumnDef<HistoryRow>[] = [
  { key: 'date', label: 'Date · Time', value: (r) => r.sent_at ?? r.created_at ?? '' },
  { key: 'recipient', label: 'Recipient', value: (r) => r.contact_value ?? '' },
  { key: 'platform', label: 'Platform', value: (r) => r.channel ?? '' },
  {
    key: 'message',
    label: 'Message',
    value: (r) => r.campaign_name ?? r.event_title ?? r.communication_source ?? '',
  },
  { key: 'status', label: 'Status', value: (r) => r.status ?? '' },
  { key: 'delivered', label: 'Delivered', value: (r) => r.delivered_at ?? '' },
  { key: 'opened', label: 'Opened', value: (r) => r.read_at ?? '' },
  {
    key: 'branch',
    label: 'Branch',
    defaultVisible: false,
    value: (r) => r.branch_name ?? '',
  },
]
const {
  visibleKeys: historyVisibleKeys,
  orderedVisibleColumns: historyVisibleColumns,
  isVisible: historyColumnVisible,
} = useColumnVisibility('communications-history', historyColumns)
const historyColspan = computed(() => historyVisibleColumns.value.length + 1)

const exportingHistory = ref(false)
/** Export exactly the filtered set (all pages) with the visible columns. */
async function exportHistoryCsv(): Promise<void> {
  exportingHistory.value = true
  try {
    const all = await fetchAllPages<HistoryRow>(
      (page) =>
        api.get<{ data: HistoryRow[]; meta: { total: number } }>(
          '/api/communications/history',
          { query: { ...query.value, page, limit: 200 } },
        ) as unknown as Promise<Paginated<HistoryRow>>,
    )
    const cols: TableColumnDef<HistoryRow>[] = historyVisibleColumns.value
    downloadCsv(
      `communications-history-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      all.map((r) => cols.map((c) => c.value?.(r) ?? '')),
    )
  } finally {
    exportingHistory.value = false
  }
}
const total = computed(() => data.value?.meta.total ?? 0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / limit)))

function resetPage() {
  page.value = 1
}

function formatDateTime(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString('en-NG', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function statusColor(value: string): string {
  if (value === 'read' || value === 'delivered' || value === 'sent') return 'success'
  if (value === 'failed') return 'error'
  if (value === 'queued') return 'warning'
  return 'neutral'
}

const channelOptions = [
  { label: 'Any platform', value: 'all' },
  { label: 'WhatsApp', value: 'whatsapp' },
  { label: 'SMS', value: 'sms' },
  { label: 'Email', value: 'email' },
]
const statusOptions = [
  { label: 'Any status', value: 'all' },
  { label: 'Queued', value: 'queued' },
  { label: 'Sent', value: 'sent' },
  { label: 'Delivered', value: 'delivered' },
  { label: 'Read', value: 'read' },
  { label: 'Failed', value: 'failed' },
  { label: 'Excluded', value: 'excluded' },
]
</script>

<template>
  <div>
    <PageHeader
      title="Communications"
      description="Messages with per-status counts, and every send with date, recipient, platform, delivery and open status."
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          @click="refresh()"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="admin" active="/communications/history" />

    <div
      class="mb-4 flex gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
    >
      <UButton
        size="sm"
        :variant="view === 'messages' ? 'soft' : 'ghost'"
        :color="view === 'messages' ? 'primary' : 'neutral'"
        label="Messages"
        :aria-pressed="view === 'messages' ? 'true' : 'false'"
        @click="setView('messages')"
      />
      <UButton
        size="sm"
        :variant="view === 'deliveries' ? 'soft' : 'ghost'"
        :color="view === 'deliveries' ? 'primary' : 'neutral'"
        label="Deliveries"
        :aria-pressed="view === 'deliveries' ? 'true' : 'false'"
        @click="setView('deliveries')"
      />
    </div>

    <DeliveryLogPanel v-if="view === 'messages'" />

    <PermissionGate v-else :collection="COLLECTIONS.communications" action="read">
      <div class="mb-4 grid max-w-4xl gap-3 sm:grid-cols-5">
        <UFormField label="Platform">
          <USelect
            v-model="channel"
            :items="channelOptions"
            class="w-full"
            @update:model-value="resetPage"
          />
        </UFormField>
        <UFormField label="Status">
          <USelect
            v-model="status"
            :items="statusOptions"
            class="w-full"
            @update:model-value="resetPage"
          />
        </UFormField>
        <UFormField label="From">
          <UInput
            v-model="from"
            type="date"
            class="w-full"
            @update:model-value="resetPage"
          />
        </UFormField>
        <UFormField label="To">
          <UInput
            v-model="to"
            type="date"
            class="w-full"
            @update:model-value="resetPage"
          />
        </UFormField>
        <UFormField label="Recipient">
          <UInput
            v-model="search"
            placeholder="Phone or email"
            class="w-full"
            @update:model-value="resetPage"
          />
        </UFormField>
      </div>

      <UAlert
        v-if="error"
        class="mb-4"
        color="error"
        variant="subtle"
        title="Could not load the history"
        :description="error.message"
      />
      <UAlert
        v-if="resendNotice"
        class="mt-4"
        color="success"
        variant="subtle"
        :description="resendNotice"
      />
      <UAlert
        v-if="resendError"
        class="mt-4"
        color="error"
        variant="subtle"
        :description="resendError"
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
          <h2 class="text-base font-semibold" tabindex="-1">Sends ({{ total }})</h2>
        </template>
        <p v-if="rows.length === 0" class="text-sm text-gray-600 dark:text-gray-300">
          No sends match. Ticket, segment, invite and team sends appear here once
          delivered through the portal.
        </p>
        <div v-else class="overflow-x-auto">
          <div class="mb-4 flex flex-wrap justify-end gap-2">
            <ColumnVisibilityMenu
              v-model="historyVisibleKeys"
              :columns="historyColumns"
            />
            <UButton
              color="neutral"
              variant="outline"
              icon="i-lucide-download"
              label="Export CSV"
              :loading="exportingHistory"
              aria-label="Export filtered message history as CSV"
              @click="exportHistoryCsv"
            />
          </div>

          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th class="px-3 py-2"><span class="sr-only">Details</span></th>
                <th v-if="historyColumnVisible('date')" class="px-3 py-2 font-medium">
                  Date · Time
                </th>
                <th
                  v-if="historyColumnVisible('recipient')"
                  class="px-3 py-2 font-medium"
                >
                  Recipient
                </th>
                <th v-if="historyColumnVisible('platform')" class="px-3 py-2 font-medium">
                  Platform
                </th>
                <th v-if="historyColumnVisible('message')" class="px-3 py-2 font-medium">
                  Message
                </th>
                <th v-if="historyColumnVisible('status')" class="px-3 py-2 font-medium">
                  Status
                </th>
                <th
                  v-if="historyColumnVisible('delivered')"
                  class="px-3 py-2 font-medium"
                >
                  Delivered
                </th>
                <th v-if="historyColumnVisible('opened')" class="px-3 py-2 font-medium">
                  Opened
                </th>
                <th v-if="historyColumnVisible('branch')" class="px-3 py-2 font-medium">
                  Branch
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <template v-for="row in rows" :key="row.id">
                <tr class="hover:bg-gray-50 dark:hover:bg-gray-900/60">
                  <td class="px-3 py-2">
                    <UButton
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      :icon="
                        expandedId === row.id
                          ? 'i-lucide-chevron-down'
                          : 'i-lucide-chevron-right'
                      "
                      :aria-label="
                        expandedId === row.id ? 'Hide details' : 'Show details'
                      "
                      @click="toggleRow(row.id)"
                    />
                  </td>
                  <td
                    v-if="historyColumnVisible('date')"
                    class="whitespace-nowrap px-3 py-2 tabular-nums"
                  >
                    {{ formatDateTime(row.sent_at ?? row.created_at) }}
                  </td>
                  <td v-if="historyColumnVisible('recipient')" class="px-3 py-2">
                    {{ row.contact_value ?? 'withheld for this role' }}
                  </td>
                  <td v-if="historyColumnVisible('platform')" class="px-3 py-2">
                    <UBadge color="neutral" variant="subtle">{{ row.channel }}</UBadge>
                  </td>
                  <td
                    v-if="historyColumnVisible('message')"
                    class="max-w-56 truncate px-3 py-2 text-xs text-gray-600 dark:text-gray-300"
                  >
                    {{
                      row.campaign_name ??
                      row.event_title ??
                      row.communication_source ??
                      '—'
                    }}
                    <p v-if="row.error_detail" class="truncate text-xs text-red-600">
                      {{ row.error_detail }}
                    </p>
                  </td>
                  <td v-if="historyColumnVisible('status')" class="px-3 py-2">
                    <NuxtLink
                      :to="`/communications/${row.communication}`"
                      class="underline decoration-dotted"
                    >
                      <UBadge :color="statusColor(row.status)" variant="subtle">
                        {{ row.status }}
                      </UBadge>
                    </NuxtLink>
                  </td>
                  <td
                    v-if="historyColumnVisible('delivered')"
                    class="whitespace-nowrap px-3 py-2 tabular-nums"
                  >
                    {{ formatDateTime(row.delivered_at) }}
                  </td>
                  <td
                    v-if="historyColumnVisible('opened')"
                    class="whitespace-nowrap px-3 py-2 tabular-nums"
                  >
                    {{ formatDateTime(row.read_at) }}
                  </td>
                  <td
                    v-if="historyColumnVisible('branch')"
                    class="px-3 py-2 text-gray-600 dark:text-gray-300"
                  >
                    {{ row.branch_name || '—' }}
                  </td>
                </tr>
                <tr v-if="expandedId === row.id">
                  <td
                    :colspan="historyColspan"
                    class="bg-gray-50 px-4 py-3 dark:bg-gray-900/60"
                  >
                    <dl class="grid gap-2 text-xs sm:grid-cols-2">
                      <div>
                        <dt class="font-medium text-gray-500 dark:text-gray-400">
                          Message
                        </dt>
                        <dd
                          class="mt-0.5 whitespace-pre-wrap text-gray-700 dark:text-gray-300"
                        >
                          {{ row.template_body || row.message_rendered || '—' }}
                        </dd>
                      </div>
                      <div>
                        <dt class="font-medium text-gray-500 dark:text-gray-400">
                          Reference
                        </dt>
                        <dd class="mt-0.5 text-gray-700 dark:text-gray-300">
                          {{ row.message_rendered || '—' }}
                        </dd>
                      </div>
                      <div>
                        <dt class="font-medium text-gray-500 dark:text-gray-400">
                          Consent basis
                        </dt>
                        <dd class="mt-0.5 text-gray-700 dark:text-gray-300">
                          {{ row.consent_basis }}
                        </dd>
                      </div>
                      <div>
                        <dt class="font-medium text-gray-500 dark:text-gray-400">
                          Provider id
                        </dt>
                        <dd class="mt-0.5 font-mono text-gray-700 dark:text-gray-300">
                          {{ row.provider_message_id || '—' }}
                        </dd>
                      </div>
                      <div>
                        <dt class="font-medium text-gray-500 dark:text-gray-400">
                          Event
                        </dt>
                        <dd class="mt-0.5 text-gray-700 dark:text-gray-300">
                          {{ row.event_title ?? row.communication_source ?? '—' }}
                        </dd>
                      </div>
                      <div class="sm:col-span-2">
                        <dt class="font-medium text-gray-500 dark:text-gray-400">
                          Failure detail
                        </dt>
                        <dd class="mt-0.5 text-gray-700 dark:text-gray-300">
                          {{ row.error_detail || '—' }}
                        </dd>
                      </div>
                      <div>
                        <dt class="font-medium text-gray-500 dark:text-gray-400">Sent</dt>
                        <dd class="mt-0.5 tabular-nums text-gray-700 dark:text-gray-300">
                          {{ formatDateTime(row.sent_at) }}
                        </dd>
                      </div>
                      <div>
                        <dt class="font-medium text-gray-500 dark:text-gray-400">
                          Branch
                        </dt>
                        <dd class="mt-0.5 text-gray-700 dark:text-gray-300">
                          {{ row.branch_name || '—' }}
                        </dd>
                      </div>
                    </dl>
                    <div v-if="row.status === 'failed'" class="mt-3">
                      <UButton
                        size="sm"
                        label="Resend"
                        icon="i-lucide-rotate-ccw"
                        :loading="resendingId === row.id"
                        @click="resendRow(row)"
                      />
                      <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                        Re-sends the same message to the same {{ row.channel }} contact.
                      </p>
                    </div>
                  </td>
                </tr>
              </template>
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
