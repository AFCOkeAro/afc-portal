<script setup lang="ts">
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import type { Paginated, SundaySchoolClassRow } from '~/types/portal'

definePageMeta({ middleware: 'staff' })

interface TeacherRow {
  id: string
  name: string
  phone?: string | null
  branch?: string | null
  worker_roles?: string[]
}
interface RegisterStudent {
  id: string
  display_name: string
  age: number | null
  gender: string | null
  branch_name: string | null
  present: boolean
}
interface RegisterDetail {
  id: string
  class: string
  class_name: string | null
  class_level: string | null
  service_date: string
  teacher_person: string | null
  teacher_name: string | null
  teacher_assistant_person: string | null
  assistant_name: string | null
  combined_class?: boolean | null
  extended_into_devotional?: boolean | null
  notes: string | null
  students: RegisterStudent[]
  present_count: number
  enrolled_count: number
}

const api = useApi()

function isoDate(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
function lastSundayIso(): string {
  const today = new Date()
  today.setDate(today.getDate() - today.getDay())
  return isoDate(today)
}
function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
}
function ageBand(cls: SundaySchoolClassRow): string {
  if (cls.age_min != null && cls.age_max != null)
    return `Ages ${cls.age_min}–${cls.age_max}`
  if (cls.age_min != null) return `Ages ${cls.age_min}+`
  if (cls.age_max != null) return `Up to age ${cls.age_max}`
  return 'All ages'
}

const {
  data: classesData,
  pending: classesPending,
  error: classesError,
} = await useAsyncData('sunday-kiosk-classes', () =>
  api.get<Paginated<SundaySchoolClassRow>>('/api/sunday-school', {
    query: { limit: 100, status: 'active' },
  }),
)
const classes = computed<SundaySchoolClassRow[]>(() => classesData.value?.data ?? [])
const classOptions = computed(() =>
  classes.value.map((cls: SundaySchoolClassRow) => ({
    label: `${cls.class_name}${cls.branch_name ? ` · ${cls.branch_name}` : ' · Area class'}`,
    value: cls.id,
  })),
)

const { data: teachersData, pending: teachersPending } = await useAsyncData(
  'sunday-kiosk-teachers',
  () => api.get<{ data: TeacherRow[] }>('/api/sunday-school/teachers'),
)
const teachers = computed<TeacherRow[]>(() => teachersData.value?.data ?? [])

const selectedClassId = ref('')
const serviceDate = ref(lastSundayIso())
const teacherId = ref('')
const assistantId = ref('')
const combinedClass = ref(false)
const extendedDevotional = ref(false)
const setupError = ref('')
const starting = ref(false)
const sheetOpen = ref(false)
const loadingSheet = ref(false)
const registerId = ref('')
const detail = ref<RegisterDetail | null>(null)
const presentMap = ref<Record<string, boolean>>({})
const saving = ref(false)
const savedMessage = ref('')
const actionError = ref('')

const selectedClass = computed(
  () =>
    classes.value.find((cls: SundaySchoolClassRow) => cls.id === selectedClassId.value) ??
    null,
)
const teacherOptions = computed(() =>
  teachers.value
    .filter(
      (teacher: TeacherRow) =>
        !selectedClass.value?.branch ||
        !teacher.branch ||
        teacher.branch === selectedClass.value.branch,
    )
    .map((teacher: TeacherRow) => ({
      label: teacher.name,
      value: teacher.id,
    })),
)
const nextClass = computed(() => {
  const index = classes.value.findIndex(
    (cls: SundaySchoolClassRow) => cls.id === selectedClassId.value,
  )
  if (index === -1) return null
  return classes.value[index + 1] ?? null
})
const checkedCount = computed(
  () => Object.values(presentMap.value).filter(Boolean).length,
)

function resetSheet(): void {
  sheetOpen.value = false
  registerId.value = ''
  detail.value = null
  presentMap.value = {}
  actionError.value = ''
}

function resetForClass(): void {
  resetSheet()
  teacherId.value = ''
  assistantId.value = ''
  combinedClass.value = false
  extendedDevotional.value = false
  setupError.value = ''
}

async function loadSheet(id: string): Promise<void> {
  loadingSheet.value = true
  try {
    const res = await api.get<{ data: RegisterDetail }>(
      `/api/sunday-school/registers/${id}`,
    )
    detail.value = res.data
    combinedClass.value = res.data.combined_class === true
    extendedDevotional.value = res.data.extended_into_devotional === true
    const map: Record<string, boolean> = {}
    for (const student of res.data.students) map[student.id] = student.present
    presentMap.value = map
    registerId.value = id
  } finally {
    loadingSheet.value = false
  }
}

