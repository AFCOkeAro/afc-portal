<script setup lang="ts">
import { COLLECTIONS, POST_TERTIARY_STATUS_LABELS } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface GradRow {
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
  afcmf_linked: boolean | null
  afcf_handshake_status: string | null
  checkin_date: string | null
  branch_name: string | null
  notes: string | null
  status: string
  branch?: string | null
  post_tertiary_status?: string | null
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-trackers-graduates',
  () => api.get<{ data: GradRow[] }>('/api/youth/trackers/graduates'),
)
const rows = computed<GradRow[]>(() => data.value?.data ?? [])

const NYSC_LABELS: Record<string, string> = {
  not_deployed: 'Not deployed',
  waiting_callup: 'Awaiting NYSC call-up',
  deployed: 'Deployed',
  serving: 'Serving the nation',
  completed: 'Completed one-year service',
  exempt: 'Exempt',
  postgraduate: 'Post-graduate study',
}
const NYSC_OPTIONS = [
  { label: 'Not deployed', value: 'not_deployed' },
  { label: 'Awaiting NYSC call-up', value: 'waiting_callup' },
  { label: 'Deployed', value: 'deployed' },
  { label: 'Serving the nation', value: 'serving' },
  { label: 'Completed one-year service', value: 'completed' },
  { label: 'Exempt', value: 'exempt' },
]

function stageLabel(row: GradRow): string {
  if (row.source === 'people' && row.post_tertiary_status) {
    return (
      (POST_TERTIARY_STATUS_LABELS as Record<string, string>)[row.post_tertiary_status] ??
      row.post_tertiary_status.replace(/_/g, ' ')
    )
  }
  return NYSC_LABELS[row.nysc_status ?? ''] ?? row.nysc_status ?? '—'
}

const search = ref('')
const nyscFilter = ref('all')
const afcmfFilter = ref('all')

