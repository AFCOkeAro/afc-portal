<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import { YOUTH_EXAM_BODY_LABELS, schoolLeaverGrade } from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const { personOptions, personPending, onPersonSearch } = usePersonSearch()

interface Programme {
  id: string
  name: string
  exam: string
  year?: number | null
  status: string
}
interface Facilitator {
  id: string
  person: string
  person_name?: string | null
  programme: string
  programme_name?: string | null
  subject?: string | null
  call_status: string
  status: string
}
interface Slot {
  id: string
  programme: string
  programme_name?: string | null
  subject: string
  facilitator?: string | null
  facilitator_name?: string | null
  day_of_week?: string | null
  start_time?: string | null
  end_time?: string | null
  location?: string | null
  status: string
}
interface ProgressRow {
  id: string
  campus_student?: string | null
  person?: string | null
  student_name?: string | null
  programme: string
  programme_name?: string | null
  assessment?: string | null
  score?: number | string | null
  max_score?: number | string | null
  progress_date?: string | null
  remarks?: string | null
}
interface Student {
  id: string
  person?: string | null
  person_name?: string | null
  course?: string | null
  level?: string | null
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-school-leavers',
  async () => {
    const [programmes, facilitators, timetable, progress, students] = await Promise.all([
      api.get<{ data: Programme[] }>('/api/campus/programmes', { query: { limit: 200 } }),
      api.get<{ data: Facilitator[] }>('/api/campus/facilitators', {
        query: { limit: 200 },
      }),
      api.get<{ data: Slot[] }>('/api/campus/timetable', { query: { limit: 200 } }),
      api.get<{ data: ProgressRow[] }>('/api/campus/progress', { query: { limit: 200 } }),
      api.get<{ data: Student[] }>('/api/campus/students', { query: { limit: 200 } }),
    ])
    return {
      programmes: programmes.data ?? [],
      facilitators: facilitators.data ?? [],
      timetable: timetable.data ?? [],
      progress: progress.data ?? [],
      students: students.data ?? [],
    }
  },
)

const programmes = computed<Programme[]>(() => data.value?.programmes ?? [])
const facilitators = computed<Facilitator[]>(() => data.value?.facilitators ?? [])
const timetable = computed<Slot[]>(() => data.value?.timetable ?? [])
const progress = computed<ProgressRow[]>(() => data.value?.progress ?? [])
const students = computed<Student[]>(() => data.value?.students ?? [])

const programmeFilter = ref('all')
const programmeFilterOptions = computed(() => [
  { label: 'All programmes', value: 'all' },
  ...programmes.value.map((p: Programme) => ({ label: p.name, value: p.id })),
])
const programmeOptions = computed(() =>
  programmes.value.map((p: Programme) => ({ label: p.name, value: p.id })),
)
const studentOptions = computed(() =>
  students.value.map((s: Student) => ({
    label: `${s.person_name ?? 'Student'} · ${s.course ?? 'course n/a'} · ${(s.level ?? '').replace(/_/g, ' ')}`,
    value: s.id,
  })),
)
const filteredFacilitators = computed(() =>
  programmeFilter.value === 'all'
    ? facilitators.value
    : facilitators.value.filter(
        (r: Facilitator) => r.programme === programmeFilter.value,
      ),
)
const filteredTimetable = computed(() =>
  programmeFilter.value === 'all'
    ? timetable.value
    : timetable.value.filter((r: Slot) => r.programme === programmeFilter.value),
)
const filteredProgress = computed(() =>
  programmeFilter.value === 'all'
    ? progress.value
    : progress.value.filter((r: ProgressRow) => r.programme === programmeFilter.value),
)

function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function formatTime(value?: string | null): string {
  return value ? String(value).slice(0, 5) : '—'
}
function progressGrade(row: ProgressRow): string {
  return schoolLeaverGrade(
    row.score == null ? null : Number(row.score),
    row.max_score == null ? null : Number(row.max_score),
  )
}
function programmeExamLabel(p: Programme): string {
  return `${YOUTH_EXAM_BODY_LABELS[p.exam] ?? p.exam}${p.year ? ` · ${p.year}` : ''}`
}

