<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import {
  YOUTH_CANDIDATE_STATUSES,
  YOUTH_CANDIDATE_STATUS_LABELS,
  YOUTH_SECONDARY_CLASSES,
  YOUTH_SECONDARY_CLASS_LABELS,
  YOUTH_SECONDARY_DEPARTMENTS,
  YOUTH_SECONDARY_DEPARTMENT_LABELS,
} from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface SecondaryRow {
  id: string
  person: string
  person_name: string | null
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  secondary_class: string | null
  secondary_department: string | null
  candidate_status: string | null
  education_level: string | null
  institution: string | null
  status: string
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-trackers-secondary',
  () => api.get<{ data: SecondaryRow[] }>('/api/youth/trackers/secondary'),
)
const rows = computed<SecondaryRow[]>(() => data.value?.data ?? [])

const search = ref('')
const classFilter = ref('all')
const deptFilter = ref('all')
const statusFilter = ref('all')
const branchFilter = ref('all')
const zoneFilter = ref('all')
const onlyAssigned = ref(false)

const editClassOptions = [
  { label: 'Not set', value: '__none__' },
  ...YOUTH_SECONDARY_CLASSES.map((value: string) => ({
    label: YOUTH_SECONDARY_CLASS_LABELS[value] ?? value,
    value,
  })),
]
const editDeptOptions = [
  { label: 'Not set', value: '__none__' },
  ...YOUTH_SECONDARY_DEPARTMENTS.map((value: string) => ({
    label: YOUTH_SECONDARY_DEPARTMENT_LABELS[value] ?? value,
    value,
  })),
]
const editStatusOptions = [
  { label: 'Not set', value: '__none__' },
  ...YOUTH_CANDIDATE_STATUSES.map((value: string) => ({
    label: YOUTH_CANDIDATE_STATUS_LABELS[value] ?? value,
    value,
  })),
]
const candidateStatusOptions = [
  { label: 'Any candidate status', value: 'all' },
  ...YOUTH_CANDIDATE_STATUSES.map((value) => ({
    label: YOUTH_CANDIDATE_STATUS_LABELS[value] ?? value,
    value,
  })),
]
const classOptions = [
  { label: 'Any class', value: 'all' },
  ...YOUTH_SECONDARY_CLASSES.map((value) => ({
    label: YOUTH_SECONDARY_CLASS_LABELS[value] ?? value,
    value,
  })),
]
const deptOptions = [
  { label: 'Any department', value: 'all' },
  ...YOUTH_SECONDARY_DEPARTMENTS.map((value) => ({
    label: YOUTH_SECONDARY_DEPARTMENT_LABELS[value] ?? value,
    value,
  })),
]
const branchOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const r of rows.value) {
    if (r.branch && r.branch_name) seen.set(r.branch, r.branch_name)
  }
  return [
    { label: 'All branches', value: 'all' },
    ...[...seen.entries()].map(([value, label]) => ({ label, value })),
  ]
})
const zoneOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const r of rows.value) {
    if (r.zone && r.zone_name) seen.set(r.zone, r.zone_name)
  }
  return [
    { label: 'All zones', value: 'all' },
    ...[...seen.entries()].map(([value, label]) => ({ label, value })),
  ]
})