const filtered = computed<GradRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r: GradRow) => {
    if (nyscFilter.value !== 'all' && r.nysc_status !== nyscFilter.value) return false
    if (afcmfFilter.value === 'yes' && r.afcmf_linked !== true) return false
    if (afcmfFilter.value === 'no' && r.afcmf_linked === true) return false
    if (q) {
      const hay =
        `${r.person_name ?? ''} ${r.institution_name ?? ''} ${r.course ?? ''} ${r.nysc_deployment ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

const columns: TableColumnDef<GradRow>[] = [
  { key: 'person', label: 'Graduate', value: (r) => r.person_name ?? '' },
  { key: 'institution', label: 'Institution', value: (r) => r.institution_name ?? '' },
  { key: 'course', label: 'Course', value: (r) => r.course ?? '' },
  {
    key: 'graduation_year',
    label: 'Graduation year',
    value: (r) => r.graduation_year ?? '',
  },
  {
    key: 'nysc',
    label: 'NYSC / graduate stage',
    value: (r) => stageLabel(r),
  },
  {
    key: 'deployment',
    label: 'Deployment / station',
    value: (r) => r.nysc_deployment ?? '',
  },
  {
    key: 'afcmf',
    label: 'AFCMF handshake',
    value: (r) => (r.afcmf_linked ? 'Yes' : 'No'),
  },
  { key: 'checkin', label: 'YDD check-in', value: (r) => r.checkin_date ?? '' },
  { key: 'branch', label: 'Home branch', value: (r) => r.branch_name ?? '' },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-trackers-graduates',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<GradRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-graduates-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    filtered.value.map((r: GradRow) =>
      cols.map((c: TableColumnDef<GradRow>) => c.value?.(r) ?? ''),
    ),
  )
}

const notice = ref('')
const actionError = ref('')
const busyId = ref<string | null>(null)

const showCreate = ref(false)
const createInitial = ref<{
  person?: string | null
  person_name?: string | null
  branch?: string | null
  course?: string | null
  level?: string | null
  graduation_year?: number | null
  status?: string | null
  nysc_status?: string | null
} | null>(null)

function openCreate(): void {
  createInitial.value = {
    level: 'graduated',
    status: 'graduated',
    nysc_status: 'not_deployed',
  }
  showCreate.value = true
}

function openCreateFor(row: GradRow): void {
  createInitial.value = {
    person: row.person,
    person_name: row.person_name,
    branch: row.branch ?? null,
    course: row.course ?? null,
    level: 'graduated',
    graduation_year: row.graduation_year,
    status: 'graduated',
    nysc_status: row.nysc_status ?? 'not_deployed',
  }
  showCreate.value = true
}

async function toggleAfcmf(row: GradRow): Promise<void> {
  if (!row.campus_student_id) return
  busyId.value = row.id
  actionError.value = ''
  notice.value = ''
  try {
    await api.patch(`/api/campus/students/${row.campus_student_id}`, {
      afcmf_linked: row.afcmf_linked !== true,
    })
    notice.value = `AFCMF handshake updated for ${row.person_name ?? 'graduate'}.`
    await refresh()
  } catch (cause) {
    actionError.value =
      cause instanceof Error ? cause.message : 'Could not update AFCMF handshake'
  } finally {
    busyId.value = null
  }
}

const showEdit = ref(false)
const editing = ref<GradRow | null>(null)
const editForm = ref({
  nysc_status: 'waiting_callup',
  nysc_deployment: '',
  afcmf_linked: false,
  checkin_date: '',
  graduation_year: '',
  course: '',
  notes: '',
})
const saving = ref(false)
const formError = ref('')

function openEdit(row: GradRow): void {
  editing.value = row
  editForm.value = {
    nysc_status: row.nysc_status ?? 'waiting_callup',
    nysc_deployment: row.nysc_deployment ?? '',
    afcmf_linked: row.afcmf_linked === true,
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
  try {
    await api.patch(`/api/campus/students/${editing.value.id}`, {
      nysc_status: editForm.value.nysc_status,
      nysc_deployment: editForm.value.nysc_deployment.trim() || null,
      afcmf_linked: editForm.value.afcmf_linked,
      checkin_date: editForm.value.checkin_date || null,
      graduation_year: editForm.value.graduation_year
        ? Number(editForm.value.graduation_year)
        : null,
      course: editForm.value.course.trim() || null,
      notes: editForm.value.notes.trim() || null,
    })
    showEdit.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save this graduate'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Graduate tracker"
      description="Awaiting NYSC call-up, serving the nation, AFCMF handshake and completed one-year service. Includes people marked Post Tertiary on their church profile."
    >
      <template #actions>
        <PermissionGate :collection="COLLECTIONS.campusStudents" action="create">
          <UButton
            icon="i-lucide-user-plus"
            label="New graduate record"
            @click="openCreate"
          />
        </PermissionGate>
      </template>
    </PageHeader>
    <SectionHubTabs group="youth" active="/youth/trackers" />
    <YouthTrackerTabs active="/youth/trackers/graduates" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the graduate tracker"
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
      <div class="mb-3 grid gap-2 sm:grid-cols-4">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search graduate, institution…"
          aria-label="Search graduates"
        />
        <USelect
          v-model="nyscFilter"
          :items="[
            { label: 'Any NYSC stage', value: 'all' },
            ...NYSC_OPTIONS,
            { label: 'Post-graduate study', value: 'postgraduate' },
          ]"
          aria-label="Filter by NYSC stage"
        />
        <USelect
          v-model="afcmfFilter"
          :items="[
            { label: 'Any AFCMF handshake', value: 'all' },
            { label: 'Handshake done', value: 'yes' },
            { label: 'Not done', value: 'no' },
          ]"
          aria-label="Filter by AFCMF handshake"
        />
        <div class="flex items-center justify-end gap-2">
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
      <div v-else-if="filtered.length === 0" class="py-6 text-sm text-gray-500">
        <p>
          No graduates yet. People with Education level = Post Tertiary in the church
          database appear here automatically; you can also create a campus-care record and
          mark the student Graduated or set their NYSC stage.
        </p>
      </div>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="isVisible('person')" class="px-3 py-2 font-medium">Graduate</th>
              <th v-if="isVisible('institution')" class="px-3 py-2 font-medium">
                Institution
              </th>
              <th v-if="isVisible('course')" class="px-3 py-2 font-medium">Course</th>
              <th v-if="isVisible('graduation_year')" class="px-3 py-2 font-medium">
                Graduation year
              </th>
              <th v-if="isVisible('nysc')" class="px-3 py-2 font-medium">NYSC stage</th>
              <th v-if="isVisible('deployment')" class="px-3 py-2 font-medium">
                Deployment
              </th>
              <th v-if="isVisible('afcmf')" class="px-3 py-2 font-medium">
                AFCMF handshake
              </th>
              <th v-if="isVisible('checkin')" class="px-3 py-2 font-medium">
                YDD check-in
              </th>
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
                >
                  People profile
                </UBadge>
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
                    r.nysc_status === 'completed'
                      ? 'success'
                      : r.nysc_status === 'serving' || r.nysc_status === 'deployed'
                        ? 'info'
                        : 'neutral'
                  "
                  variant="subtle"
                >
                  {{ stageLabel(r) }}
                </UBadge>
              </td>
              <td v-if="isVisible('deployment')" class="px-3 py-2">
                {{ r.nysc_deployment ?? '—' }}
              </td>
              <td v-if="isVisible('afcmf')" class="px-3 py-2">
                <UButton
                  v-if="r.campus_student_id"
                  size="xs"
                  :color="r.afcmf_linked ? 'success' : 'neutral'"
                  variant="subtle"
                  :icon="r.afcmf_linked ? 'i-lucide-check' : 'i-lucide-circle'"
                  :label="r.afcmf_linked ? 'Done' : 'Mark done'"
                  :loading="busyId === r.id"
                  @click="toggleAfcmf(r)"
                />
                <span v-else class="text-xs text-gray-400">Create record</span>
              </td>
              <td v-if="isVisible('checkin')" class="px-3 py-2">
                {{ r.checkin_date ?? '—' }}
              </td>
              <td v-if="isVisible('branch')" class="px-3 py-2">
                {{ r.branch_name ?? '—' }}
              </td>
              <td class="px-3 py-2">
                <div class="flex flex-wrap gap-1">
                  <UButton
                    v-if="r.campus_student_id"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-pencil"
                    label="Update progress"
                    @click="openEdit(r)"
                  />
                  <template v-else>
                    <PermissionGate
                      :collection="COLLECTIONS.campusStudents"
                      action="create"
                    >
                      <UButton
                        size="xs"
                        color="primary"
                        variant="soft"
                        icon="i-lucide-user-plus"
                        label="Create campus record"
                        @click="openCreateFor(r)"
                      />
                    </PermissionGate>
                    <UButton
                      :to="`/people/${r.person}`"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-external-link"
                      label="Open person"
                    />
                  </template>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal v-model:open="showEdit" title="Graduate & NYSC progress" :dismissible="false">
      <template #body>
        <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
          <strong>{{ editing?.person_name ?? 'Graduate' }}</strong>
        </p>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="NYSC stage">
            <USelect
              v-model="editForm.nysc_status"
              :items="NYSC_OPTIONS"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Deployment / station">
            <UInput
              v-model="editForm.nysc_deployment"
              placeholder="State / LGA / Place of primary assignment"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Graduation year">
            <UInput v-model="editForm.graduation_year" type="number" class="w-full" />
          </UFormField>
          <UFormField label="YDD check-in">
            <UInput v-model="editForm.checkin_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Course">
            <UInput v-model="editForm.course" class="w-full" />
          </UFormField>
          <UFormField label="AFCMF handshake">
            <label class="flex h-10 items-center gap-2 text-sm">
              <input
                v-model="editForm.afcmf_linked"
                type="checkbox"
                class="size-4 accent-primary-600"
              />
              AFCMF handshake completed
            </label>
          </UFormField>
          <UFormField label="Notes" class="sm:col-span-2">
            <UInput v-model="editForm.notes" class="w-full" />
          </UFormField>
        </div>
        <p class="mt-2 text-xs text-gray-500">
          NYSC stages follow the transition graph: awaiting call-up → deployed → serving →
          completed service.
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

    <CampusStudentCreateModal
      v-model:open="showCreate"
      :initial="createInitial"
      @saved="refresh()"
    />
  </div>
</template>