async function startSheet(): Promise<void> {
  setupError.value = ''
  actionError.value = ''
  savedMessage.value = ''
  if (!selectedClassId.value) {
    setupError.value = 'Choose a class first.'
    return
  }
  const parsedDate = new Date(`${serviceDate.value}T12:00:00`)
  if (Number.isNaN(parsedDate.getTime()) || parsedDate.getDay() !== 0) {
    setupError.value = 'Choose a Sunday date — Sunday School registers are weekly.'
    return
  }
  starting.value = true
  try {
    const res = await api.post<{
      data: {
        id: string
        teacher_person?: string | null
        teacher_assistant_person?: string | null
      }
      existing?: boolean
    }>('/api/sunday-school/registers', {
      class: selectedClassId.value,
      service_date: serviceDate.value,
      teacher_person: teacherId.value || null,
      teacher_assistant_person: assistantId.value || null,
      combined_class: combinedClass.value,
      extended_into_devotional: extendedDevotional.value,
    })
    const id = res.data.id
    if (res.existing) {
      if (!teacherId.value) teacherId.value = res.data.teacher_person ?? ''
      if (!assistantId.value) assistantId.value = res.data.teacher_assistant_person ?? ''
      const nextTeacher = teacherId.value || null
      const nextAssistant = assistantId.value || null
      if (
        nextTeacher !== (res.data.teacher_person ?? null) ||
        nextAssistant !== (res.data.teacher_assistant_person ?? null)
      ) {
        await api.patch(`/api/sunday-school/registers/${id}`, {
          teacher_person: nextTeacher,
          teacher_assistant_person: nextAssistant,
          combined_class: combinedClass.value,
          extended_into_devotional: extendedDevotional.value,
        })
      }
      savedMessage.value = 'Opened the existing register for this Sunday.'
    }
    await loadSheet(id)
    sheetOpen.value = true
  } catch (cause) {
    setupError.value =
      cause instanceof Error ? cause.message : 'Could not open the attendance sheet'
  } finally {
    starting.value = false
  }
}

function markAll(value: boolean): void {
  if (!detail.value) return
  const next: Record<string, boolean> = {}
  for (const student of detail.value.students) next[student.id] = value
  presentMap.value = next
  savedMessage.value = ''
}

async function saveAttendance(): Promise<void> {
  if (!registerId.value) return
  saving.value = true
  actionError.value = ''
  savedMessage.value = ''
  try {
    const present = Object.entries(presentMap.value)
      .filter(([, checked]) => checked)
      .map(([personId]) => personId)
    if (detail.value) {
      await api.patch(`/api/sunday-school/registers/${registerId.value}`, {
        combined_class: combinedClass.value,
        extended_into_devotional: extendedDevotional.value,
      })
    }
    const res = await api.post<{
      data: { present_count: number; enrolled_count: number }
    }>(`/api/sunday-school/registers/${registerId.value}/attendance`, { present })
    savedMessage.value = `Attendance saved — ${res.data.present_count} of ${res.data.enrolled_count} present.`
    await loadSheet(registerId.value)
  } catch (cause) {
    actionError.value =
      cause instanceof Error ? cause.message : 'Could not save attendance'
  } finally {
    saving.value = false
  }
}

function goNextClass(): void {
  const next = nextClass.value
  resetForClass()
  savedMessage.value = ''
  if (next) {
    selectedClassId.value = next.id
  } else {
    selectedClassId.value = ''
    savedMessage.value = 'All classes reviewed — choose a class to start again.'
  }
}

function openAnotherClass(): void {
  resetForClass()
  savedMessage.value = ''
}
</script>

