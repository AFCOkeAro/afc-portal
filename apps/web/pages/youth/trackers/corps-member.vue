<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface CorpsRow {
  id: string
  source?: 'campus' | 'people' | null
  campus_student_id?: string | null
  person: string
  person_name: string | null
  institution_name: string | null
  course: string | null
  level: string | null
  graduation_year: number | null
  nysc_status: string | null
  nysc_deployment: string | null
  checkin_date: string | null
  branch_name: string | null
  notes: string | null
  status: string
  branch?: string | null
  zone?: string | null
  zone_name?: string | null
  post_tertiary_status?: string | null
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-trackers-corps-member',
  () => api.get<{ data: CorpsRow[] }>('/api/youth/trackers/corps-member'),
)
const rows = computed<CorpsRow[]>(() => data.value?.data ?? [])

const NYSC_LABELS: Record<string, string> = {
  not_deployed: 'Not deployed',
  waiting_callup: 'Awaiting NYSC call-up',
  deployed: 'Deployed',
  serving: 'Currently serving',
  completed: 'Completed one-year service',
  exempt: 'Serving the nation — exempt',
  postgraduate: 'Post-graduate study',
}
const NYSC_OPTIONS = [
  { label: 'Not deployed', value: 'not_deployed' },
  { label: 'Awaiting NYSC call-up', value: 'waiting_callup' },
  { label: 'Deployed', value: 'deployed' },
  { label: 'Currently serving', value: 'serving' },
  { label: 'Serving the nation — exempt', value: 'exempt' },
  { label: 'Completed one-year service (moves to Graduate)', value: 'completed' },
]
const FILTER_OPTIONS = [
  { label: 'Any NYSC stage', value: 'all' },
  { label: 'Not deployed', value: 'not_deployed' },
  { label: 'Awaiting NYSC call-up', value: 'waiting_callup' },
  { label: 'Deployed', value: 'deployed' },
  { label: 'Currently serving', value: 'serving' },
  { label: 'Serving the nation — exempt', value: 'exempt' },
]

function stageLabel(row: CorpsRow): string {
  return NYSC_LABELS[row.nysc_status ?? ''] ?? row.nysc_status ?? '—'
}