const notice = ref('')
const actionError = ref('')

/* ---------------- create programme ---------------- */
const showProgramme = ref(false)
const programmeSaving = ref(false)
const programmeForm = ref({
  name: '',
  exam: 'waec',
  year: String(new Date().getFullYear()),
})
async function saveProgramme(): Promise<void> {
  actionError.value = ''
  if (!programmeForm.value.name.trim()) {
    actionError.value = 'Programme name is required.'
    return
  }
  programmeSaving.value = true
  try {
    await api.post('/api/campus/programmes', {
      name: programmeForm.value.name.trim(),
      exam: programmeForm.value.exam,
      year: programmeForm.value.year ? Number(programmeForm.value.year) : null,
    })
    showProgramme.value = false
    programmeForm.value = {
      name: '',
      exam: 'waec',
      year: String(new Date().getFullYear()),
    }
    notice.value = 'Coaching programme added.'
    await refresh()
  } catch (cause) {
    actionError.value =
      cause instanceof Error ? cause.message : 'Could not save programme'
  } finally {
    programmeSaving.value = false
  }
}

/* ---------------- add facilitator ---------------- */
const showFacilitator = ref(false)
const facilitatorSaving = ref(false)
const facilitatorForm = ref({
  person: '',
  programme: '',
  subject: '',
  call_status: 'registered',
})
async function saveFacilitator(): Promise<void> {
  actionError.value = ''
  if (!facilitatorForm.value.person || !facilitatorForm.value.programme) {
    actionError.value = 'Choose a person and a programme.'
    return
  }
  facilitatorSaving.value = true
  try {
    await api.post('/api/campus/facilitators', {
      person: facilitatorForm.value.person,
      programme: facilitatorForm.value.programme,
      subject: facilitatorForm.value.subject.trim() || null,
      call_status: facilitatorForm.value.call_status,
    })
    showFacilitator.value = false
    facilitatorForm.value = {
      person: '',
      programme: '',
      subject: '',
      call_status: 'registered',
    }
    notice.value = 'Facilitator added.'
    await refresh()
  } catch (cause) {
    actionError.value =
      cause instanceof Error ? cause.message : 'Could not add facilitator'
  } finally {
    facilitatorSaving.value = false
  }
}

/* ---------------- add timetable slot ---------------- */
const showSlot = ref(false)
const slotSaving = ref(false)
const slotForm = ref({
  programme: '',
  subject: '',
  facilitator: '',
  day_of_week: 'saturday',
  start_time: '',
  end_time: '',
  location: '',
})
async function saveSlot(): Promise<void> {
  actionError.value = ''
  if (!slotForm.value.programme || !slotForm.value.subject.trim()) {
    actionError.value = 'Choose a programme and enter a subject.'
    return
  }
  slotSaving.value = true
  try {
    await api.post('/api/campus/timetable', {
      programme: slotForm.value.programme,
      subject: slotForm.value.subject.trim(),
      facilitator: slotForm.value.facilitator || null,
      day_of_week: slotForm.value.day_of_week,
      start_time: slotForm.value.start_time || null,
      end_time: slotForm.value.end_time || null,
      location: slotForm.value.location.trim() || null,
    })
    showSlot.value = false
    slotForm.value = {
      programme: '',
      subject: '',
      facilitator: '',
      day_of_week: 'saturday',
      start_time: '',
      end_time: '',
      location: '',
    }
    notice.value = 'Timetable slot added.'
    await refresh()
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Could not add slot'
  } finally {
    slotSaving.value = false
  }
}

