<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface UnderRow {
  id: string
  person: string
  person_name: string | null
  institution: string | null
  institution_name: string | null
  institution_town: string | null
  course: string | null
  level: string | null
  admission_year: number | null
  graduation_year: number | null
  afcf_handshake_status: string | null
  afcf_handshake_date: string | null
  school_branch: string | null
  checkin_date: string | null
  next_checkup_date: string | null
  branch_name: string | null
  coordinator_name: string | null
  coordinator_phone: string | null
  afcf_portal_url: string
  status: string
  notes: string | null
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-trackers-undergraduate',
  () => api.get<{ data: UnderRow[] }>('/api/youth/trackers/undergraduate'),
)
const rows = computed<UnderRow[]>(() => data.value?.data ?? [])

const search = ref('')
const levelFilter = ref('all')
const afcfFilter = ref('all')

const LEVEL_LABELS: Record<string, string> = {
  freshman: 'Freshman (100L)',
  sophomore: 'Sophomore (200L)',
  junior: 'Junior (300L)',
  senior: 'Senior (400L)',
  final_year: 'Final year',
  other: 'Other',
}
const AFCF_LABELS: Record<string, string> = {
  not_contacted: 'Not contacted',
  contacted: 'Contacted',
  connected: 'Connected',
  active: 'Active',
  declined: 'Declined',
}

const levelOptions = computed(() => {
  const set = new Set<string>()
  for (const r of rows.value) if (r.level) set.add(r.level)
  return [
    { label: 'Any level', value: 'all' },
    ...[...set].map((value) => ({ label: LEVEL_LABELS[value] ?? value, value })),
  ]
})
const afcfOptions = computed(() => {
  const set = new Set<string>()
  for (const r of rows.value)
    if (r.afcf_handshake_status) set.add(r.afcf_handshake_status)
  return [
    { label: 'Any AFCF handshake', value: 'all' },
    ...[...set].map((value) => ({ label: AFCF_LABELS[value] ?? value, value })),
  ]
})

