<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import {
  YOUTH_POC_ROLES,
  YOUTH_POC_ROLE_LABELS,
  AFCF_PORTAL_URL,
  AFCF_JAMBITES_URL,
} from '@afc/shared'
import type { BranchSummary, PersonDetail, ZoneSummary } from '~/types/portal'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { confirm: confirmAction } = useConfirmDialog()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

interface PocRow {
  id: string
  name: string
  role: string
  person: string | null
  email: string | null
  phone: string | null
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  status: string
  notes: string | null
  source?: string | null
}

const { data, pending, error, refresh } = await useAsyncData('youth-pocs', () =>
  api.get<{ data: PocRow[] }>('/api/youth/pocs'),
)
const rows = computed<PocRow[]>(() => data.value?.data ?? [])

const branches = await useAsyncData('youth-pocs-branches', async () => {
  try {
    return await api.get<BranchSummary[]>('/api/branches')
  } catch {
    return [] as BranchSummary[]
  }
})
const zones = await useAsyncData('youth-pocs-zones', async () => {
  try {
    return await api.get<ZoneSummary[]>('/api/zones')
  } catch {
    return [] as ZoneSummary[]
  }
})

const search = ref('')
const roleFilter = ref('all')
const statusFilter = ref('all')
const branchFilter = ref('all')
const zoneFilter = ref('all')

const pocRoleOptions = YOUTH_POC_ROLES.map((r: string) => ({
  label: YOUTH_POC_ROLE_LABELS[r] ?? r,
  value: r,
}))
const roleOptions = computed(() => [
  { label: 'Any role', value: 'all' },
  ...YOUTH_POC_ROLES.map((role) => ({
    label: YOUTH_POC_ROLE_LABELS[role] ?? role,
    value: role,
  })),
])
const branchFilterOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const r of rows.value)
    if (r.branch && r.branch_name) seen.set(r.branch, r.branch_name)
  return [
    { label: 'All branches', value: 'all' },
    ...[...seen.entries()].map(([value, label]) => ({ label, value })),
  ]
})

const zoneFilterOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const r of rows.value) if (r.zone && r.zone_name) seen.set(r.zone, r.zone_name)
  return [
    { label: 'All zones', value: 'all' },
    ...[...seen.entries()].map(([value, label]) => ({ label, value })),
  ]
})

