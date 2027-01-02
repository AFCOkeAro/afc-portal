<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { Paginated } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { personOptions, personPending, onPersonSearch, personById } = usePersonSearch()
const { branchOptions, branchesPending } = useBranchOptions()
const route = useRoute()

function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}

const status = ref(queryParam('status') ?? 'all')

/** Same-page strip navigation (AFC-588): query-only link, sync the filter. */
watch(
  () => route.query,
  (next: typeof route.query) => {
    const statusNext = typeof next.status === 'string' ? next.status : null
    if (statusNext && statusNext !== status.value) status.value = statusNext
  },
)
const showForm = ref(false)
onMounted(() => {
  if (route.query.new !== undefined) showForm.value = true
})
const form = ref({
  person: '',
  from_branch: '',
  to_branch: '',
  other_branch: '',
  transfer_type: 'domestic',
  destination_country: '',
  reason: '',
  effective_date: '',
})
/**
 * Outside-area destination (board request Dec 2026): "Other" clears the
 * branch picker and takes a typed name for reference — no portal branch row
 * exists beyond the area, so the transfer records the name instead.
 */
const isOther = ref(false)
const error = ref('')

watch(
  () => form.value.person,
  async (personId: string) => {
    if (!personId) {
      form.value.from_branch = ''
      return
    }
    // Auto-fill from the person's own branch (search row first, then the
    // detail record) — branch is the person's home branch on people.
    const hit = personById.value.get(personId)
    if (hit?.branch) {
      form.value.from_branch = String(hit.branch)
      return
    }
    try {
      const res = await api.get<{ data: Record<string, unknown> }>(
        `/api/people/${personId}`,
      )
      const branch = res.data?.branch
      if (typeof branch === 'string') form.value.from_branch = branch
      else if (branch && typeof branch === 'object' && 'id' in branch)
        form.value.from_branch = String((branch as { id: string }).id)
    } catch {
      form.value.from_branch = ''
    }
  },
)

const query = computed(() => ({
  ...(status.value !== 'all' ? { status: status.value } : {}),
}))
const { data, pending, refresh } = await useAsyncData(
  'transfers-list',
  () =>
    api.get<{ data: Record<string, unknown>[] }>('/api/transfers', {
      query: query.value,
    }),
  { watch: [query] },
)

async function create() {
  error.value = ''
  try {
    await api.post('/api/transfers', {
      person: form.value.person,
      from_branch: form.value.from_branch,
      to_branch: isOther.value ? null : form.value.to_branch,
      other_branch: isOther.value ? form.value.other_branch.trim() : null,
      transfer_type: form.value.transfer_type,
      ...(form.value.destination_country
        ? { destination_country: form.value.destination_country }
        : {}),
      ...(form.value.reason ? { reason: form.value.reason } : {}),
      ...(form.value.effective_date ? { effective_date: form.value.effective_date } : {}),
    })
    showForm.value = false
    form.value = {
      person: '',
      from_branch: '',
      to_branch: '',
      other_branch: '',
      transfer_type: 'domestic',
      destination_country: '',
      reason: '',
      effective_date: '',
    }
    await refresh()
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not record the transfer'
  }
}

const statusOptions = [
  { label: 'All statuses', value: 'all' },
  { label: 'Requested', value: 'requested' },
  { label: 'Approved', value: 'approved' },
  { label: 'Completed', value: 'completed' },
  { label: 'Rejected', value: 'rejected' },
]

const rows = computed(() => data.value?.data ?? [])

/** Table columns (board Dec 2026): toggleable + exported with the filters. */
const transferColumns: TableColumnDef<Record<string, unknown>>[] = [
  {
    key: 'person',
    label: 'Person',
    value: (r) => String(r.person_name ?? r.person ?? ''),
  },
  {
    key: 'route',
    label: 'From → To',
    value: (r) =>
      `${String(r.from_branch_name ?? r.from_branch ?? '')} → ${String(
        r.to_display ?? r.to_branch_name ?? r.to_branch ?? '',
      )}`,
  },
  { key: 'status', label: 'Status', value: (r) => String(r.status ?? '') },
  {
    key: 'effective',
    label: 'Effective date',
    defaultVisible: false,
    value: (r) => String(r.effective_date ?? ''),
  },
  {
    key: 'type',
    label: 'Type',
    defaultVisible: false,
    value: (r) => String(r.transfer_type ?? ''),
  },
  {
    key: 'reason',
    label: 'Reason',
    defaultVisible: false,
    value: (r) => String(r.reason ?? ''),
  },
]
const {
  visibleKeys: transferVisibleKeys,
  orderedVisibleColumns: transferVisibleColumns,
  isVisible: transferColumnVisible,
} = useColumnVisibility('transfers', transferColumns)

