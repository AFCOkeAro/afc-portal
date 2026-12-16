<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import {
  YOUTH_POC_ROLES,
  YOUTH_POC_ROLE_LABELS,
  AFCF_PORTAL_URL,
  AFCF_JAMBITES_URL,
} from '@afc/shared'
import type { BranchSummary } from '~/types/portal'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface PocRow {
  id: string
  name: string
  role: string
  person: string | null
  email: string | null
  phone: string | null
  subjects: string | null
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  status: string
  notes: string | null
}

const { data, pending, error, refresh } = await useAsyncData('youth-pocs', () =>
  api.get<{ data: PocRow[] }>('/api/youth/pocs'),
)
const rows = computed<PocRow[]>(() => data.value?.data ?? [])

const branches = await useAsyncData('youth-pocs-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)
const branchOptions = computed(() => [
  { label: 'No branch (zone/area level)', value: '__none__' },
  ...(branches.data.value ?? []).map((b) => ({ label: b.name, value: b.id })),
])

const search = ref('')
const roleFilter = ref('all')
const statusFilter = ref('all')
const branchFilter = ref('all')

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

const filtered = computed<PocRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r: PocRow) => {
    if (roleFilter.value !== 'all' && r.role !== roleFilter.value) return false
    if (statusFilter.value !== 'all' && r.status !== statusFilter.value) return false
    if (branchFilter.value !== 'all' && r.branch !== branchFilter.value) return false
    if (q) {
      const hay =
        `${r.name} ${r.email ?? ''} ${r.phone ?? ''} ${r.subjects ?? ''}`.toLowerCase()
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
  { key: 'subjects', label: 'Subjects', value: (r) => r.subjects ?? '' },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'zone', label: 'Zone', value: (r) => r.zone_name ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status },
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
const form = ref({
  name: '',
  role: 'tutor',
  phone: '',
  email: '',
  subjects: '',
  branch: '__none__',
  status: 'active',
  notes: '',
})
const saving = ref(false)
const formError = ref('')
const notice = ref('')

function openCreate(): void {
  editingId.value = null
  form.value = {
    name: '',
    role: 'tutor',
    phone: '',
    email: '',
    subjects: '',
    branch: '__none__',
    status: 'active',
    notes: '',
  }
  formError.value = ''
  showForm.value = true
}

function openEdit(row: PocRow): void {
  editingId.value = row.id
  form.value = {
    name: row.name,
    role: row.role,
    phone: row.phone ?? '',
    email: row.email ?? '',
    subjects: row.subjects ?? '',
    branch: row.branch ?? '__none__',
    status: row.status,
    notes: row.notes ?? '',
  }
  formError.value = ''
  showForm.value = true
}

async function savePoc(): Promise<void> {
  formError.value = ''
  if (form.value.name.trim() === '') {
    formError.value = 'Name is required.'
    return
  }
  const payload = {
    name: form.value.name.trim(),
    role: form.value.role,
    phone: form.value.phone.trim() || null,
    email: form.value.email.trim() || null,
    subjects: form.value.subjects.trim() || null,
    branch: form.value.branch === '__none__' ? null : form.value.branch,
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
      description="Points of contact for the youth education trackers: zonal reps, branch youth leaders, tutors, mentors, coordinators and tech assistants."
    >
      <template #actions>
        <UButton icon="i-lucide-plus" label="Add POC" @click="openCreate" />
      </template>
    </PageHeader>
    <SectionHubTabs group="youth" active="/youth/trackers" />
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
      <div class="mb-3 grid gap-2 sm:grid-cols-4">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search name, phone, subject…"
          aria-label="Search POCs"
        />
        <USelect v-model="roleFilter" :items="roleOptions" aria-label="Filter by role" />
        <USelect
          v-model="branchFilter"
          :items="branchFilterOptions"
          aria-label="Filter by branch"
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

      <div v-if="pending" class="flex justify-center py-10">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <p v-else-if="filtered.length === 0" class="py-6 text-sm text-gray-500">
        No POCs recorded yet. Add the zonal reps, branch youth leaders, tutors and mentors
        here.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="isVisible('name')" class="px-3 py-2 font-medium">Name</th>
              <th v-if="isVisible('role')" class="px-3 py-2 font-medium">Role</th>
              <th v-if="isVisible('phone')" class="px-3 py-2 font-medium">Phone</th>
              <th v-if="isVisible('email')" class="px-3 py-2 font-medium">Email</th>
              <th v-if="isVisible('subjects')" class="px-3 py-2 font-medium">Subjects</th>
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
              <td v-if="isVisible('subjects')" class="px-3 py-2">
                {{ r.subjects ?? '—' }}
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
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Name">
            <UInput v-model="form.name" class="w-full" placeholder="Full name" />
          </UFormField>
          <UFormField label="Role">
            <USelect v-model="form.role" :items="pocRoleOptions" class="w-full" />
          </UFormField>
          <UFormField label="Phone">
            <UInput v-model="form.phone" class="w-full" placeholder="080…" />
          </UFormField>
          <UFormField label="Email">
            <UInput v-model="form.email" type="email" class="w-full" />
          </UFormField>
          <UFormField label="Subjects / focus">
            <UInput
              v-model="form.subjects"
              class="w-full"
              placeholder="e.g. Mathematics, Physics"
            />
          </UFormField>
          <UFormField label="Branch">
            <USelect v-model="form.branch" :items="branchOptions" class="w-full" />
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
            @click="savePoc"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
