<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import {
  COLLECTIONS,
  YOUTH_OFFICER_ROLE_LABELS,
  YOUTH_OFFICER_ROLES,
  YOUTH_OFFICER_SCOPE_LABELS,
  YOUTH_OFFICER_SCOPE_ROLES,
  YOUTH_OFFICER_SCOPES,
} from '@afc/shared'
import type { BranchSummary, PersonDetail, ZoneSummary } from '~/types/portal'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

interface OfficerRow {
  id: string
  person: string
  person_name: string | null
  person_phone: string | null
  role: string
  scope_level: string
  area: string | null
  area_name: string | null
  zone: string | null
  zone_name: string | null
  branch: string | null
  branch_name: string | null
  is_zone_officer: boolean
  status: string
  notes: string | null
}

const { data, pending, error, refresh } = await useAsyncData('youth-officers', () =>
  api.get<{ data: OfficerRow[] }>('/api/youth/officers'),
)
const rows = computed<OfficerRow[]>(() => data.value?.data ?? [])

const branches = await useAsyncData('youth-officers-branches', async () => {
  try {
    return await api.get<BranchSummary[]>('/api/branches')
  } catch {
    return [] as BranchSummary[]
  }
})
const zones = await useAsyncData('youth-officers-zones', async () => {
  try {
    return await api.get<ZoneSummary[]>('/api/zones')
  } catch {
    return [] as ZoneSummary[]
  }
})
const areas = await useAsyncData('youth-officers-areas', async () => {
  try {
    return await api.get<Array<{ id: string; name: string; code?: string }>>('/api/areas')
  } catch {
    return [] as Array<{ id: string; name: string; code?: string }>
  }
})