const exportingTransfers = ref(false)
/** Export exactly the filtered set (all pages) with the visible columns. */
async function exportTransfersCsv(): Promise<void> {
  exportingTransfers.value = true
  try {
    const all = await fetchAllPages<Record<string, unknown>>(
      (page) =>
        api.get<{ data: Record<string, unknown>[]; meta: { total: number } }>(
          '/api/transfers',
          { query: { ...query.value, page, limit: 200 } },
        ) as unknown as Promise<Paginated<Record<string, unknown>>>,
    )
    const cols: TableColumnDef<Record<string, unknown>>[] = transferVisibleColumns.value
    downloadCsv(
      `transfers-${new Date().toISOString().slice(0, 10)}.csv`,
      cols.map((c) => c.label),
      all.map((r) => cols.map((c) => c.value?.(r) ?? '')),
    )
  } finally {
    exportingTransfers.value = false
  }
}

/** Dashboard strip (AFC-588): figures from list-meta counts, no new backend. */
async function countTransfers(params: Record<string, string>): Promise<number> {
  const res = await api.get<{
    data: Record<string, unknown>[]
    meta: { total: number }
  }>('/api/transfers', { query: { page: 1, limit: 1, ...params } })
  return res.meta.total
}

const { data: stripCounts } = await useAsyncData('transfers-strip', () =>
  Promise.all([
    countTransfers({}),
    countTransfers({ status: 'requested' }),
    countTransfers({ status: 'approved' }),
    countTransfers({ status: 'completed' }),
  ]),
)

const stripItems = computed(() => [
  {
    label: 'Transfers',
    value: stripCounts.value?.[0] ?? null,
    to: '/transfers?status=all',
    hint: 'Open filtered list',
  },
  {
    label: 'Requested',
    value: stripCounts.value?.[1] ?? null,
    to: '/transfers?status=requested',
    hint: 'Open filtered list',
  },
  {
    label: 'Approved',
    value: stripCounts.value?.[2] ?? null,
    to: '/transfers?status=approved',
    hint: 'Open filtered list',
  },
  {
    label: 'Completed',
    value: stripCounts.value?.[3] ?? null,
    to: '/transfers?status=completed',
    hint: 'Open filtered list',
  },
])
</script>