const filtered = computed<SecondaryRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r: SecondaryRow) => {
    if (classFilter.value !== 'all' && r.secondary_class !== classFilter.value)
      return false
    if (deptFilter.value !== 'all' && r.secondary_department !== deptFilter.value)
      return false
    if (statusFilter.value !== 'all' && r.candidate_status !== statusFilter.value)
      return false
    if (branchFilter.value !== 'all' && r.branch !== branchFilter.value) return false
    if (zoneFilter.value !== 'all' && r.zone !== zoneFilter.value) return false
    if (onlyAssigned.value && !r.secondary_class && !r.secondary_department) return false
    if (q) {
      const hay =
        `${r.person_name ?? ''} ${r.institution ?? ''} ${r.branch_name ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

const columns: TableColumnDef<SecondaryRow>[] = [
  { key: 'person', label: 'Candidate', value: (r) => r.person_name ?? '' },
  {
    key: 'class',
    label: 'Class',
    value: (r) =>
      r.secondary_class
        ? (YOUTH_SECONDARY_CLASS_LABELS[r.secondary_class] ?? r.secondary_class)
        : '',
  },
  {
    key: 'department',
    label: 'Department',
    value: (r) =>
      r.secondary_department
        ? (YOUTH_SECONDARY_DEPARTMENT_LABELS[r.secondary_department] ??
          r.secondary_department)
        : '',
  },
  {
    key: 'candidate_status',
    label: 'Candidate status',
    value: (r) =>
      r.candidate_status
        ? (YOUTH_CANDIDATE_STATUS_LABELS[r.candidate_status] ?? r.candidate_status)
        : '',
  },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'zone', label: 'Zone', value: (r) => r.zone_name ?? '' },
  {
    key: 'education',
    label: 'Education level',
    defaultVisible: false,
    value: (r) => r.education_level ?? '',
  },
  {
    key: 'institution',
    label: 'School',
    defaultVisible: false,
    value: (r) => r.institution ?? '',
  },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-trackers-secondary',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<SecondaryRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-secondary-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    filtered.value.map((r: SecondaryRow) =>
      cols.map((c: TableColumnDef<SecondaryRow>) => c.value?.(r) ?? ''),
    ),
  )
}

const showEdit = ref(false)
const editing = ref<SecondaryRow | null>(null)
const editClass = ref('__none__')
const editDept = ref('__none__')
const editStatus = ref('__none__')
const saving = ref(false)
const formError = ref('')

function openEdit(row: SecondaryRow): void {
  editing.value = row
  editClass.value = row.secondary_class ?? '__none__'
  editDept.value = row.secondary_department ?? '__none__'
  editStatus.value = row.candidate_status ?? '__none__'
  formError.value = ''
  showEdit.value = true
}

async function saveEdit(): Promise<void> {
  if (!editing.value) return
  saving.value = true
  formError.value = ''
  try {
    await api.patch(`/api/youth/${editing.value.id}`, {
      secondary_class: editClass.value === '__none__' ? null : editClass.value,
      secondary_department: editDept.value === '__none__' ? null : editDept.value,
      candidate_status: editStatus.value === '__none__' ? null : editStatus.value,
    })
    showEdit.value = false
    await refresh()
  } catch (cause) {
    formError.value = cause instanceof Error ? cause.message : 'Could not save'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Secondary tracker"
      description="Candidates currently in JSS/SSS (current secondary class and department). Completed secondary, undergraduate and post-graduate profiles are excluded from this teenage tracker."
    />
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/secondary" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the secondary tracker"
      :description="error.message"
    />

    <UCard v-else>
      <div class="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-7">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search candidate, school…"
          aria-label="Search secondary candidates"
          class="lg:col-span-2"
        />
        <USelect
          v-model="classFilter"
          :items="classOptions"
          class="w-full"
          aria-label="Filter by class"
        />
        <USelect
          v-model="deptFilter"
          :items="deptOptions"
          class="w-full"
          aria-label="Filter by department"
        />
        <USelect
          v-model="statusFilter"
          :items="candidateStatusOptions"
          class="w-full"
          aria-label="Filter by candidate status"
        />
        <USelect
          v-model="branchFilter"
          :items="branchOptions"
          class="w-full"
          aria-label="Filter by branch"
        />
        <USelect
          v-model="zoneFilter"
          :items="zoneOptions"
          class="w-full"
          aria-label="Filter by zone"
        />
      </div>
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <label class="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
          <input
            v-model="onlyAssigned"
            type="checkbox"
            class="size-4 accent-primary-600"
          />
          Only candidates with class/department assigned
        </label>
        <div class="flex items-center gap-2">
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
        No current JSS/SSS candidates match these filters. Completed-secondary and
        undergraduate profiles are excluded.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="isVisible('person')" class="px-3 py-2 font-medium">Candidate</th>
              <th v-if="isVisible('class')" class="px-3 py-2 font-medium">Class</th>
              <th v-if="isVisible('department')" class="px-3 py-2 font-medium">
                Department
              </th>
              <th v-if="isVisible('candidate_status')" class="px-3 py-2 font-medium">
                Candidate status
              </th>
              <th v-if="isVisible('branch')" class="px-3 py-2 font-medium">Branch</th>
              <th v-if="isVisible('zone')" class="px-3 py-2 font-medium">Zone</th>
              <th v-if="isVisible('education')" class="px-3 py-2 font-medium">
                Education level
              </th>
              <th v-if="isVisible('institution')" class="px-3 py-2 font-medium">
                School
              </th>
              <th class="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, index) in filtered"
              :key="r.id"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td v-if="isVisible('person')" class="px-3 py-2 font-medium">
                {{ r.person_name ?? '—' }}
              </td>
              <td v-if="isVisible('class')" class="px-3 py-2">
                <UBadge v-if="r.secondary_class" color="neutral" variant="subtle">
                  {{
                    YOUTH_SECONDARY_CLASS_LABELS[r.secondary_class] ?? r.secondary_class
                  }}
                </UBadge>
                <span v-else class="text-gray-400">Not set</span>
              </td>
              <td v-if="isVisible('department')" class="px-3 py-2">
                <UBadge v-if="r.secondary_department" color="info" variant="subtle">
                  {{
                    YOUTH_SECONDARY_DEPARTMENT_LABELS[r.secondary_department] ??
                    r.secondary_department
                  }}
                </UBadge>
                <span v-else class="text-gray-400">Not set</span>
              </td>
              <td v-if="isVisible('candidate_status')" class="px-3 py-2">
                <UBadge v-if="r.candidate_status" color="primary" variant="subtle">
                  {{
                    YOUTH_CANDIDATE_STATUS_LABELS[r.candidate_status] ??
                    r.candidate_status
                  }}
                </UBadge>
                <span v-else class="text-gray-400">Not set</span>
              </td>
              <td v-if="isVisible('branch')" class="px-3 py-2">
                {{ r.branch_name ?? '—' }}
              </td>
              <td v-if="isVisible('zone')" class="px-3 py-2">{{ r.zone_name ?? '—' }}</td>
              <td v-if="isVisible('education')" class="px-3 py-2">
                {{ r.education_level ?? '—' }}
              </td>
              <td v-if="isVisible('institution')" class="px-3 py-2">
                {{ r.institution ?? '—' }}
              </td>
              <td class="px-3 py-2">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-pencil"
                  label="Update class"
                  @click="openEdit(r)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showEdit"
      title="Secondary class & department"
      :dismissible="false"
    >
      <template #body>
        <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
          <strong>{{ editing?.person_name ?? 'Candidate' }}</strong>
        </p>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Current class">
            <USelect v-model="editClass" :items="editClassOptions" class="w-full" />
          </UFormField>
          <UFormField label="Department">
            <USelect v-model="editDept" :items="editDeptOptions" class="w-full" />
          </UFormField>
          <UFormField label="Candidate status">
            <USelect v-model="editStatus" :items="editStatusOptions" class="w-full" />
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
            @click="showEdit = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save"
            :loading="saving"
            @click="saveEdit"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