<template>
  <div>
    <PageHeader
      title="Sunday School attendance kiosk"
      description="Choose a class and Sunday, select the teacher of the day (Teacher, Minister or Pastor), mark each student present or absent, save, then move straight on to the next class."
    >
      <template #actions>
        <UButton
          to="/sunday-school"
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-lucide-arrow-left"
          label="Sunday School"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="worship" active="/sunday-school" />

    <UAlert
      v-if="classesError"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Could not load classes"
      :description="classesError.message"
    />

    <UCard v-if="!sheetOpen || loadingSheet">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="font-semibold">Choose class, date &amp; teacher</h2>
          <UBadge color="info" variant="subtle">No admin access required</UBadge>
        </div>
      </template>
      <UAlert
        v-if="setupError"
        class="mb-3"
        color="error"
        variant="subtle"
        title="Could not open the attendance sheet"
        :description="setupError"
      />
      <div class="grid gap-3 sm:grid-cols-2">
        <UFormField label="Class / date" class="sm:col-span-2">
          <div class="grid gap-3 sm:grid-cols-2">
            <EntitySelect
              v-model="selectedClassId"
              :items="classOptions"
              placeholder="Choose a class…"
              :loading="classesPending"
              class="w-full"
              aria-label="Choose class"
            />
            <UInput
              v-model="serviceDate"
              type="date"
              class="w-full"
              aria-label="Choose Sunday date"
            />
          </div>
        </UFormField>
        <UFormField label="Teacher of the day" class="sm:col-span-2">
          <EntitySelect
            v-model="teacherId"
            :items="teacherOptions"
            placeholder="Choose a Teacher, Minister or Pastor…"
            :loading="teachersPending"
            class="w-full"
            aria-label="Teacher of the day"
            empty-text="No Teacher/Minister/Pastor worker found for this class branch."
          />
        </UFormField>
        <UFormField label="Assistant teacher (optional)" class="sm:col-span-2">
          <EntitySelect
            v-model="assistantId"
            :items="teacherOptions"
            placeholder="Optional assistant (Teacher/Minister/Pastor)…"
            :loading="teachersPending"
            class="w-full"
            aria-label="Assistant teacher"
          />
        </UFormField>
        <div class="flex flex-wrap gap-4 sm:col-span-2">
          <UCheckbox
            v-model="combinedClass"
            label="Combined class (one teacher for combined classes)"
          />
          <UCheckbox
            v-model="extendedDevotional"
            label="Sunday School extended into Devotional Service"
          />
        </div>
      </div>
      <div
        v-if="selectedClass"
        class="mt-3 rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
      >
        <p class="font-medium">{{ selectedClass.class_name }}</p>
        <p class="text-xs text-gray-500 dark:text-gray-400">
          {{ selectedClass.branch_name || 'Area class' }} · {{ ageBand(selectedClass) }} ·
          {{ selectedClass.students_count ?? 0 }} enrolled
        </p>
      </div>
      <div class="mt-4 flex flex-wrap items-center justify-end gap-2">
        <UButton
          icon="i-lucide-clipboard-list"
          label="Open attendance sheet"
          :loading="starting || loadingSheet"
          :disabled="!selectedClassId || !serviceDate"
          @click="startSheet"
        />
      </div>
    </UCard>

    <UCard v-else-if="detail">
      <template #header>
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 class="font-semibold">
              {{ detail.class_name || 'Class' }} — {{ formatDate(detail.service_date) }}
            </h2>
            <p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
              Teacher of the day: {{ detail.teacher_name || 'Not set' }}
              <span v-if="detail.assistant_name">
                · Assistant: {{ detail.assistant_name }}
              </span>
            </p>
          </div>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-refresh-cw"
            label="Change class"
            @click="openAnotherClass"
          />
        </div>
      </template>

      <UAlert
        v-if="actionError"
        class="mb-3"
        color="error"
        variant="subtle"
        title="Could not save attendance"
        :description="actionError"
      />
      <UAlert
        v-if="savedMessage"
        class="mb-3"
        color="success"
        variant="subtle"
        :title="savedMessage"
      />

      <div class="mb-3 flex flex-wrap gap-4">
        <UCheckbox
          v-model="combinedClass"
          label="Combined class (one teacher for combined classes)"
        />
        <UCheckbox
          v-model="extendedDevotional"
          label="Extended into Devotional Service"
        />
      </div>
      <div class="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p class="text-sm tabular-nums text-gray-600 dark:text-gray-300">
          {{ checkedCount }} of {{ detail.enrolled_count }} marked present
        </p>
        <div class="flex flex-wrap gap-2">
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            label="Mark all present"
            :disabled="detail.students.length === 0"
            @click="markAll(true)"
          />
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            label="Clear all"
            :disabled="detail.students.length === 0"
            @click="markAll(false)"
          />
        </div>
      </div>

      <p v-if="detail.students.length === 0" class="py-4 text-sm text-gray-500">
        No students are enrolled in this class yet. Ask an admin to enrol students on the
        class page first.
      </p>
      <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
        <li
          v-for="student in detail.students"
          :key="student.id"
          class="flex items-center justify-between gap-3 py-2"
        >
          <label class="flex min-w-0 flex-1 items-center gap-3">
            <UCheckbox
              v-model="presentMap[student.id]"
              :aria-label="`Mark ${student.display_name} present`"
            />
            <span class="min-w-0">
              <span class="block font-medium text-gray-900 dark:text-white">
                {{ student.display_name }}
              </span>
              <span class="text-xs text-gray-500 dark:text-gray-400">
                {{ student.age != null ? `Age ${student.age}` : 'Age unknown' }}
                <span v-if="student.gender"> · {{ student.gender }}</span>
                <span v-if="student.branch_name"> · {{ student.branch_name }}</span>
              </span>
            </span>
          </label>
          <UBadge
            :color="presentMap[student.id] ? 'success' : 'neutral'"
            variant="subtle"
          >
            {{ presentMap[student.id] ? 'Present' : 'Absent' }}
          </UBadge>
        </li>
      </ul>

      <div class="mt-4 flex flex-wrap items-center justify-end gap-2">
        <UButton
          icon="i-lucide-save"
          label="Save attendance"
          :loading="saving"
          :disabled="detail.students.length === 0"
          @click="saveAttendance"
        />
        <UButton
          color="primary"
          variant="soft"
          icon="i-lucide-arrow-right"
          :label="
            nextClass ? `Next class: ${nextClass.class_name}` : 'Back to class list'
          "
          @click="goNextClass"
        />
      </div>
    </UCard>
  </div>
</template>
