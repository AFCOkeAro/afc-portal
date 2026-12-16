<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import {
  COLLECTIONS,
  UNDERGRADUATE_CONTACT_MODE_LABELS,
  UNDERGRADUATE_CONTACT_MODES,
} from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface UnderRow {
  id: string
  source?: 'campus' | 'people' | null
  campus_student_id?: string | null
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
  branch?: string | null
  undergraduate_level?: string | null
  notes: string | null
  contact_count?: number
  last_contact_date?: string | null
  last_contact_mode?: string | null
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
  {
    key: 'contact',
    label: 'YDD contact log',
    value: (r) =>
      r.last_contact_date
        ? `${r.contact_count ?? 0} · last ${r.last_contact_date}`
        : 'No contact yet',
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
const showCreate = ref(false)
const createInitial = ref<{
  person: string
  person_name: string | null
  branch: string | null
  course: string | null
  level: string | null
  admission_year: number | null
  graduation_year: number | null
  status: string
  nysc_status: string
} | null>(null)

function openCreate(): void {
  createInitial.value = null
  showCreate.value = true
}

function openCreateFor(row: UnderRow): void {
  createInitial.value = {
    person: row.person,
    person_name: row.person_name,
    branch: row.branch ?? null,
    course: row.course ?? null,
    level: row.level ?? 'freshman',
    admission_year: row.admission_year,
    graduation_year: row.graduation_year,
    status: row.status === 'active' ? 'active' : 'inactive',
    nysc_status: 'not_deployed',
  }
  showCreate.value = true
}

async function checkInToday(row: UnderRow): Promise<void> {
  if (!row.campus_student_id) return
  busyId.value = row.id
  actionError.value = ''
  notice.value = ''
  try {
    await api.patch(`/api/campus/students/${row.campus_student_id}`, {
      checkin_date: todayIso(),
    })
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

/* YDD call/chat records */
const showContact = ref(false)
const contactStudent = ref<UnderRow | null>(null)
const contactLogs = ref<Array<Record<string, unknown>>>([])
const contactPending = ref(false)
const contactSaving = ref(false)
const contactError = ref('')
const contactNotice = ref('')
const contactForm = ref({
  contact_date: todayIso(),
  contact_mode: 'call',
  fellowship_attending: false,
  church_attending: false,
  spirituality_notes: '',
  welfare_food: false,
  welfare_health: false,
  welfare_finance: false,
  welfare_notes: '',
  current_gp: '',
  cgpa: '',
  academics_notes: '',
})
const contactModeOptions = UNDERGRADUATE_CONTACT_MODES.map((value: string) => ({
  label: UNDERGRADUATE_CONTACT_MODE_LABELS[value] ?? value,
  value,
}))

async function loadContacts(): Promise<void> {
  if (!contactStudent.value) return
  contactPending.value = true
  contactError.value = ''
  try {
    const res = await api.get<{
      data: { logs: Array<Record<string, unknown>> }
    }>(`/api/campus/students/${contactStudent.value.id}/contacts`)
    contactLogs.value = res.data.logs ?? []
  } catch (cause) {
    contactError.value =
      cause instanceof Error ? cause.message : 'Could not load contact logs'
  } finally {
    contactPending.value = false
  }
}

async function openContact(row: UnderRow): Promise<void> {
  contactStudent.value = row
  contactNotice.value = ''
  contactError.value = ''
  contactForm.value = {
    contact_date: todayIso(),
    contact_mode: 'call',
    fellowship_attending: false,
    church_attending: false,
    spirituality_notes: '',
    welfare_food: false,
    welfare_health: false,
    welfare_finance: false,
    welfare_notes: '',
    current_gp: '',
    cgpa: '',
    academics_notes: '',
  }
  showContact.value = true
  await loadContacts()
}

async function saveContact(): Promise<void> {
  if (!contactStudent.value) return
  contactSaving.value = true
  contactError.value = ''
  contactNotice.value = ''
  try {
    await api.post(`/api/campus/students/${contactStudent.value.id}/contacts`, {
      contact_date: contactForm.value.contact_date,
      contact_mode: contactForm.value.contact_mode,
      fellowship_attending: contactForm.value.fellowship_attending,
      church_attending: contactForm.value.church_attending,
      spirituality_notes: contactForm.value.spirituality_notes.trim() || null,
      welfare_food: contactForm.value.welfare_food,
      welfare_health: contactForm.value.welfare_health,
      welfare_finance: contactForm.value.welfare_finance,
      welfare_notes: contactForm.value.welfare_notes.trim() || null,
      current_gp:
        contactForm.value.current_gp.trim() === ''
          ? null
          : Number(contactForm.value.current_gp),
      cgpa: contactForm.value.cgpa.trim() === '' ? null : Number(contactForm.value.cgpa),
      academics_notes: contactForm.value.academics_notes.trim() || null,
    })
    contactNotice.value = 'Call/chat record saved.'
    await Promise.all([loadContacts(), refresh()])
  } catch (cause) {
    contactError.value =
      cause instanceof Error ? cause.message : 'Could not save contact record'
  } finally {
    contactSaving.value = false
  }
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
      description="Institution, course, level, admission year, expected graduation, AFCF handshake, YDD check-in, home & school branch churches and campus coordinator. Includes people marked Undergraduate on their church profile."
    >
      <template #actions>
        <PermissionGate :collection="COLLECTIONS.campusStudents" action="create">
          <UButton
            icon="i-lucide-user-plus"
            label="Enrol campus student"
            @click="openCreate"
          />
        </PermissionGate>
      </template>
    </PageHeader>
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
      <div v-else-if="filtered.length === 0" class="py-6 text-sm text-gray-500">
        <p>
          No undergraduates yet. A person appears here automatically when their church
          profile has Education level = Undergraduate; otherwise update their People
          profile or use Enrol campus student to create a campus-care record.
        </p>
      </div>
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
              <th v-if="isVisible('contact')" class="px-3 py-2 font-medium">
                YDD contact log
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
              <td v-if="isVisible('contact')" class="px-3 py-2 text-xs">
                <template v-if="r.last_contact_date">
                  <span class="block">{{ r.last_contact_date }}</span>
                  <span class="text-gray-500">
                    {{ r.contact_count ?? 0 }} record{{
                      (r.contact_count ?? 0) === 1 ? '' : 's'
                    }}
                    ·
                    {{
                      UNDERGRADUATE_CONTACT_MODE_LABELS[r.last_contact_mode ?? ''] ??
                      r.last_contact_mode ??
                      ''
                    }}
                  </span>
                </template>
                <span v-else class="text-gray-400">No contact yet</span>
              </td>
              <td class="px-3 py-2">
                <div class="flex flex-wrap gap-1">
                  <template v-if="r.campus_student_id">
                    <UButton
                      size="xs"
                      color="primary"
                      variant="soft"
                      icon="i-lucide-phone-call"
                      label="Log call/chat"
                      @click="openContact(r)"
                    />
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
                  </template>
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

    <UModal
      v-model:open="showContact"
      :title="`YDD contact record — ${contactStudent?.person_name ?? 'Undergraduate'}`"
      :dismissible="false"
    >
      <template #body>
        <UAlert
          v-if="contactNotice"
          class="mb-3"
          color="success"
          variant="subtle"
          :title="contactNotice"
        />
        <UAlert
          v-if="contactError"
          class="mb-3"
          color="error"
          variant="subtle"
          title="Contact log error"
          :description="contactError"
        />
        <div class="grid gap-3 sm:grid-cols-3">
          <UFormField label="Date">
            <UInput v-model="contactForm.contact_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Mode">
            <USelect
              v-model="contactForm.contact_mode"
              :items="contactModeOptions"
              class="w-full"
            />
          </UFormField>
        </div>
        <div class="mt-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <h3 class="text-sm font-semibold">Spirituality</h3>
          <div class="mt-2 flex flex-wrap gap-4">
            <UCheckbox
              v-model="contactForm.fellowship_attending"
              label="Attends fellowship"
            />
            <UCheckbox v-model="contactForm.church_attending" label="Attends church" />
          </div>
          <UTextarea
            v-model="contactForm.spirituality_notes"
            class="mt-2 w-full"
            :rows="2"
            placeholder="Fellowship / church notes"
          />
        </div>
        <div class="mt-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <h3 class="text-sm font-semibold">Welfare</h3>
          <div class="mt-2 flex flex-wrap gap-4">
            <UCheckbox v-model="contactForm.welfare_food" label="Food need" />
            <UCheckbox v-model="contactForm.welfare_health" label="Health need" />
            <UCheckbox v-model="contactForm.welfare_finance" label="Finance need" />
          </div>
          <UTextarea
            v-model="contactForm.welfare_notes"
            class="mt-2 w-full"
            :rows="2"
            placeholder="Welfare notes"
          />
        </div>
        <div class="mt-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <h3 class="text-sm font-semibold">Academics</h3>
          <div class="mt-2 grid gap-3 sm:grid-cols-2">
            <UFormField label="Current / last GP">
              <UInput
                v-model="contactForm.current_gp"
                type="number"
                step="0.01"
                min="0"
                class="w-full"
              />
            </UFormField>
            <UFormField label="CGPA">
              <UInput
                v-model="contactForm.cgpa"
                type="number"
                step="0.01"
                min="0"
                class="w-full"
              />
            </UFormField>
          </div>
          <UTextarea
            v-model="contactForm.academics_notes"
            class="mt-2 w-full"
            :rows="2"
            placeholder="Academic notes"
          />
        </div>

        <div class="mt-4">
          <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Previous contact records
          </h3>
          <p v-if="contactPending" class="mt-2 text-sm text-gray-500">Loading…</p>
          <p v-else-if="contactLogs.length === 0" class="mt-2 text-sm text-gray-500">
            No call/chat records yet.
          </p>
          <ul v-else class="mt-2 max-h-56 space-y-2 overflow-y-auto text-xs">
            <li
              v-for="log in contactLogs"
              :key="String(log.id)"
              class="rounded-lg border border-gray-200 p-2 dark:border-gray-800"
            >
              <div class="flex flex-wrap items-center justify-between gap-2 font-medium">
                <span>
                  {{ String(log.contact_date ?? '') }} ·
                  {{
                    UNDERGRADUATE_CONTACT_MODE_LABELS[String(log.contact_mode ?? '')] ??
                    String(log.contact_mode ?? '')
                  }}
                </span>
                <span class="text-gray-500">{{ String(log.officer_name ?? '') }}</span>
              </div>
              <p class="mt-1 text-gray-600 dark:text-gray-300">
                Fellowship: {{ log.fellowship_attending ? 'yes' : 'no' }} · Church:
                {{ log.church_attending ? 'yes' : 'no' }} ·
                <span v-if="log.spirituality_notes">
                  {{ String(log.spirituality_notes) }}
                </span>
              </p>
              <p class="text-gray-600 dark:text-gray-300">
                Welfare: food {{ log.welfare_food ? 'yes' : 'no' }}, health
                {{ log.welfare_health ? 'yes' : 'no' }}, finance
                {{ log.welfare_finance ? 'yes' : 'no' }}
                <span v-if="log.welfare_notes"> · {{ String(log.welfare_notes) }}</span>
              </p>
              <p class="text-gray-600 dark:text-gray-300">
                Academics: GP {{ log.current_gp ?? '—' }} · CGPA
                {{ log.cgpa ?? '—' }}
                <span v-if="log.academics_notes">
                  · {{ String(log.academics_notes) }}</span
                >
              </p>
            </li>
          </ul>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Close"
            @click="showContact = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save contact record"
            :loading="contactSaving"
            @click="saveContact"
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
