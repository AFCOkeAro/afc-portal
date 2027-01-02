<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface CampusSession {
  id: string
  title: string
  session_type: string
  category: string | null
  session_date: string
  institution: string | null
  speaker_name: string | null
  attendance_count: number
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  notes: string | null
  status: string
}
interface CampusStudent {
  id: string
  person: string
  person_name: string | null
  institution: string | null
  campus?: string | null
  course: string | null
  study_level: string | null
  admission_year?: number | null
  year_on_campus?: number | null
  branch_name: string | null
  zone_name: string | null
}

const { data, pending, error, refresh } = await useAsyncData('youth-campus-forum', () =>
  api.get<{ data: CampusSession[]; meta?: { students?: CampusStudent[] } }>(
    '/api/youth/campus-forum',
  ),
)
const sessions = computed<CampusSession[]>(() => data.value?.data ?? [])
const students = computed<CampusStudent[]>(() => data.value?.meta?.students ?? [])
const branches = await useAsyncData('campus-forum-branches', async () => {
  try {
    return await api.get<Array<{ id: string; name: string }>>('/api/branches')
  } catch {
    return [] as Array<{ id: string; name: string }>
  }
})
const branchOptions = computed(() => [
  { label: 'Area-wide / no branch', value: '__none__' },
  ...(branches.data.value ?? []).map((b) => ({ label: b.name, value: b.id })),
])

const TYPE_LABELS: Record<string, string> = {
  games: 'Inter-campus games',
  speaker: 'Speaker session',
  mentorship: 'Mentorship',
  activity: 'Activity',
  other: 'Other',
}
const CATEGORY_LABELS: Record<string, string> = {
  career: 'Career',
  academic: 'Academic',
  scholarship: 'Scholarship',
  health: 'Health',
  finances: 'Finances',
  other: 'Other',
}
const typeOptions = Object.entries(TYPE_LABELS).map(([value, label]) => ({
  label,
  value,
}))
const categoryOptions = [
  { label: 'No category', value: '' },
  ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({ label, value })),
]
const statusOptions = [
  { label: 'Planned', value: 'planned' },
  { label: 'Completed', value: 'completed' },
  { label: 'Cancelled', value: 'cancelled' },
]

const search = ref('')
const typeFilter = ref('all')
const categoryFilter = ref('all')
const filtered = computed(() => {
  const q = search.value.trim().toLowerCase()
  return sessions.value.filter((row: CampusSession) => {
    if (typeFilter.value !== 'all' && row.session_type !== typeFilter.value) return false
    if (categoryFilter.value !== 'all' && row.category !== categoryFilter.value)
      return false
    if (!q) return true
    return `${row.title} ${row.institution ?? ''} ${row.speaker_name ?? ''} ${row.branch_name ?? ''} ${row.notes ?? ''}`
      .toLowerCase()
      .includes(q)
  })
})
const studentSearch = ref('')
const filteredStudents = computed(() => {
  const q = studentSearch.value.trim().toLowerCase()
  if (!q) return students.value
  return students.value.filter((s: CampusStudent) =>
    `${s.person_name ?? ''} ${s.institution ?? ''} ${s.campus ?? ''} ${s.course ?? ''} ${s.branch_name ?? ''}`
      .toLowerCase()
      .includes(q),
  )
})
const stats = computed(() => ({
  sessions: sessions.value.length,
  planned: sessions.value.filter((s: CampusSession) => s.status === 'planned').length,
  attendance: sessions.value.reduce(
    (sum: number, s: CampusSession) => sum + Number(s.attendance_count || 0),
    0,
  ),
  students: students.value.length,
}))