/* ---------------- record school-leaver result ---------------- */
const showResult = ref(false)
const resultSaving = ref(false)
const resultForm = ref({
  campus_student: '',
  programme: '',
  assessment: '',
  score: '',
  max_score: '100',
  progress_date: todayIso(),
  remarks: '',
})
async function saveResult(): Promise<void> {
  actionError.value = ''
  if (!resultForm.value.campus_student || !resultForm.value.programme) {
    actionError.value = 'Choose the student and the coaching programme.'
    return
  }
  resultSaving.value = true
  try {
    await api.post('/api/campus/progress', {
      campus_student: resultForm.value.campus_student,
      person: null,
      programme: resultForm.value.programme,
      assessment: resultForm.value.assessment.trim() || null,
      score: resultForm.value.score === '' ? null : Number(resultForm.value.score),
      max_score:
        resultForm.value.max_score === '' ? null : Number(resultForm.value.max_score),
      progress_date: resultForm.value.progress_date || null,
      remarks: resultForm.value.remarks.trim() || null,
    })
    showResult.value = false
    resultForm.value = {
      campus_student: '',
      programme: '',
      assessment: '',
      score: '',
      max_score: '100',
      progress_date: todayIso(),
      remarks: '',
    }
    notice.value = 'Result recorded.'
    await refresh()
  } catch (cause) {
    actionError.value = cause instanceof Error ? cause.message : 'Could not save result'
  } finally {
    resultSaving.value = false
  }
}

const dayOptions = [
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday',
  'sunday',
].map((value) => ({ label: value.charAt(0).toUpperCase() + value.slice(1), value }))
const examOptions = [
  { label: 'WAEC / O’Level', value: 'waec' },
  { label: 'UTME', value: 'utme' },
  { label: 'Other', value: 'other' },
]
</script>