const filtered = computed<UnderRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r: UnderRow) => {
    if (levelFilter.value !== 'all' && r.level !== levelFilter.value) return false
    if (afcfFilter.value !== 'all' && r.afcf_handshake_status !== afcfFilter.value)
      return false
    if (q) {
      const hay =
        `${r.person_name ?? ''} ${r.institution_name ?? ''} ${r.course ?? ''} ${r.school_branch ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const columns: TableColumnDef<UnderRow>[] = [
  { key: 'person', label: 'Student', value: (r) => r.person_name ?? '' },
  { key: 'institution', label: 'Institution', value: (r) => r.institution_name ?? '' },
  { key: 'course', label: 'Course', value: (r) => r.course ?? '' },
  {
    key: 'level',
    label: 'Level',
    value: (r) => LEVEL_LABELS[r.level ?? ''] ?? r.level ?? '',
  },
  {
    key: 'admission_year',
    label: 'Admission year',
    value: (r) => r.admission_year ?? '',
  },
  {
    key: 'graduation_year',
    label: 'Expected graduation',
    value: (r) => r.graduation_year ?? '',
  },
  {
    key: 'afcf',
    label: 'AFCF handshake',
    value: (r) =>
      AFCF_LABELS[r.afcf_handshake_status ?? ''] ?? r.afcf_handshake_status ?? '',
  },
  { key: 'checkin', label: 'YDD check-in', value: (r) => r.checkin_date ?? '' },
  { key: 'home_branch', label: 'Home branch church', value: (r) => r.branch_name ?? '' },
  {
    key: 'school_branch',
    label: 'School branch church',
    value: (r) => r.school_branch ?? '',
  },
  {
    key: 'coordinator',
    label: 'Campus coordinator',
    value: (r) => [r.coordinator_name, r.coordinator_phone].filter(Boolean).join(' · '),
  },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-trackers-undergraduate',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<UnderRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-undergraduates-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    filtered.value.map((r: UnderRow) =>
      cols.map((c: TableColumnDef<UnderRow>) => c.value?.(r) ?? ''),
    ),
  )
}

const notice = ref('')
const actionError = ref('')
const busyId = ref<string | null>(null)

async function checkInToday(row: UnderRow): Promise<void> {
  busyId.value = row.id
  actionError.value = ''
  notice.value = ''
  try {
    await api.patch(`/api/campus/students/${row.id}`, { checkin_date: todayIso() })
    notice.value = `YDD check-in recorded for ${row.person_name ?? 'student'}.`
    await refresh()
  } catch (cause) {
    actionError.value =
      cause instanceof Error ? cause.message : 'Could not record check-in'
  } finally {
    busyId.value = null
  }
}

const showEdit = ref(false)
const editing = ref<UnderRow | null>(null)
const editForm = ref({
  course: '',
  level: 'freshman',
  admission_year: '',
  graduation_year: '',
  afcf_handshake_status: 'not_contacted',
  afcf_handshake_date: '',
  school_branch: '',
  checkin_date: '',
  next_checkup_date: '',
  notes: '',
})
const saving = ref(false)
const formError = ref('')

function openEdit(row: UnderRow): void {
  editing.value = row
  editForm.value = {
    course: row.course ?? '',
    level: row.level ?? 'freshman',
    admission_year: row.admission_year != null ? String(row.admission_year) : '',
    graduation_year: row.graduation_year != null ? String(row.graduation_year) : '',
    afcf_handshake_status: row.afcf_handshake_status ?? 'not_contacted',
    afcf_handshake_date: row.afcf_handshake_date ?? '',
    school_branch: row.school_branch ?? '',
    checkin_date: row.checkin_date ?? '',
    next_checkup_date: row.next_checkup_date ?? '',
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
      course: editForm.value.course.trim() || null,
      level: editForm.value.level,
      admission_year: editForm.value.admission_year
        ? Number(editForm.value.admission_year)
        : null,
      graduation_year: editForm.value.graduation_year
        ? Number(editForm.value.graduation_year)
        : null,
      afcf_handshake_status: editForm.value.afcf_handshake_status,
      afcf_handshake_date: editForm.value.afcf_handshake_date || null,
      school_branch: editForm.value.school_branch.trim() || null,
      checkin_date: editForm.value.checkin_date || null,
      next_checkup_date: editForm.value.next_checkup_date || null,
      notes: editForm.value.notes.trim() || null,
    })
    showEdit.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save this student'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Undergraduate tracker"
      description="Institution, course, level, admission year, expected graduation, AFCF handshake, YDD check-in, home & school branch churches and campus coordinator."
    />
    <SectionHubTabs group="youth" active="/youth/trackers" />
    <YouthTrackerTabs active="/youth/trackers/undergraduate" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the undergraduate tracker"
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
          placeholder="Search student, institution, course…"
          aria-label="Search undergraduates"
        />
        <USelect
          v-model="levelFilter"
          :items="levelOptions"
          aria-label="Filter by level"
        />
        <USelect
          v-model="afcfFilter"
          :items="afcfOptions"
          aria-label="Filter by AFCF handshake"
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
      <p v-else-if="filtered.length === 0" class="py-6 text-sm text-gray-500">
        No undergraduate campus-care records yet. Enrol students on the Campus students
        page first.
      </p>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th v-if="isVisible('person')" class="px-3 py-2 font-medium">Student</th>
              <th v-if="isVisible('institution')" class="px-3 py-2 font-medium">
                Institution
              </th>
              <th v-if="isVisible('course')" class="px-3 py-2 font-medium">Course</th>
              <th v-if="isVisible('level')" class="px-3 py-2 font-medium">Level</th>
              <th v-if="isVisible('admission_year')" class="px-3 py-2 font-medium">
                Adm. year
              </th>
              <th v-if="isVisible('graduation_year')" class="px-3 py-2 font-medium">
                Exp. graduation
              </th>
              <th v-if="isVisible('afcf')" class="px-3 py-2 font-medium">
                AFCF handshake
              </th>
              <th v-if="isVisible('checkin')" class="px-3 py-2 font-medium">
                YDD check-in
              </th>
              <th v-if="isVisible('home_branch')" class="px-3 py-2 font-medium">
                Home branch
              </th>
              <th v-if="isVisible('school_branch')" class="px-3 py-2 font-medium">
                School branch church
              </th>
              <th v-if="isVisible('coordinator')" class="px-3 py-2 font-medium">
                Campus coordinator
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
              <td v-if="isVisible('institution')" class="px-3 py-2">
                {{ r.institution_name ?? '—' }}
              </td>
              <td v-if="isVisible('course')" class="px-3 py-2">{{ r.course ?? '—' }}</td>
              <td v-if="isVisible('level')" class="px-3 py-2">
                {{ LEVEL_LABELS[r.level ?? ''] ?? r.level ?? '—' }}
              </td>
              <td v-if="isVisible('admission_year')" class="px-3 py-2">
                {{ r.admission_year ?? '—' }}
              </td>
              <td v-if="isVisible('graduation_year')" class="px-3 py-2">
                {{ r.graduation_year ?? '—' }}
              </td>
              <td v-if="isVisible('afcf')" class="px-3 py-2">
                <UBadge
                  :color="
                    r.afcf_handshake_status === 'active' ||
                    r.afcf_handshake_status === 'connected'
                      ? 'success'
                      : 'neutral'
                  "
                  variant="subtle"
                >
                  {{
                    AFCF_LABELS[r.afcf_handshake_status ?? ''] ??
                    r.afcf_handshake_status ??
                    '—'
                  }}
                </UBadge>
              </td>
              <td v-if="isVisible('checkin')" class="px-3 py-2">
                {{ r.checkin_date ?? '—' }}
                <div v-if="r.next_checkup_date" class="text-[11px] text-gray-400">
                  next {{ r.next_checkup_date }}
                </div>
              </td>
              <td v-if="isVisible('home_branch')" class="px-3 py-2">
                {{ r.branch_name ?? '—' }}
              </td>
              <td v-if="isVisible('school_branch')" class="px-3 py-2">
                {{ r.school_branch ?? '—' }}
              </td>
              <td v-if="isVisible('coordinator')" class="px-3 py-2">
                <template v-if="r.coordinator_name || r.coordinator_phone">
                  <span class="block">{{ r.coordinator_name ?? '—' }}</span>
                  <a
                    v-if="r.coordinator_phone"
                    :href="`tel:${r.coordinator_phone}`"
                    class="text-xs text-primary-600 hover:underline"
                  >
                    {{ r.coordinator_phone }}
                  </a>
                </template>
                <span v-else class="text-gray-400">—</span>
              </td>
              <td class="px-3 py-2">
                <div class="flex flex-wrap gap-1">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-check"
                    label="Check in today"
                    :loading="busyId === r.id"
                    @click="checkInToday(r)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="openEdit(r)"
                  />
                  <UButton
                    :to="r.afcf_portal_url"
                    target="_blank"
                    external
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-external-link"
                    label="AFCF"
                  />
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal v-model:open="showEdit" title="Undergraduate record" :dismissible="false">
      <template #body>
        <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
          <strong>{{ editing?.person_name ?? 'Student' }}</strong>
          <span v-if="editing?.institution_name"> · {{ editing.institution_name }}</span>
        </p>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Course">
            <UInput v-model="editForm.course" class="w-full" />
          </UFormField>
          <UFormField label="Level">
            <USelect
              v-model="editForm.level"
              :items="[
                { label: 'Freshman (100L)', value: 'freshman' },
                { label: 'Sophomore (200L)', value: 'sophomore' },
                { label: 'Junior (300L)', value: 'junior' },
                { label: 'Senior (400L)', value: 'senior' },
                { label: 'Final year', value: 'final_year' },
                { label: 'Other', value: 'other' },
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Admission year">
            <UInput v-model="editForm.admission_year" type="number" class="w-full" />
          </UFormField>
          <UFormField label="Expected graduation year">
            <UInput v-model="editForm.graduation_year" type="number" class="w-full" />
          </UFormField>
          <UFormField label="AFCF handshake">
            <USelect
              v-model="editForm.afcf_handshake_status"
              :items="[
                { label: 'Not contacted', value: 'not_contacted' },
                { label: 'Contacted', value: 'contacted' },
                { label: 'Connected', value: 'connected' },
                { label: 'Active', value: 'active' },
                { label: 'Declined', value: 'declined' },
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField label="AFCF handshake date">
            <UInput v-model="editForm.afcf_handshake_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Regular YDD official check-in">
            <UInput v-model="editForm.checkin_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Next check-up">
            <UInput v-model="editForm.next_checkup_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="School branch church" class="sm:col-span-2">
            <UInput
              v-model="editForm.school_branch"
              placeholder="Campus fellowship or school branch church"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Notes" class="sm:col-span-2">
            <UInput v-model="editForm.notes" class="w-full" />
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