const showForm = ref(false)
const editing = ref<CampusSession | null>(null)
const saving = ref(false)
const formError = ref('')
const form = reactive({
  title: '',
  session_type: 'speaker',
  category: '',
  session_date: new Date().toISOString().slice(0, 10),
  institution: '',
  speaker_name: '',
  attendance_count: 0,
  branch: '',
  notes: '',
  status: 'planned',
})
function openCreate(): void {
  editing.value = null
  Object.assign(form, {
    title: '',
    session_type: 'speaker',
    category: '',
    session_date: new Date().toISOString().slice(0, 10),
    institution: '',
    speaker_name: '',
    attendance_count: 0,
    branch: '__none__',
    notes: '',
    status: 'planned',
  })
  formError.value = ''
  showForm.value = true
}
function openEdit(row: CampusSession): void {
  editing.value = row
  Object.assign(form, {
    title: row.title,
    session_type: row.session_type || 'speaker',
    category: row.category ?? '',
    session_date: row.session_date?.slice(0, 10) ?? '',
    institution: row.institution ?? '',
    speaker_name: row.speaker_name ?? '',
    attendance_count: row.attendance_count ?? 0,
    branch: row.branch ?? '__none__',
    notes: row.notes ?? '',
    status: row.status || 'planned',
  })
  formError.value = ''
  showForm.value = true
}
async function save(): Promise<void> {
  formError.value = ''
  if (!form.title.trim() || !form.session_date) {
    formError.value = 'Enter the title and date.'
    return
  }
  saving.value = true
  try {
    await api.post('/api/youth/campus-forum', {
      id: editing.value?.id,
      title: form.title.trim(),
      session_type: form.session_type,
      category: form.category || null,
      session_date: form.session_date,
      institution: form.institution.trim() || null,
      speaker_name: form.speaker_name.trim() || null,
      attendance_count: Number(form.attendance_count) || 0,
      branch: form.branch && form.branch !== '__none__' ? form.branch : null,
      notes: form.notes.trim() || null,
      status: form.status,
    })
    showForm.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save campus session'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Campus forum"
      description="Keep campus students engaged: inter-campus games, fellowship activities and seasoned speakers on career, academics, scholarships, health and finances."
    >
      <template #actions>
        <UButton
          to="/youth/campus-fellowship"
          color="neutral"
          variant="outline"
          icon="i-lucide-graduation-cap"
          label="Campus Fellowship"
        />
        <UButton icon="i-lucide-plus" label="Add session" @click="openCreate" />
      </template>
    </PageHeader>
    <YouthHubTabs />

    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
      <StatCard label="Sessions & activities" :value="stats.sessions" />
      <StatCard label="Planned" :value="stats.planned" />
      <StatCard label="Total attendance" :value="stats.attendance" />
      <StatCard label="Campus students" :value="stats.students" />
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load campus forum"
      :description="error.message"
    />

    <UCard v-else>
      <template #header
        ><h2 class="font-semibold">Sessions, games & speakers</h2></template
      >
      <div class="mb-3 grid gap-2 sm:grid-cols-4">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search title, institution, speaker…"
          aria-label="Search campus forum sessions"
          class="sm:col-span-2"
        />
        <USelect
          v-model="typeFilter"
          :items="[{ label: 'All types', value: 'all' }, ...typeOptions]"
          aria-label="Filter by type"
        />
        <USelect
          v-model="categoryFilter"
          :items="[
            { label: 'All categories', value: 'all' },
            ...Object.entries(CATEGORY_LABELS).map(([value, label]) => ({
              label,
              value,
            })),
          ]"
          aria-label="Filter by category"
        />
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
        No campus forum sessions yet. Add inter-campus games, mentorship or a speaker
        session.
      </p>
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-3 py-2 font-medium">Date</th>
              <th class="px-3 py-2 font-medium">Session</th>
              <th class="px-3 py-2 font-medium">Type</th>
              <th class="px-3 py-2 font-medium">Category</th>
              <th class="px-3 py-2 font-medium">Institution / speaker</th>
              <th class="px-3 py-2 font-medium">Attendance</th>
              <th class="px-3 py-2 font-medium">Status</th>
              <th class="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, index) in filtered"
              :key="r.id"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td class="px-3 py-2">
                {{ r.session_date ? r.session_date.slice(0, 10) : '—' }}
              </td>
              <td class="px-3 py-2">
                <p class="font-medium">{{ r.title }}</p>
                <p v-if="r.branch_name || r.notes" class="text-xs text-gray-500">
                  {{ [r.branch_name, r.notes].filter(Boolean).join(' · ') }}
                </p>
              </td>
              <td class="px-3 py-2">
                <UBadge color="info" variant="subtle" size="xs">{{
                  TYPE_LABELS[r.session_type] ?? r.session_type
                }}</UBadge>
              </td>
              <td class="px-3 py-2">
                {{ r.category ? (CATEGORY_LABELS[r.category] ?? r.category) : '—' }}
              </td>
              <td class="px-3 py-2 text-xs">
                <span class="block">{{ r.institution || '—' }}</span>
                <span v-if="r.speaker_name" class="text-gray-500">{{
                  r.speaker_name
                }}</span>
              </td>
              <td class="px-3 py-2 tabular-nums">{{ r.attendance_count }}</td>
              <td class="px-3 py-2">
                <UBadge
                  :color="
                    r.status === 'completed'
                      ? 'success'
                      : r.status === 'cancelled'
                        ? 'neutral'
                        : 'warning'
                  "
                  variant="subtle"
                  >{{ r.status }}</UBadge
                >
              </td>
              <td class="px-3 py-2">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-pencil"
                  label="Edit"
                  @click="openEdit(r)"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UCard class="mt-4">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="font-semibold">Campus students (undergraduates)</h2>
            <p class="text-xs text-gray-500">
              Campus students (undergraduates) in your scope — the same register as the
              Higher education tracker.
            </p>
          </div>
          <UInput
            v-model="studentSearch"
            icon="i-lucide-search"
            placeholder="Search student, institution, course…"
            class="w-64"
          />
        </div>
      </template>
      <p v-if="filteredStudents.length === 0" class="py-4 text-sm text-gray-500">
        No campus students in your scope yet.
      </p>
      <div v-else class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-3 py-2 font-medium">Student</th>
              <th class="px-3 py-2 font-medium">Institution</th>
              <th class="px-3 py-2 font-medium">Campus</th>
              <th class="px-3 py-2 font-medium">Course</th>
              <th class="px-3 py-2 font-medium">Level</th>
              <th class="px-3 py-2 font-medium">Admission year</th>
              <th class="px-3 py-2 font-medium">Year on campus</th>
              <th class="px-3 py-2 font-medium">Branch</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="s in filteredStudents" :key="s.id">
              <td class="px-3 py-2 font-medium">
                <NuxtLink :to="`/people/${s.person}`" class="hover:text-primary-600">{{
                  s.person_name ?? '—'
                }}</NuxtLink>
              </td>
              <td class="px-3 py-2">{{ s.institution || '—' }}</td>
              <td class="px-3 py-2">{{ s.campus || '—' }}</td>
              <td class="px-3 py-2">{{ s.course || '—' }}</td>
              <td class="px-3 py-2">
                {{ s.study_level ? s.study_level.replace(/_/g, ' ') : '—' }}
              </td>
              <td class="px-3 py-2">{{ s.admission_year ?? '—' }}</td>
              <td class="px-3 py-2">{{ s.year_on_campus ?? '—' }}</td>
              <td class="px-3 py-2">{{ s.branch_name || '—' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal
      v-model:open="showForm"
      :title="editing ? 'Edit campus session' : 'Add campus session'"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Title" class="sm:col-span-2" required
            ><UInput v-model="form.title" class="w-full"
          /></UFormField>
          <UFormField label="Type"
            ><USelect v-model="form.session_type" :items="typeOptions" class="w-full"
          /></UFormField>
          <UFormField label="Category"
            ><USelect v-model="form.category" :items="categoryOptions" class="w-full"
          /></UFormField>
          <UFormField label="Date" required
            ><UInput v-model="form.session_date" type="date" class="w-full"
          /></UFormField>
          <UFormField label="Status"
            ><USelect v-model="form.status" :items="statusOptions" class="w-full"
          /></UFormField>
          <UFormField label="Institution / campus"
            ><UInput v-model="form.institution" class="w-full"
          /></UFormField>
          <UFormField label="Speaker / facilitator"
            ><UInput v-model="form.speaker_name" class="w-full"
          /></UFormField>
          <UFormField label="Attendance count"
            ><UInput
              v-model.number="form.attendance_count"
              type="number"
              min="0"
              class="w-full"
          /></UFormField>
          <UFormField label="Branch"
            ><USelect v-model="form.branch" :items="branchOptions" class="w-full"
          /></UFormField>
          <UFormField label="Notes" class="sm:col-span-2"
            ><UTextarea v-model="form.notes" :rows="3" class="w-full"
          /></UFormField>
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
            label="Save session"
            :loading="saving"
            @click="save"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
