<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { branchOptions, branchesPending } = useBranchOptions()
const route = useRoute()
const showForm = ref(false)
/** AFC-897: the Forms hub links here with ?new=1 to open the create form directly. */
onMounted(() => {
  if (route.query.new !== undefined) showForm.value = true
})
const form = ref({ title: '', body: '', publish_from: '', publish_to: '', branch: '' })
const error = ref('')
const saving = ref(false)

const { data, pending, refresh } = await useAsyncData('announcements-list', () =>
  api.get<{ data: Record<string, unknown>[] }>('/api/announcements'),
)

async function create() {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    await api.post('/api/announcements', {
      title: form.value.title,
      ...(form.value.body ? { body: form.value.body } : {}),
      ...(form.value.publish_from
        ? { publish_from: new Date(form.value.publish_from).toISOString() }
        : {}),
      ...(form.value.publish_to
        ? { publish_to: new Date(form.value.publish_to).toISOString() }
        : {}),
      ...(form.value.branch ? { branch: form.value.branch } : {}),
    })
    showForm.value = false
    form.value = { title: '', body: '', publish_from: '', publish_to: '', branch: '' }
    await refresh()
  } catch (cause) {
    error.value =
      (cause as { message?: string }).message ?? 'Could not draft the announcement'
  } finally {
    saving.value = false
  }
}

const rows = computed(() => data.value?.data ?? [])

/** Table columns (board Dec 2026): toggleable + exported (loaded set). */
const announcementColumns: TableColumnDef<Record<string, unknown>>[] = [
  { key: 'title', label: 'Title', value: (r) => String(r.title ?? '') },
  { key: 'status', label: 'Status', value: (r) => String(r.status ?? '') },
  {
    key: 'window',
    label: 'Window',
    value: (r) => `${String(r.publish_from ?? '')} → ${String(r.publish_to ?? '')}`,
  },
  {
    key: 'branch',
    label: 'Branch',
    defaultVisible: false,
    value: (r) => String(r.branch_name ?? r.branch ?? ''),
  },
]
const {
  visibleKeys: announcementVisibleKeys,
  orderedVisibleColumns: announcementVisibleColumns,
  isVisible: announcementColumnVisible,
} = useColumnVisibility('announcements', announcementColumns)

/** Export the loaded set with the visible columns. */
function exportAnnouncementsCsv(): void {
  const cols: TableColumnDef<Record<string, unknown>>[] = announcementVisibleColumns.value
  downloadCsv(
    `announcements-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    rows.value.map((r: Record<string, unknown>) => cols.map((c) => c.value?.(r) ?? '')),
  )
}

/** Dashboard strip (AFC-588): no server filters — display-only total, no new backend. */
const stripItems = computed(() => [
  {
    label: 'Announcements',
    value: rows.value.length,
    to: null,
    hint: 'Total in view',
  },
])
</script>

<template>
  <div>
    <PageHeader
      title="Announcements"
      description="Draft → scheduled → published, with approval. Readers see published rows inside the window."
    >
      <template #actions>
        <PermissionGate :collection="COLLECTIONS.announcements" action="create">
          <UButton
            label="Draft announcement"
            icon="i-lucide-plus"
            @click="showForm = !showForm"
          />
        </PermissionGate>
      </template>
    </PageHeader>
    <SectionHubTabs group="admin" active="/announcements" />

    <CustomFormRenderer module="announcements" class="mt-4" />

    <DashboardStrip :items="stripItems" />

    <UModal v-model:open="showForm" title="New draft" :dismissible="false">
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Title">
            <UInput v-model="form.title" class="w-full" placeholder="Title" />
          </UFormField>
          <UFormField label="Branch" hint="Blank means area-wide; area staff only.">
            <EntitySelect
              v-model="form.branch"
              :items="branchOptions"
              placeholder="Select branch…"
              :loading="branchesPending"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Body" class="sm:col-span-2">
            <UTextarea v-model="form.body" class="w-full" placeholder="Body" :rows="4" />
          </UFormField>
          <div class="grid gap-3 sm:col-span-2 sm:grid-cols-2">
            <UFormField label="Publish from">
              <UInput v-model="form.publish_from" type="datetime-local" class="w-full" />
            </UFormField>
            <UFormField label="Publish to">
              <UInput v-model="form.publish_to" type="datetime-local" class="w-full" />
            </UFormField>
          </div>
        </div>
        <UAlert
          v-if="error"
          class="mt-4"
          color="error"
          variant="subtle"
          title="Could not save the draft"
          :description="error"
        />
        <div class="mt-4 flex justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showForm = false"
          />
          <UButton
            label="Save draft"
            icon="i-lucide-check"
            :loading="saving"
            :disabled="saving"
            @click="create"
          />
        </div>
      </template>
    </UModal>

    <UCard>
      <div class="mt-4 flex flex-wrap justify-end gap-2">
        <ColumnVisibilityMenu
          v-model="announcementVisibleKeys"
          :columns="announcementColumns"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-download"
          label="Export CSV"
          aria-label="Export filtered announcements as CSV"
          @click="exportAnnouncementsCsv"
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
        title="No announcements yet"
        description="Draft the first announcement for this scope."
      >
        <PermissionGate :collection="COLLECTIONS.announcements" action="create">
          <UButton class="mt-4" label="Draft announcement" @click="showForm = true" />
        </PermissionGate>
      </EmptyState>

      <div v-else class="overflow-x-auto">
        <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <th v-if="announcementColumnVisible('title')" class="px-3 py-2 font-medium">
                Title
              </th>
              <th
                v-if="announcementColumnVisible('status')"
                class="px-3 py-2 font-medium"
              >
                Status
              </th>
              <th
                v-if="announcementColumnVisible('window')"
                class="px-3 py-2 font-medium"
              >
                Window
              </th>
              <th
                v-if="announcementColumnVisible('branch')"
                class="px-3 py-2 font-medium"
              >
                Branch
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
              <td v-if="announcementColumnVisible('title')" class="px-3 py-3">
                <NuxtLink
                  :to="`/announcements/${String(row.id)}`"
                  class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                >
                  {{ row.title }}
                </NuxtLink>
              </td>
              <td v-if="announcementColumnVisible('status')" class="px-3 py-3">
                <UBadge color="neutral" variant="subtle">{{ row.status }}</UBadge>
              </td>
              <td
                v-if="announcementColumnVisible('window')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ row.publish_from ?? '—' }} → {{ row.publish_to ?? '—' }}
              </td>
              <td
                v-if="announcementColumnVisible('branch')"
                class="px-3 py-3 text-gray-600 dark:text-gray-300"
              >
                {{ row.branch_name || row.branch || 'Area-wide' }}
              </td>
              <td class="px-3 py-3 text-right">
                <UButton
                  :to="`/announcements/${String(row.id)}`"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  icon="i-lucide-arrow-right"
                  aria-label="Open announcement"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