const zoneNameById = computed(
  () => new Map((zones.data.value ?? []).map((row) => [row.id, row.name])),
)
const areaNameById = computed(
  () => new Map((areas.data.value ?? []).map((row) => [row.id, row.name])),
)
const branchOptions = computed(() =>
  (branches.data.value ?? []).map((row) => ({
    label: `${row.name}${row.zone ? ` · ${zoneNameById.value.get(row.zone) ?? 'Zone'}` : ''}`,
    value: row.id,
  })),
)
const zoneOptions = computed(() =>
  (zones.data.value ?? []).map((row) => ({
    label: `${row.name}${row.area ? ` · ${areaNameById.value.get(row.area) ?? 'Area'}` : ''}`,
    value: row.id,
  })),
)
const areaOptions = computed(() =>
  (areas.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
)

const search = ref('')
const scopeFilter = ref('all')
const roleFilter = ref('all')
const statusFilter = ref('all')
const zoneFilter = ref('all')
const branchFilter = ref('all')
const sortKey = ref<string | null>('scope_level')
const sortDir = ref<'asc' | 'desc'>('asc')

const scopeFilterOptions = [
  { label: 'Any level', value: 'all' },
  ...YOUTH_OFFICER_SCOPES.map((value: string) => ({
    label: YOUTH_OFFICER_SCOPE_LABELS[value] ?? value,
    value,
  })),
]
const roleFilterOptions = [
  { label: 'Any role', value: 'all' },
  ...YOUTH_OFFICER_ROLES.map((value: string) => ({
    label: YOUTH_OFFICER_ROLE_LABELS[value] ?? value,
    value,
  })),
]
const zoneFilterOptions = computed(() => [
  { label: 'All zones', value: 'all' },
  ...[
    ...new Map(
      rows.value
        .filter((r: OfficerRow) => r.zone)
        .map((r: OfficerRow) => [r.zone!, r.zone_name ?? r.zone!]),
    ).entries(),
  ].map(([value, label]) => ({ label, value })),
])
const branchFilterOptions = computed(() => [
  { label: 'All branches', value: 'all' },
  ...[
    ...new Map(
      rows.value
        .filter((r: OfficerRow) => r.branch)
        .map((r: OfficerRow) => [r.branch!, r.branch_name ?? r.branch!]),
    ).entries(),
  ].map(([value, label]) => ({ label, value })),
])

const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((row: OfficerRow) => {
    if (scopeFilter.value !== 'all' && row.scope_level !== scopeFilter.value) return false
    if (roleFilter.value !== 'all' && row.role !== roleFilter.value) return false
    if (statusFilter.value !== 'all' && row.status !== statusFilter.value) return false
    if (zoneFilter.value !== 'all' && row.zone !== zoneFilter.value) return false
    if (branchFilter.value !== 'all' && row.branch !== branchFilter.value) return false
    if (q) {
      const hay =
        `${row.person_name ?? ''} ${row.person_phone ?? ''} ${row.role} ${row.branch_name ?? ''} ${row.zone_name ?? ''} ${row.area_name ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

function sortValue(row: OfficerRow, key: string): string | number {
  switch (key) {
    case 'person':
      return row.person_name ?? ''
    case 'role':
      return YOUTH_OFFICER_ROLE_LABELS[row.role] ?? row.role
    case 'scope_level':
      return { area: 0, zone: 1, branch: 2 }[row.scope_level] ?? 9
    case 'branch':
      return row.branch_name ?? ''
    case 'zone':
      return row.zone_name ?? ''
    case 'area':
      return row.area_name ?? ''
    case 'parent_zone':
      return row.is_zone_officer ? 1 : 0
    case 'status':
      return row.status
    default:
      return ''
  }
}
const sortedRows = computed(() => {
  if (!sortKey.value) return filtered.value
  const key = sortKey.value
  const dir = sortDir.value === 'asc' ? 1 : -1
  return [...filtered.value].sort((a, b) => {
    const av = sortValue(a, key)
    const bv = sortValue(b, key)
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir
    return String(av).localeCompare(String(bv)) * dir
  })
})

function toggleSort(key: string): void {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortDir.value = 'asc'
  }
}

const columns: TableColumnDef<OfficerRow>[] = [
  { key: 'person', label: 'Officer', value: (r) => r.person_name ?? '' },
  {
    key: 'role',
    label: 'Role',
    value: (r) => YOUTH_OFFICER_ROLE_LABELS[r.role] ?? r.role,
  },
  {
    key: 'scope_level',
    label: 'Level',
    value: (r) => YOUTH_OFFICER_SCOPE_LABELS[r.scope_level] ?? r.scope_level,
  },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'zone', label: 'Zone', value: (r) => r.zone_name ?? '' },
  { key: 'area', label: 'Area', value: (r) => r.area_name ?? '' },
  {
    key: 'parent_zone',
    label: 'Parent zone officer',
    value: (r) => (r.is_zone_officer ? 'Yes' : 'No'),
  },
  { key: 'phone', label: 'Phone', value: (r) => r.person_phone ?? '' },
  { key: 'status', label: 'Status', value: (r) => r.status },
  { key: 'notes', label: 'Notes', defaultVisible: false, value: (r) => r.notes ?? '' },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-officers',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<OfficerRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-officers-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    sortedRows.value.map((r: OfficerRow) => cols.map((c) => c.value?.(r) ?? '')),
  )
}

const showForm = ref(false)
const editingId = ref<string | null>(null)
const saving = ref(false)
const formError = ref('')
const notice = ref('')
const form = ref({
  person: '',
  role: 'youth_leader',
  scope_level: 'branch',
  area: '',
  zone: '',
  branch: '',
  is_zone_officer: false,
  status: 'active',
  notes: '',
})
const personDetail = ref<PersonDetail | null>(null)
const personLoading = ref(false)
const personError = ref('')

const roleOptions = computed(() =>
  YOUTH_OFFICER_SCOPE_ROLES[
    form.value.scope_level as keyof typeof YOUTH_OFFICER_SCOPE_ROLES
  ].map((role) => ({ label: YOUTH_OFFICER_ROLE_LABELS[role] ?? role, value: role })),
)
const canBeZoneOfficer = computed(
  () =>
    form.value.scope_level === 'branch' &&
    ['youth_leader', 'secretary', 'care_empowerment'].includes(form.value.role),
)

function normalizeRole(): void {
  const allowed =
    YOUTH_OFFICER_SCOPE_ROLES[
      form.value.scope_level as keyof typeof YOUTH_OFFICER_SCOPE_ROLES
    ]
  if (!allowed.includes(form.value.role as never))
    form.value.role = allowed[0] ?? 'youth_leader'
  if (form.value.scope_level !== 'branch') form.value.is_zone_officer = false
}

watch(
  () => form.value.scope_level,
  () => {
    normalizeRole()
    if (form.value.scope_level === 'area') {
      form.value.zone = ''
      form.value.branch = ''
    } else if (form.value.scope_level === 'zone') {
      form.value.branch = ''
    }
  },
)

async function loadPerson(personId: string): Promise<void> {
  personDetail.value = null
  personError.value = ''
  if (!personId) return
  personLoading.value = true
  try {
    personDetail.value = await api.get<PersonDetail>(`/api/people/${personId}`)
    if (
      form.value.scope_level === 'branch' &&
      !form.value.branch &&
      personDetail.value.branch
    ) {
      form.value.branch = String(personDetail.value.branch)
    }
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
    if (personId !== previous) void loadPerson(personId)
  },
)

function openCreate(): void {
  editingId.value = null
  personDetail.value = null
  form.value = {
    person: '',
    role: 'youth_leader',
    scope_level: 'branch',
    area: '',
    zone: '',
    branch: '',
    is_zone_officer: false,
    status: 'active',
    notes: '',
  }
  formError.value = ''
  showForm.value = true
}

function openEdit(row: OfficerRow): void {
  editingId.value = row.id
  form.value = {
    person: row.person,
    role: row.role,
    scope_level: row.scope_level,
    area: row.area ?? '',
    zone: row.zone ?? '',
    branch: row.branch ?? '',
    is_zone_officer: row.is_zone_officer === true,
    status: row.status,
    notes: row.notes ?? '',
  }
  formError.value = ''
  showForm.value = true
  void loadPerson(row.person)
}

async function saveOfficer(): Promise<void> {
  formError.value = ''
  if (!form.value.person) {
    formError.value = 'Choose a person from the church database.'
    return
  }
  if (form.value.scope_level === 'branch' && !form.value.branch) {
    formError.value = 'Choose the branch.'
    return
  }
  if (form.value.scope_level === 'zone' && !form.value.zone) {
    formError.value = 'Choose the zone.'
    return
  }
  if (form.value.scope_level === 'area' && !form.value.area) {
    formError.value = 'Choose the area.'
    return
  }
  const payload = {
    person: form.value.person,
    role: form.value.role,
    scope_level: form.value.scope_level,
    area: form.value.scope_level === 'area' ? form.value.area : null,
    zone: form.value.scope_level === 'zone' ? form.value.zone : null,
    branch: form.value.scope_level === 'branch' ? form.value.branch : null,
    is_zone_officer: form.value.is_zone_officer,
    status: form.value.status,
    notes: form.value.notes.trim() || null,
  }
  saving.value = true
  try {
    if (editingId.value) {
      await api.patch(`/api/youth/officers/${editingId.value}`, payload)
      notice.value = 'Youth officer updated.'
    } else {
      await api.post('/api/youth/officers', payload)
      notice.value = 'Youth officer added.'
    }
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save the youth officer'
  } finally {
    saving.value = false
  }
}

async function removeOfficer(row: OfficerRow): Promise<void> {
  try {
    await api.remove(`/api/youth/officers/${row.id}`)
    notice.value = `Removed ${row.person_name ?? 'officer'}.`
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not remove the youth officer'
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Youth officers"
      description="Area, Zone and Branch youth officers. Branch and Zone have Youth Leader, Secretary and Care & Empowerment; Area adds Youth Head and Outreach. A branch officer can also be marked as the parent zone officer for the same role."
    >
      <template #actions>
        <PermissionGate :collection="COLLECTIONS.youthOfficers" action="create">
          <UButton icon="i-lucide-plus" label="Add youth officer" @click="openCreate" />
        </PermissionGate>
      </template>
    </PageHeader>
    <SectionHubTabs group="youth" active="/youth/trackers" />
    <YouthTrackerTabs active="/youth/trackers/officers" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load youth officers"
      :description="error.message"
    />
    <UAlert v-if="notice" class="mb-3" color="success" variant="subtle" :title="notice" />

    <UCard v-if="!error">
      <div class="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search officer, phone, role…"
          aria-label="Search youth officers"
          class="lg:col-span-2"
        />
        <USelect
          v-model="scopeFilter"
          :items="scopeFilterOptions"
          aria-label="Filter by level"
        />
        <USelect
          v-model="roleFilter"
          :items="roleFilterOptions"
          aria-label="Filter by role"
        />
        <USelect
          v-model="zoneFilter"
          :items="zoneFilterOptions"
          aria-label="Filter by zone"
        />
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
            class="w-32"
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
      <p v-else-if="sortedRows.length === 0" class="py-6 text-sm text-gray-500">
        No youth officers match these filters. Add the branch, zone or area officers from
        the church database.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <SortableTh
                v-if="isVisible('person')"
                label="Officer"
                column-key="person"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('role')"
                label="Role"
                column-key="role"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('scope_level')"
                label="Level"
                column-key="scope_level"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('branch')"
                label="Branch"
                column-key="branch"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('zone')"
                label="Zone"
                column-key="zone"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('area')"
                label="Area"
                column-key="area"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('parent_zone')"
                label="Parent zone officer"
                column-key="parent_zone"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('phone')"
                label="Phone"
                column-key="phone"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('status')"
                label="Status"
                column-key="status"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <th v-if="isVisible('notes')" class="px-3 py-2 font-medium">Notes</th>
              <th class="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, index) in sortedRows"
              :key="r.id"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td v-if="isVisible('person')" class="px-3 py-2 font-medium">
                <NuxtLink :to="`/people/${r.person}`" class="hover:text-primary-600">
                  {{ r.person_name ?? '—' }}
                </NuxtLink>
              </td>
              <td v-if="isVisible('role')" class="px-3 py-2">
                <UBadge color="neutral" variant="subtle">
                  {{ YOUTH_OFFICER_ROLE_LABELS[r.role] ?? r.role }}
                </UBadge>
              </td>
              <td v-if="isVisible('scope_level')" class="px-3 py-2">
                {{ YOUTH_OFFICER_SCOPE_LABELS[r.scope_level] ?? r.scope_level }}
              </td>
              <td v-if="isVisible('branch')" class="px-3 py-2">
                {{ r.branch_name ?? '—' }}
              </td>
              <td v-if="isVisible('zone')" class="px-3 py-2">{{ r.zone_name ?? '—' }}</td>
              <td v-if="isVisible('area')" class="px-3 py-2">{{ r.area_name ?? '—' }}</td>
              <td v-if="isVisible('parent_zone')" class="px-3 py-2">
                <UBadge v-if="r.is_zone_officer" color="info" variant="subtle"
                  >Yes</UBadge
                >
                <span v-else class="text-gray-400">—</span>
              </td>
              <td v-if="isVisible('phone')" class="px-3 py-2">
                <a
                  v-if="r.person_phone"
                  :href="`tel:${r.person_phone}`"
                  class="text-primary-600 hover:underline"
                >
                  {{ r.person_phone }}
                </a>
                <span v-else class="text-gray-400">—</span>
              </td>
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
                    aria-label="Remove officer"
                    @click="removeOfficer(r)"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showForm"
      :title="editingId ? 'Edit youth officer' : 'Add youth officer'"
      description="Select the person from the church database, choose the level and role, and place the officer. A branch officer can also be the parent zone officer for the same role."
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
            class="rounded-lg border border-gray-200 p-3 text-sm sm:col-span-2 dark:border-gray-800"
          >
            <div v-if="personLoading" class="flex items-center gap-2 text-gray-500">
              <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
              Loading person…
            </div>
            <UAlert
              v-else-if="personError"
              color="error"
              variant="subtle"
              title="Could not load person"
              :description="personError"
            />
            <dl v-else-if="form.person" class="grid gap-2 sm:grid-cols-2">
              <div>
                <dt class="text-xs text-gray-500">Name</dt>
                <dd class="font-medium">
                  {{
                    personDetail
                      ? personDetail.preferred_name ||
                        [personDetail.first_name, personDetail.last_name]
                          .filter(Boolean)
                          .join(' ')
                      : '—'
                  }}
                </dd>
              </div>
              <div>
                <dt class="text-xs text-gray-500">Phone</dt>
                <dd>{{ personDetail?.phone ?? 'Not on record' }}</dd>
              </div>
            </dl>
            <p v-else class="text-gray-500">Choose a person from the church database.</p>
          </div>
          <UFormField label="Level / scope">
            <USelect
              v-model="form.scope_level"
              :items="
                YOUTH_OFFICER_SCOPES.map((value: string) => ({
                  label: YOUTH_OFFICER_SCOPE_LABELS[value] ?? value,
                  value,
                }))
              "
              class="w-full"
            />
          </UFormField>
          <UFormField label="Role">
            <USelect v-model="form.role" :items="roleOptions" class="w-full" />
          </UFormField>
          <UFormField
            v-if="form.scope_level === 'area'"
            label="Area"
            class="sm:col-span-2"
            required
          >
            <EntitySelect
              v-model="form.area"
              :items="areaOptions"
              placeholder="Select area…"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="form.scope_level === 'zone'"
            label="Zone"
            class="sm:col-span-2"
            required
          >
            <EntitySelect
              v-model="form.zone"
              :items="zoneOptions"
              placeholder="Select zone…"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="form.scope_level === 'branch'"
            label="Branch"
            class="sm:col-span-2"
            required
          >
            <EntitySelect
              v-model="form.branch"
              :items="branchOptions"
              placeholder="Select branch…"
              class="w-full"
            />
          </UFormField>
          <UFormField v-if="canBeZoneOfficer" class="sm:col-span-2">
            <label
              class="flex items-start gap-2 rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <input
                v-model="form.is_zone_officer"
                type="checkbox"
                class="mt-0.5 size-4 accent-primary-600"
              />
              <span>
                <span class="block font-medium"
                  >Also parent zone officer for this same role</span
                >
                <span class="text-xs text-gray-500">
                  Marks this branch officer as the zone-level officer for the same role in
                  their zone.
                </span>
              </span>
            </label>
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
            label="Save officer"
            :loading="saving"
            :disabled="!form.person"
            @click="saveOfficer"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