const search = ref('')
const nyscFilter = ref('all')
const zoneFilter = ref('all')
const zoneOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const r of rows.value) if (r.zone) seen.set(r.zone, r.zone_name ?? r.zone)
  return [
    { label: 'All zones', value: 'all' },
    ...[...seen.entries()].map(([value, label]) => ({ label, value })),
  ]
})
const filtered = computed<CorpsRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r: CorpsRow) => {
    if (nyscFilter.value !== 'all' && r.nysc_status !== nyscFilter.value) return false
    if (zoneFilter.value !== 'all' && r.zone !== zoneFilter.value) return false
    if (q) {
      const hay =
        `${r.person_name ?? ''} ${r.institution_name ?? ''} ${r.course ?? ''} ${r.nysc_deployment ?? ''} ${r.branch_name ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

const columns: TableColumnDef<CorpsRow>[] = [
  { key: 'person', label: 'Corps member', value: (r) => r.person_name ?? '' },
  { key: 'institution', label: 'Institution', value: (r) => r.institution_name ?? '' },
  { key: 'course', label: 'Course', value: (r) => r.course ?? '' },
  {
    key: 'graduation_year',
    label: 'Graduation year',
    value: (r) => r.graduation_year ?? '',
  },
  { key: 'nysc', label: 'NYSC stage', value: (r) => stageLabel(r) },
  {
    key: 'deployment',
    label: 'Deployment / station',
    value: (r) => r.nysc_deployment ?? '',
  },
  { key: 'checkin', label: 'YDD check-in', value: (r) => r.checkin_date ?? '' },
  { key: 'zone', label: 'Zone', value: (r) => r.zone_name ?? '' },
  { key: 'branch', label: 'Home branch', value: (r) => r.branch_name ?? '' },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-trackers-corps-member',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<CorpsRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-corps-members-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    filtered.value.map((r: CorpsRow) =>
      cols.map((c: TableColumnDef<CorpsRow>) => c.value?.(r) ?? ''),
    ),
  )
}

const notice = ref('')
const actionError = ref('')
const showEdit = ref(false)
const editing = ref<CorpsRow | null>(null)
const editForm = ref({
  nysc_status: 'not_deployed',
  nysc_deployment: '',
  checkin_date: '',
  graduation_year: '',
  course: '',
  notes: '',
})
const saving = ref(false)
const formError = ref('')

function openEdit(row: CorpsRow): void {
  editing.value = row
  editForm.value = {
    nysc_status: row.nysc_status ?? 'not_deployed',
    nysc_deployment: row.nysc_deployment ?? '',
    checkin_date: row.checkin_date ?? '',
    graduation_year: row.graduation_year != null ? String(row.graduation_year) : '',
    course: row.course ?? '',
    notes: row.notes ?? '',
  }
  formError.value = ''
  showEdit.value = true
}

async function saveEdit(): Promise<void> {
  if (!editing.value) return
  saving.value = true
  formError.value = ''
  actionError.value = ''
  notice.value = ''
  try {
    await api.patch(`/api/campus/students/${editing.value.id}`, {
      nysc_status: editForm.value.nysc_status,
      nysc_deployment: editForm.value.nysc_deployment.trim() || null,
      checkin_date: editForm.value.checkin_date || null,
      graduation_year: editForm.value.graduation_year
        ? Number(editForm.value.graduation_year)
        : null,
      course: editForm.value.course.trim() || null,
      notes: editForm.value.notes.trim() || null,
    })
    showEdit.value = false
    notice.value =
      editForm.value.nysc_status === 'completed'
        ? 'One-year service completed — moved to the Graduate tracker.'
        : 'Corps member progress updated.'
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save this corps member'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Corps Member tracker"
      description="NYSC awaiting call-up, not deployed, deployed, currently serving and serving the nation while exempt. Completing one-year service moves the person to the Graduate tracker."
    />
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/corps-member" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the Corps Member tracker"
      :description="error.message"
    />
    <UAlert
      v-if="actionError"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Action failed"
      :description="actionError"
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
      <div class="mb-3 grid gap-2 sm:grid-cols-5">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search corps member, institution…"
          aria-label="Search corps members"
        />
        <USelect
          v-model="nyscFilter"
          :items="FILTER_OPTIONS"
          aria-label="Filter by NYSC stage"
        />
        <USelect v-model="zoneFilter" :items="zoneOptions" aria-label="Filter by zone" />
        <div class="flex items-center justify-end gap-2 sm:col-span-2">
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
        No Corps members match these filters. Graduates who complete their one-year NYSC
        service move automatically to the Graduate tracker.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="isVisible('person')" class="px-3 py-2 font-medium">
                Corps member
              </th>
              <th v-if="isVisible('institution')" class="px-3 py-2 font-medium">
                Institution
              </th>
              <th v-if="isVisible('course')" class="px-3 py-2 font-medium">Course</th>
              <th v-if="isVisible('graduation_year')" class="px-3 py-2 font-medium">
                Graduation year
              </th>
              <th v-if="isVisible('nysc')" class="px-3 py-2 font-medium">NYSC stage</th>
              <th v-if="isVisible('deployment')" class="px-3 py-2 font-medium">
                Deployment / station
              </th>
              <th v-if="isVisible('checkin')" class="px-3 py-2 font-medium">
                YDD check-in
              </th>
              <th v-if="isVisible('zone')" class="px-3 py-2 font-medium">Zone</th>
              <th v-if="isVisible('branch')" class="px-3 py-2 font-medium">
                Home branch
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
                <span>{{ r.person_name ?? '—' }}</span>
                <UBadge
                  v-if="r.source === 'people'"
                  color="info"
                  variant="subtle"
                  class="ml-1"
                  >People profile</UBadge
                >
              </td>
              <td v-if="isVisible('institution')" class="px-3 py-2">
                {{ r.institution_name ?? '—' }}
              </td>
              <td v-if="isVisible('course')" class="px-3 py-2">{{ r.course ?? '—' }}</td>
              <td v-if="isVisible('graduation_year')" class="px-3 py-2">
                {{ r.graduation_year ?? '—' }}
              </td>
              <td v-if="isVisible('nysc')" class="px-3 py-2">
                <UBadge
                  :color="
                    r.nysc_status === 'serving' || r.nysc_status === 'deployed'
                      ? 'info'
                      : r.nysc_status === 'exempt'
                        ? 'success'
                        : 'neutral'
                  "
                  variant="subtle"
                  >{{ stageLabel(r) }}</UBadge
                >
              </td>
              <td v-if="isVisible('deployment')" class="px-3 py-2">
                {{ r.nysc_deployment ?? '—' }}
              </td>
              <td v-if="isVisible('checkin')" class="px-3 py-2">
                {{ r.checkin_date ?? '—' }}
              </td>
              <td v-if="isVisible('zone')" class="px-3 py-2">{{ r.zone_name ?? '—' }}</td>
              <td v-if="isVisible('branch')" class="px-3 py-2">
                {{ r.branch_name ?? '—' }}
              </td>
              <td class="px-3 py-2">
                <UButton
                  v-if="r.campus_student_id"
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-pencil"
                  label="Update progress"
                  @click="openEdit(r)"
                />
                <UButton
                  v-else
                  :to="`/people/${r.person}`"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-external-link"
                  label="Open person"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showEdit"
      title="Corps member NYSC progress"
      :dismissible="false"
    >
      <template #body>
        <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
          <strong>{{ editing?.person_name ?? 'Corps member' }}</strong>
        </p>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="NYSC stage"
            ><USelect v-model="editForm.nysc_status" :items="NYSC_OPTIONS" class="w-full"
          /></UFormField>
          <UFormField label="Deployment / station"
            ><UInput
              v-model="editForm.nysc_deployment"
              placeholder="State / LGA / Place of primary assignment"
              class="w-full"
          /></UFormField>
          <UFormField label="Graduation year"
            ><UInput v-model="editForm.graduation_year" type="number" class="w-full"
          /></UFormField>
          <UFormField label="YDD check-in"
            ><UInput v-model="editForm.checkin_date" type="date" class="w-full"
          /></UFormField>
          <UFormField label="Course"
            ><UInput v-model="editForm.course" class="w-full"
          /></UFormField>
          <UFormField label="Notes" class="sm:col-span-2"
            ><UInput v-model="editForm.notes" class="w-full"
          /></UFormField>
        </div>
        <p class="mt-2 text-xs text-gray-500">
          NYSC stages follow the transition graph: awaiting call-up → deployed → serving →
          completed one-year service. Setting Completed moves the person to the Graduate
          tracker.
        </p>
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