<template>
  <div>
    <PageHeader
      title="Transfers"
      description="Branch-to-branch moves. Approval moves the home branch."
    >
      <template #actions>
        <UButton
          to="/api/transfers/export.csv"
          external
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
        />
        <PermissionGate :collection="COLLECTIONS.transfers" action="create">
          <UButton
            label="Record transfer"
            icon="i-lucide-plus"
            @click="showForm = !showForm"
          />
        </PermissionGate>
      </template>
    </PageHeader>
    <SectionHubTabs group="office" active="/transfers" />

    <DashboardStrip :items="stripItems" />

    <UModal v-model:open="showForm" title="New transfer" :dismissible="false">
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Person">
            <EntitySelect
              v-model="form.person"
              :items="personOptions"
              placeholder="Type a name to search…"
              :loading="personPending"
              server-search
              class="w-full"
              @update:search-term="onPersonSearch"
            />
          </UFormField>
          <UFormField label="Effective date">
            <UInput v-model="form.effective_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="From branch (auto-filled from person)">
            <EntitySelect
              v-model="form.from_branch"
              :items="branchOptions"
              placeholder="Pick a person first…"
              :loading="branchesPending"
              disabled
              class="w-full"
              aria-label="From branch"
            />
          </UFormField>
          <UFormField label="Transfer type">
            <USelect
              v-model="form.transfer_type"
              :items="[
                { label: 'Within Nigeria', value: 'domestic' },
                { label: 'International', value: 'international' },
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Destination">
            <USelect
              v-model="isOther"
              :items="[
                { label: 'A branch in this area', value: false },
                { label: 'Other (outside area) — type the name', value: true },
              ]"
              value-key="value"
              class="w-full"
              aria-label="Destination kind"
            />
          </UFormField>
          <UFormField v-if="isOther" label="Outside branch name (reference)">
            <UInput
              v-model="form.other_branch"
              placeholder="e.g. Ibadan Central"
              class="w-full"
              aria-label="Outside branch name"
            />
          </UFormField>
          <UFormField v-if="!isOther" label="To branch">
            <EntitySelect
              v-model="form.to_branch"
              :items="branchOptions"
              placeholder="Select destination branch…"
              :loading="branchesPending"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="form.transfer_type === 'international'"
            label="Destination country"
          >
            <UInput
              v-model="form.destination_country"
              class="w-full"
              placeholder="e.g. United Kingdom"
            />
          </UFormField>
          <UFormField label="Reason" class="sm:col-span-2">
            <UTextarea v-model="form.reason" class="w-full" placeholder="Reason" />
          </UFormField>
        </div>
        <UAlert
          v-if="error"
          class="mt-4"
          color="error"
          variant="subtle"
          title="Could not record the transfer"
          :description="error"
        />
        <div class="mt-4 flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showForm = false"
          />
          <UButton label="Save" icon="i-lucide-check" @click="create" />
        </div>
      </template>
    </UModal>

    <UCard>
      <div class="grid gap-3 sm:grid-cols-3">
        <USelect
          v-model="status"
          :items="statusOptions"
          class="w-full"
          aria-label="Filter by status"
        />
      </div>

      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <ColumnVisibilityMenu v-model="transferVisibleKeys" :columns="transferColumns" />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
          :loading="exportingTransfers"
          aria-label="Export filtered transfers as CSV"
          @click="exportTransfersCsv"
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
        v-else-if="rows.length === 0"
        title="No transfers match these filters"
        description="Record the first branch-to-branch move."
      >
        <PermissionGate :collection="COLLECTIONS.transfers" action="create">
          <UButton class="mt-4" label="Record transfer" @click="showForm = true" />
        </PermissionGate>
      </EmptyState>

      <div v-else class="mt-4 overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <th v-if="transferColumnVisible('person')" class="px-3 py-2 font-medium">
                Person
              </th>
              <th v-if="transferColumnVisible('route')" class="px-3 py-2 font-medium">
                From → To
              </th>
              <th v-if="transferColumnVisible('status')" class="px-3 py-2 font-medium">
                Status
              </th>
              <th v-if="transferColumnVisible('effective')" class="px-3 py-2 font-medium">
                Effective date
              </th>
              <th v-if="transferColumnVisible('type')" class="px-3 py-2 font-medium">
                Type
              </th>
              <th v-if="transferColumnVisible('reason')" class="px-3 py-2 font-medium">
                Reason
              </th>
              <th class="px-3 py-2"><span class="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="row in rows"
              :key="String(row.id)"
              class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <td
                v-if="transferColumnVisible('person')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ row.person_name ?? row.person }}
              </td>
              <td
                v-if="transferColumnVisible('route')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ row.from_branch_name ?? row.from_branch }} →
                {{ row.to_display ?? row.to_branch_name ?? row.to_branch }}
              </td>
              <td v-if="transferColumnVisible('status')" class="px-3 py-3">
                <UBadge color="neutral" variant="subtle">{{ row.status }}</UBadge>
              </td>
              <td
                v-if="transferColumnVisible('effective')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ row.effective_date ?? '—' }}
              </td>
              <td
                v-if="transferColumnVisible('type')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ row.transfer_type ?? '—' }}
              </td>
              <td
                v-if="transferColumnVisible('reason')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ row.reason ?? '—' }}
              </td>
              <td class="px-3 py-3 text-right">
                <UButton
                  :to="`/transfers/${String(row.id)}`"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-arrow-right"
                  aria-label="Open transfer"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