<template>
  <div>
    <PageHeader
      title="School Leavers"
      description="Facilitators, coaching programmes, timetable and results tracker (subject + score/grade) for school leavers waiting on admission or preparing for WAEC/UTME."
    >
      <template #actions>
        <UButton
          size="sm"
          icon="i-lucide-plus"
          label="Programme"
          @click="showProgramme = true"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-user-plus"
          label="Facilitator"
          @click="showFacilitator = true"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-calendar-plus"
          label="Timetable slot"
          @click="showSlot = true"
        />
        <UButton
          size="sm"
          color="primary"
          icon="i-lucide-clipboard-plus"
          label="Record result"
          @click="showResult = true"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="youth" active="/youth/trackers" />
    <YouthTrackerTabs active="/youth/trackers/school-leavers" />

    <UAlert
      v-if="error"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Could not load School Leavers data"
      :description="error.message"
    />
    <UAlert v-if="notice" class="mb-3" color="success" variant="subtle" :title="notice" />
    <UAlert
      v-if="actionError"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Could not save"
      :description="actionError"
    />

    <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
      <USelect
        v-model="programmeFilter"
        :items="programmeFilterOptions"
        class="w-64"
        aria-label="Filter by coaching programme"
      />
      <div class="flex flex-wrap gap-2">
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          to="/campus/timetable"
          icon="i-lucide-calendar-days"
          label="Full timetable & facilitators page"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="outline"
          to="/campus/progress"
          icon="i-lucide-chart-line"
          label="Progress & reports"
        />
      </div>
    </div>

    <div v-if="pending" class="flex justify-center py-12">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <div v-else class="grid gap-4 lg:grid-cols-2">
      <UCard>
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Coaching programmes</h2>
            <span class="text-xs text-gray-500">{{ programmes.length }}</span>
          </div>
        </template>
        <p v-if="programmes.length === 0" class="text-sm text-gray-500">
          No coaching programmes yet. Add one above.
        </p>
        <ul v-else class="divide-y divide-gray-100 text-sm dark:divide-gray-800">
          <li
            v-for="p in programmes"
            :key="p.id"
            class="flex items-center justify-between gap-2 py-2"
          >
            <span class="font-medium">{{ p.name }}</span>
            <span class="text-xs text-gray-500">
              {{ programmeExamLabel(p) }} · {{ p.status }}
            </span>
          </li>
        </ul>
      </UCard>

      <UCard>
        <template #header>
          <h2 class="text-sm font-semibold">
            Facilitators ({{ filteredFacilitators.length }})
          </h2>
        </template>
        <p v-if="filteredFacilitators.length === 0" class="text-sm text-gray-500">
          No facilitators registered.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th class="px-2 py-1.5 font-medium">Facilitator</th>
                <th class="px-2 py-1.5 font-medium">Programme</th>
                <th class="px-2 py-1.5 font-medium">Subject</th>
                <th class="px-2 py-1.5 font-medium">Call status</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(r, i) in filteredFacilitators"
                :key="r.id"
                :class="i % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
              >
                <td class="px-2 py-2">{{ r.person_name ?? '—' }}</td>
                <td class="px-2 py-2">{{ r.programme_name ?? '—' }}</td>
                <td class="px-2 py-2">{{ r.subject ?? '—' }}</td>
                <td class="px-2 py-2 capitalize">
                  {{ r.call_status.replace(/_/g, ' ') }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard class="lg:col-span-2">
        <template #header>
          <h2 class="text-sm font-semibold">
            Coaching timetable ({{ filteredTimetable.length }})
          </h2>
        </template>
        <p v-if="filteredTimetable.length === 0" class="text-sm text-gray-500">
          No timetable slots yet.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th class="px-2 py-1.5 font-medium">Programme</th>
                <th class="px-2 py-1.5 font-medium">Subject</th>
                <th class="px-2 py-1.5 font-medium">Day</th>
                <th class="px-2 py-1.5 font-medium">Time</th>
                <th class="px-2 py-1.5 font-medium">Facilitator</th>
                <th class="px-2 py-1.5 font-medium">Location</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(r, i) in filteredTimetable"
                :key="r.id"
                :class="i % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
              >
                <td class="px-2 py-2">{{ r.programme_name ?? '—' }}</td>
                <td class="px-2 py-2 font-medium">{{ r.subject }}</td>
                <td class="px-2 py-2 capitalize">{{ r.day_of_week ?? '—' }}</td>
                <td class="px-2 py-2 tabular-nums">
                  {{ formatTime(r.start_time) }} – {{ formatTime(r.end_time) }}
                </td>
                <td class="px-2 py-2">{{ r.facilitator_name ?? '—' }}</td>
                <td class="px-2 py-2">{{ r.location ?? '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <UCard class="lg:col-span-2">
        <template #header>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Results tracker — subject + score/grade</h2>
            <span class="text-xs text-gray-500"
              >{{ filteredProgress.length }} result{{
                filteredProgress.length === 1 ? '' : 's'
              }}</span
            >
          </div>
        </template>
        <p v-if="filteredProgress.length === 0" class="text-sm text-gray-500">
          No results recorded yet. Use “Record result” to capture a subject score and
          grade.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr class="text-xs uppercase tracking-wide text-gray-500">
                <th class="px-2 py-1.5 font-medium">Student</th>
                <th class="px-2 py-1.5 font-medium">Programme</th>
                <th class="px-2 py-1.5 font-medium">Subject</th>
                <th class="px-2 py-1.5 font-medium">Score</th>
                <th class="px-2 py-1.5 font-medium">Grade</th>
                <th class="px-2 py-1.5 font-medium">Date</th>
                <th class="px-2 py-1.5 font-medium">Remarks</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(r, i) in filteredProgress"
                :key="r.id"
                :class="i % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
              >
                <td class="px-2 py-2 font-medium">{{ r.student_name ?? '—' }}</td>
                <td class="px-2 py-2">{{ r.programme_name ?? '—' }}</td>
                <td class="px-2 py-2">{{ r.assessment ?? '—' }}</td>
                <td class="px-2 py-2 tabular-nums">
                  {{ r.score ?? '—'
                  }}<span v-if="r.max_score != null"> / {{ r.max_score }}</span>
                </td>
                <td class="px-2 py-2">
                  <UBadge v-if="progressGrade(r)" color="primary" variant="subtle">
                    {{ progressGrade(r) }}
                  </UBadge>
                  <span v-else class="text-gray-400">—</span>
                </td>
                <td class="px-2 py-2">{{ r.progress_date ?? '—' }}</td>
                <td class="px-2 py-2 text-xs">{{ r.remarks ?? '—' }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>
    </div>

    <!-- PROGRAMME MODAL -->
    <UModal
      v-model:open="showProgramme"
      title="Add coaching programme"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Programme name" class="sm:col-span-2">
            <UInput
              v-model="programmeForm.name"
              class="w-full"
              placeholder="School leavers WAEC/UTME coaching"
            />
          </UFormField>
          <UFormField label="Exam">
            <USelect v-model="programmeForm.exam" :items="examOptions" class="w-full" />
          </UFormField>
          <UFormField label="Year">
            <UInput v-model="programmeForm.year" type="number" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showProgramme = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save programme"
            :loading="programmeSaving"
            @click="saveProgramme"
          />
        </div>
      </template>
    </UModal>

    <!-- FACILITATOR MODAL -->
    <UModal v-model:open="showFacilitator" title="Add facilitator" :dismissible="false">
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Person" class="sm:col-span-2">
            <EntitySelect
              v-model="facilitatorForm.person"
              :items="personOptions"
              server-search
              :loading="personPending"
              placeholder="Type a name to search…"
              class="w-full"
              @update:search-term="onPersonSearch"
            />
          </UFormField>
          <UFormField label="Programme">
            <USelect
              v-model="facilitatorForm.programme"
              :items="programmeOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Subject">
            <UInput v-model="facilitatorForm.subject" class="w-full" />
          </UFormField>
          <UFormField label="Call status">
            <USelect
              v-model="facilitatorForm.call_status"
              :items="[
                { label: 'Registered', value: 'registered' },
                { label: 'Called', value: 'called' },
                { label: 'Confirmed', value: 'confirmed' },
                { label: 'Declined', value: 'declined' },
              ]"
              class="w-full"
            />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showFacilitator = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save facilitator"
            :loading="facilitatorSaving"
            @click="saveFacilitator"
          />
        </div>
      </template>
    </UModal>

    <!-- SLOT MODAL -->
    <UModal v-model:open="showSlot" title="Add timetable slot" :dismissible="false">
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Programme">
            <USelect
              v-model="slotForm.programme"
              :items="programmeOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Subject">
            <UInput v-model="slotForm.subject" class="w-full" />
          </UFormField>
          <UFormField label="Facilitator (optional)" class="sm:col-span-2">
            <EntitySelect
              v-model="slotForm.facilitator"
              :items="personOptions"
              server-search
              :loading="personPending"
              placeholder="Type a name to search…"
              class="w-full"
              @update:search-term="onPersonSearch"
            />
          </UFormField>
          <UFormField label="Day">
            <USelect v-model="slotForm.day_of_week" :items="dayOptions" class="w-full" />
          </UFormField>
          <UFormField label="Location">
            <UInput v-model="slotForm.location" class="w-full" />
          </UFormField>
          <UFormField label="Start (HH:MM)">
            <UInput v-model="slotForm.start_time" placeholder="09:00" class="w-full" />
          </UFormField>
          <UFormField label="End (HH:MM)">
            <UInput v-model="slotForm.end_time" placeholder="12:00" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showSlot = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save slot"
            :loading="slotSaving"
            @click="saveSlot"
          />
        </div>
      </template>
    </UModal>

    <!-- RESULT MODAL -->
    <UModal
      v-model:open="showResult"
      title="Record school-leaver result"
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Student" class="sm:col-span-2">
            <USelect
              v-model="resultForm.campus_student"
              :items="studentOptions"
              placeholder="Choose a student"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Programme">
            <USelect
              v-model="resultForm.programme"
              :items="programmeOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Subject / assessment">
            <UInput
              v-model="resultForm.assessment"
              class="w-full"
              placeholder="Mathematics"
            />
          </UFormField>
          <UFormField label="Score">
            <UInput
              v-model="resultForm.score"
              type="number"
              min="0"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Max score">
            <UInput
              v-model="resultForm.max_score"
              type="number"
              min="1"
              step="0.01"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Grade">
            <UInput
              :model-value="
                schoolLeaverGrade(
                  resultForm.score === '' ? null : Number(resultForm.score),
                  resultForm.max_score === '' ? null : Number(resultForm.max_score),
                ) || '—'
              "
              disabled
              class="w-full"
            />
          </UFormField>
          <UFormField label="Date">
            <UInput v-model="resultForm.progress_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Remarks" class="sm:col-span-2">
            <UInput v-model="resultForm.remarks" class="w-full" />
          </UFormField>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showResult = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save result"
            :loading="resultSaving"
            @click="saveResult"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