const filtered = computed<PocRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r: PocRow) => {
    if (roleFilter.value !== 'all' && r.role !== roleFilter.value) return false
    if (statusFilter.value !== 'all' && r.status !== statusFilter.value) return false
    if (branchFilter.value !== 'all' && r.branch !== branchFilter.value) return false
    if (zoneFilter.value !== 'all' && r.zone !== zoneFilter.value) return false
    if (q) {
      const hay =
        `${r.name} ${r.email ?? ''} ${r.phone ?? ''} ${r.branch_name ?? ''} ${r.zone_name ?? ''} ${r.notes ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

const columns: TableColumnDef<PocRow>[] = [
  { key: 'name', label: 'Name', value: (r) => r.name },
  { key: 'role', label: 'Role', value: (r) => YOUTH_POC_ROLE_LABELS[r.role] ?? r.role },
  { key: 'phone', label: 'Phone', value: (r) => r.phone ?? '' },
  { key: 'email', label: 'Email', value: (r) => r.email ?? '' },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'zone', label: 'Zone', value: (r) => r.zone_name ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status },
  {
    key: 'source',
    label: 'Source',
    defaultVisible: false,
    value: (r) => (r.source === 'youth_officer' ? 'Youth officer (auto)' : 'Manual'),
  },
  { key: 'notes', label: 'Notes', defaultVisible: false, value: (r) => r.notes ?? '' },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-pocs',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<PocRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-pocs-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    filtered.value.map((r: PocRow) =>
      cols.map((c: TableColumnDef<PocRow>) => c.value?.(r) ?? ''),
    ),
  )
}

const showForm = ref(false)
const editingId = ref<string | null>(null)
const editingRow = ref<PocRow | null>(null)
const form = ref({
  person: '',
  role: 'zonal_rep',
  status: 'active',
  notes: '',
})
const personDetail = ref<PersonDetail | null>(null)
const personLoading = ref(false)
const personError = ref('')
const saving = ref(false)
const formError = ref('')
const notice = ref('')

const selectedBranchRow = computed(
  () =>
    (branches.data.value ?? []).find(
      (b: BranchSummary) => b.id === personDetail.value?.branch,
    ) ?? null,
)
const displayName = computed(() =>
  personDetail.value
    ? personDetail.value.preferred_name ||
      [personDetail.value.first_name, personDetail.value.last_name]
        .filter(Boolean)
        .join(' ')
    : (editingRow.value?.name ?? ''),
)
const displayPhone = computed(
  () => personDetail.value?.phone ?? editingRow.value?.phone ?? null,
)
const displayEmail = computed(
  () => personDetail.value?.email ?? editingRow.value?.email ?? null,
)
const displayBranch = computed(
  () =>
    selectedBranchRow.value?.name ??
    personDetail.value?.branch_name ??
    editingRow.value?.branch_name ??
    null,
)
const displayZone = computed(() => {
  const zoneId = selectedBranchRow.value?.zone
  if (zoneId) {
    const hit = (zones.data.value ?? []).find((z: ZoneSummary) => z.id === zoneId)
    if (hit) return hit.name
  }
  return editingRow.value?.zone_name ?? null
})

async function loadPerson(personId: string): Promise<void> {
  personDetail.value = null
  personError.value = ''
  if (!personId) return
  personLoading.value = true
  try {
    personDetail.value = await api.get<PersonDetail>(`/api/people/${personId}`)
  } catch (cause) {
    personError.value =
      cause instanceof Error ? cause.message : 'Could not load that person'
  } finally {
    personLoading.value = false
  }
}

watch(
  () => form.value.person,
  (personId: string, previous: string) => {
    if (personId === previous) return
    editingRow.value = editingId.value ? null : editingRow.value
    void loadPerson(personId)
  },
)

function openCreate(): void {
  editingId.value = null
  editingRow.value = null
  personDetail.value = null
  personError.value = ''
  form.value = {
    person: '',
    role: 'zonal_rep',
    status: 'active',
    notes: '',
  }
  formError.value = ''
  showForm.value = true
}

function openEdit(row: PocRow): void {
  editingId.value = row.id
  editingRow.value = row
  form.value = {
    person: row.person ?? '',
    role: row.role,
    status: row.status,
    notes: row.notes ?? '',
  }
  personDetail.value = null
  personError.value = ''
  if (row.person) void loadPerson(row.person)
  formError.value = ''
  showForm.value = true
}

async function savePoc(): Promise<void> {
  formError.value = ''
  if (!form.value.person) {
    formError.value = 'Choose a person from the church database.'
    return
  }
  if (personLoading.value) {
    formError.value = 'Wait for the selected person to finish loading.'
    return
  }
  const payload = {
    person: form.value.person,
    role: form.value.role,
    status: form.value.status,
    notes: form.value.notes.trim() || null,
  }
  saving.value = true
  try {
    if (editingId.value) {
      await api.patch(`/api/youth/pocs/${editingId.value}`, payload)
      notice.value = 'POC updated.'
    } else {
      await api.post('/api/youth/pocs', payload)
      notice.value = 'POC added.'
    }
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value = cause instanceof Error ? cause.message : 'Could not save the POC'
  } finally {
    saving.value = false
  }
}

async function removePoc(row: PocRow): Promise<void> {
  const ok = await confirmAction({
    title: 'Remove POC?',
    message: `Remove ${row.name} from the POC portal?`,
    confirmLabel: 'Remove POC',
  })
  if (!ok) return
  try {
    await api.remove(`/api/youth/pocs/${row.id}`)
    notice.value = `Removed ${row.name}.`
    await refresh()
  } catch (cause) {
    formError.value = cause instanceof Error ? cause.message : 'Could not remove the POC'
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Youth POCs portal"
      description="POCs are liaison officers, not tutors: they follow up students across all branches under their zone so every candidate completes the checklist, and assist with admission and registration. Phone, email, branch and zone fill automatically from the church database."
    >
      <template #actions>
        <UButton icon="i-lucide-plus" label="Add POC" @click="openCreate" />
      </template>
    </PageHeader>
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/pocs" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load POCs"
      :description="error.message"
    />
    <UAlert
      v-if="notice"
      class="mb-3"
      color="success"
      variant="subtle"
      title="Done"
      :description="notice"
    />

    <UCard v-if="!error">
      <div class="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search POC, phone, role, zone…"
          aria-label="Search POCs"
        />
        <USelect v-model="roleFilter" :items="roleOptions" aria-label="Filter by role" />
        <USelect
          v-model="branchFilter"
          :items="branchFilterOptions"
          aria-label="Filter by branch"
        />
        <USelect
          v-model="zoneFilter"
          :items="zoneFilterOptions"
          aria-label="Filter by zone"
        />
        <div class="flex items-center justify-end gap-2">
          <USelect
            v-model="statusFilter"
            :items="[
              { label: 'Any status', value: 'all' },
              { label: 'Active', value: 'active' },
              { label: 'Inactive', value: 'inactive' },
            ]"
            aria-label="Filter by status"
            class="w-36"
          />
          <ColumnVisibilityMenu v-model="visibleKeys" :columns="columns" />
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-lucide-download"
            label="Export CSV"
            @click="exportCsv"
          />
        </div>
      </div>

      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-10"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <p v-else-if="filtered.length === 0" class="py-6 text-sm text-gray-500">
        No POCs recorded yet. Add zonal representatives, branch youth leaders and
        admissions/checklist liaison POCs from the church database.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="isVisible('name')" class="px-3 py-2 font-medium">Name</th>
              <th v-if="isVisible('role')" class="px-3 py-2 font-medium">Role</th>
              <th v-if="isVisible('phone')" class="px-3 py-2 font-medium">Phone</th>
              <th v-if="isVisible('email')" class="px-3 py-2 font-medium">Email</th>
              <th v-if="isVisible('branch')" class="px-3 py-2 font-medium">Branch</th>
              <th v-if="isVisible('zone')" class="px-3 py-2 font-medium">Zone</th>
              <th v-if="isVisible('status')" class="px-3 py-2 font-medium">Status</th>
              <th v-if="isVisible('notes')" class="px-3 py-2 font-medium">Notes</th>
              <th class="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, index) in filtered"
              :key="r.id"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td v-if="isVisible('name')" class="px-3 py-2 font-medium">{{ r.name }}</td>
              <td v-if="isVisible('role')" class="px-3 py-2">
                <UBadge color="neutral" variant="subtle">
                  {{ YOUTH_POC_ROLE_LABELS[r.role] ?? r.role }}
                </UBadge>
              </td>
              <td v-if="isVisible('phone')" class="px-3 py-2">
                <a
                  v-if="r.phone"
                  :href="`tel:${r.phone}`"
                  class="text-primary-600 hover:underline"
                >
                  {{ r.phone }}
                </a>
                <span v-else class="text-gray-400">—</span>
              </td>
              <td v-if="isVisible('email')" class="px-3 py-2">
                <a
                  v-if="r.email"
                  :href="`mailto:${r.email}`"
                  class="text-primary-600 hover:underline"
                >
                  {{ r.email }}
                </a>
                <span v-else class="text-gray-400">—</span>
              </td>
              <td v-if="isVisible('branch')" class="px-3 py-2">
                {{ r.branch_name ?? '—' }}
              </td>
              <td v-if="isVisible('zone')" class="px-3 py-2">{{ r.zone_name ?? '—' }}</td>
              <td v-if="isVisible('status')" class="px-3 py-2">
                <UBadge
                  :color="r.status === 'active' ? 'success' : 'neutral'"
                  variant="subtle"
                >
                  {{ r.status }}
                </UBadge>
              </td>
              <td v-if="isVisible('notes')" class="px-3 py-2">{{ r.notes ?? '—' }}</td>
              <td class="px-3 py-2">
                <div class="flex gap-1">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="openEdit(r)"
                  />
                  <UButton
                    size="xs"
                    color="error"
                    variant="ghost"
                    icon="i-lucide-trash-2"
                    aria-label="Remove POC"
                    @click="removePoc(r)"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UCard class="mt-4">
      <template #header>
        <h2 class="text-sm font-semibold">POC portals & references</h2>
      </template>
      <div class="flex flex-wrap gap-2">
        <UButton
          :to="AFCF_PORTAL_URL"
          target="_blank"
          external
          icon="i-lucide-external-link"
          label="AFCF portal"
        />
        <UButton
          :to="AFCF_JAMBITES_URL"
          target="_blank"
          external
          color="neutral"
          variant="outline"
          icon="i-lucide-external-link"
          label="AFCF Jambites"
        />
        <UButton
          to="https://youth.afmweca.org"
          target="_blank"
          external
          color="neutral"
          variant="outline"
          icon="i-lucide-external-link"
          label="YDD youth site"
        />
      </div>
    </UCard>

    <UModal
      v-model:open="showForm"
      :title="editingId ? 'Edit POC' : 'Add POC'"
      description="Select a person from the church database. Phone, email, branch and zone are pulled from their record and cannot be typed here. POCs are liaison officers for checklist follow-up and admission/registration support, not tutors."
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Person (church database)" class="sm:col-span-2" required>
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

          <div
            class="rounded-lg border border-gray-200 p-3 sm:col-span-2 dark:border-gray-800"
          >
            <div
              v-if="personLoading"
              role="status"
              aria-live="polite"
              class="flex items-center gap-2 text-sm text-gray-500"
            >
              <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
              Loading person record…
            </div>
            <UAlert
              v-else-if="personError"
              color="error"
              variant="subtle"
              title="Could not load person"
              :description="personError"
            />
            <p v-else-if="!form.person" class="text-sm text-gray-500 dark:text-gray-400">
              Choose a person to auto-fill their name, phone, email, branch and zone.
            </p>
            <dl v-else class="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt class="text-xs text-gray-500">Name</dt>
                <dd class="font-medium">{{ displayName || '—' }}</dd>
              </div>
              <div>
                <dt class="text-xs text-gray-500">Phone</dt>
                <dd>{{ displayPhone || 'Not on record' }}</dd>
              </div>
              <div>
                <dt class="text-xs text-gray-500">Email</dt>
                <dd class="break-all">{{ displayEmail || 'Not on record' }}</dd>
              </div>
              <div>
                <dt class="text-xs text-gray-500">Branch</dt>
                <dd>{{ displayBranch || 'No branch on record' }}</dd>
              </div>
              <div>
                <dt class="text-xs text-gray-500">Zone</dt>
                <dd>{{ displayZone || 'Not on record' }}</dd>
              </div>
            </dl>
          </div>

          <UFormField label="Role">
            <USelect v-model="form.role" :items="pocRoleOptions" class="w-full" />
          </UFormField>
          <UFormField label="Status">
            <USelect
              v-model="form.status"
              :items="[
                { label: 'Active', value: 'active' },
                { label: 'Inactive', value: 'inactive' },
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Notes" class="sm:col-span-2">
            <UInput v-model="form.notes" class="w-full" />
          </UFormField>
        </div>
        <UAlert
          v-if="formError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not save"
          :description="formError"
        />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showForm = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save POC"
            :loading="saving"
            :disabled="!form.person || personLoading"
            @click="savePoc"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
