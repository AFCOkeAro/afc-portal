<script setup lang="ts">
import {
  COLLECTIONS,
  ELEMENTARY_MAX_AGE,
  resolveSundaySchoolAgeBand,
  sundaySchoolAgeBandLabel,
} from '@afc/shared'
import type { Paginated } from '~/types/portal'
import type { SundaySchoolClassDetail } from '~/server/api/sunday-school/[id].get'

interface PoolPerson {
  id: string
  first_name: string
  last_name: string
  preferred_name: string | null
  display_name: string
  gender: string | null
  age: number | null
  branch: string | null
  branch_name: string | null
  membership_status: string | null
  status: string | null
  guardian: string | null
}

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const id = String(route.params.id)
const permissions = usePermissions()
const canLinkGuardian = computed(
  () =>
    permissions.can(COLLECTIONS.people, 'update') &&
    permissions.can(COLLECTIONS.sundaySchoolClasses, 'update'),
)
const showParent = ref(false)
const parentStudent = ref<{
  id: string
  display_name: string
  guardian: string | null
} | null>(null)
const parentPick = ref('')
const linkingParent = ref(false)
const parentError = ref('')
const canEditStudentCare = computed(() =>
  permissions.can(COLLECTIONS.sundaySchoolClasses, 'update'),
)
const AWAY_LABELS: Record<string, string> = {
  in_school: 'In school',
  travelling: 'Travelling',
  sick: 'Sick',
  other: 'Other',
}
const AWAY_KEYS = ['in_school', 'travelling', 'sick', 'other']
const showStudentCare = ref(false)
const careStudent = ref<{
  id: string
  display_name: string
  notes: string | null
  away_status: string | null
  away_note: string | null
} | null>(null)
const careForm = ref({
  notes: '',
  away_status: '',
  away_note: '',
})
const careSaving = ref(false)
const careError = ref('')
function openStudentCare(student: {
  id: string
  display_name: string
  notes: string | null
  away_status: string | null
  away_note: string | null
}): void {
  careStudent.value = student
  careForm.value = {
    notes: student.notes ?? '',
    away_status: student.away_status ?? '',
    away_note: student.away_note ?? '',
  }
  careError.value = ''
  showStudentCare.value = true
}
async function saveStudentCare(): Promise<void> {
  if (!careStudent.value) return
  careSaving.value = true
  careError.value = ''
  try {
    await api.patch(`/api/sunday-school/${id}/student`, {
      person: careStudent.value.id,
      notes: careForm.value.notes.trim() || null,
      away_status: careForm.value.away_status || null,
      away_note: careForm.value.away_status
        ? careForm.value.away_note.trim() || null
        : null,
    })
    showStudentCare.value = false
    await refresh()
  } catch (cause) {
    careError.value =
      cause instanceof Error ? cause.message : 'Could not save the student note'
  } finally {
    careSaving.value = false
  }
}
const awayGroups = computed(() => {
  const rows = enrolledRows.value
  return AWAY_KEYS.map((key) => ({
    key,
    label: AWAY_LABELS[key] ?? key,
    students: rows.filter(
      (student: SundaySchoolClassDetail['enrolled'][number]) =>
        student.away_status === key,
    ),
  })).filter((group) => group.students.length > 0)
})
const {
  personOptions: parentPersonOptions,
  personPending: parentPersonPending,
  onPersonSearch: onParentSearch,
} = usePersonSearch()
function openParent(student: {
  id: string
  display_name: string
  guardian: string | null
}): void {
  parentStudent.value = student
  parentPick.value = student.guardian ?? ''
  parentError.value = ''
  showParent.value = true
}
async function linkParent(): Promise<void> {
  if (!parentStudent.value || !parentPick.value) return
  linkingParent.value = true
  parentError.value = ''
  try {
    await api.post(`/api/sunday-school/${id}/guardian`, {
      person: parentStudent.value.id,
      guardian: parentPick.value,
    })
    showParent.value = false
    await refresh()
  } catch (cause) {
    parentError.value =
      cause instanceof Error ? cause.message : 'Could not link that parent'
  } finally {
    linkingParent.value = false
  }
}

/**
 * Sunday School class page (AFC-870, ChurchCRM English-Adult shape).
 *
 * - Stat cards come from the class row (Enrolled = students_count).
 * - Enrolled students come from the class detail (join table, 0151) and are
 *   shown by display name, never by raw person id.
 * - Eligible pool comes from GET /api/sunday-school/:id/pool: active branch
 *   members matching the class age band and gender, excluding anyone
 *   already enrolled in any class. Unenrolling puts them back in the pool.
 * - Events rail = recent sunday_school attendance sessions for the
 *   class branch (existing helper, read-only).
 * - Birthdays rail = month/day and name only (no DOB, year, or age leaves
 *   the server — see the route comment).
 */
const {
  data: classRow,
  pending,
  error,
  refresh,
} = await useAsyncData(`sunday-school-${id}`, () =>
  api.get<SundaySchoolClassDetail>(`/api/sunday-school/${id}`),
)

const studentSearch = ref('')
const studentPage = ref(1)
const studentLimit = 50

let studentTimer: ReturnType<typeof setTimeout> | undefined
const studentSearchInput = ref('')
watch(studentSearchInput, (value: string) => {
  clearTimeout(studentTimer)
  studentTimer = setTimeout(() => {
    studentSearch.value = value.trim()
    studentPage.value = 1
  }, 300)
})

const studentQuery = computed(() => ({
  page: studentPage.value,
  limit: studentLimit,
  ...(studentSearch.value ? { search: studentSearch.value } : {}),
}))

const {
  data: students,
  pending: studentsPending,
  refresh: refreshStudents,
} = await useAsyncData(
  `sunday-school-${id}-students`,
  () =>
    classRow.value
      ? api.get<Paginated<PoolPerson>>(`/api/sunday-school/${id}/pool`, {
          query: studentQuery.value,
        })
      : Promise.resolve(null),
  { watch: [studentQuery, classRow] },
)

/** Enrolled students come from the class detail (join table, 0151). */
const enrolledRows = computed(() => classRow.value?.enrolled ?? [])
const enrolledIds = computed(
  () =>
    new Set(
      enrolledRows.value.map(
        (row: SundaySchoolClassDetail['enrolled'][number]) => row.id,
      ),
    ),
)

const studentRows = computed(() => students.value?.data ?? [])

/** Server already filters age/gender/enrolment; keep a client guard for races. */
const poolRows = computed(() =>
  studentRows.value.filter((person: PoolPerson) => {
    if (enrolledIds.value.has(person.id)) return false
    return enrolBlockReason(person) === null
  }),
)

const actionBusy = ref('')
const actionError = ref('')

function enrolBlockReason(person: PoolPerson): string | null {
  const cls = classRow.value
  if (!cls) return null
  const band = resolveSundaySchoolAgeBand({
    level: cls.level ?? null,
    age_min: cls.age_min,
    age_max: cls.age_max,
  })
  const ageMin = band.age_min ?? null
  const ageMax = band.age_max ?? null
  if (ageMin != null || ageMax != null) {
    if (person.age == null) return 'No date of birth — enrolment is strictly by age'
    if (ageMin != null && person.age < ageMin)
      return `Age ${person.age} is below ${ageMin}`
    if (ageMax != null && person.age > ageMax)
      return `Age ${person.age} is above ${ageMax}`
  }
  if (cls.gender && cls.gender !== 'all' && person.gender !== cls.gender) {
    return `This is a ${cls.gender} class`
  }
  return null
}

async function enrolPerson(personId: string): Promise<void> {
  actionBusy.value = personId
  actionError.value = ''
  try {
    const person =
      studentRows.value.find((row: PoolPerson) => row.id === personId) ?? null
    await api.post(`/api/sunday-school/${id}/enrol`, { person: personId })
    // Update the already-rendered class and pool locally so enrolment never
    // reloads the page or flashes a loading state.
    if (classRow.value && !classRow.value.enrolled.some((row) => row.id === personId)) {
      const enrolledRow = person
        ? {
            id: person.id,
            display_name: personName(person),
            age: person.age,
            gender: person.gender,
            branch_name: person.branch_name,
            guardian: person.guardian,
            guardian_name: null,
            guardian_phone: null,
            has_parent_in_church: false,
            notes: null,
            away_status: null,
            away_note: null,
          }
        : {
            id: personId,
            display_name: personId,
            age: null,
            gender: null,
            branch_name: null,
            guardian: null,
            guardian_name: null,
            guardian_phone: null,
            has_parent_in_church: false,
            notes: null,
            away_status: null,
            away_note: null,
          }
      classRow.value = {
        ...classRow.value,
        enrolled: [...classRow.value.enrolled, enrolledRow],
        students_count: (classRow.value.students_count ?? 0) + 1,
      }
    }
    if (students.value) {
      const nextRows = (students.value.data ?? []).filter(
        (row: PoolPerson) => row.id !== personId,
      )
      students.value = {
        ...students.value,
        data: nextRows,
        meta: {
          ...students.value.meta,
          total: Math.max(0, (students.value.meta?.total ?? nextRows.length) - 1),
        },
      }
    }
  } catch (error) {
    actionError.value = (error as Error).message
  } finally {
    actionBusy.value = ''
  }
}

async function unenrolPerson(personId: string): Promise<void> {
  actionBusy.value = personId
  actionError.value = ''
  try {
    await api.post(`/api/sunday-school/${id}/unenrol`, { person: personId })
    if (classRow.value) {
      classRow.value = {
        ...classRow.value,
        enrolled: classRow.value.enrolled.filter((row) => row.id !== personId),
        students_count: Math.max(0, (classRow.value.students_count ?? 1) - 1),
      }
    }
    void refreshStudents()
  } catch (error) {
    actionError.value = (error as Error).message
  } finally {
    actionBusy.value = ''
  }
}

/** Past weekly registers for this class. */
const { data: registersData } = await useAsyncData(`sunday-school-${id}-registers`, () =>
  api.get<{
    data: Array<{
      id: string
      service_date: string
      teacher_name: string | null
      present_count: number
    }>
  }>('/api/sunday-school/registers', { query: { class: id, limit: 20 } }),
)
const classRegisters = computed(() => registersData.value?.data ?? [])

/** Edit form (placement immutable; band/level/language editable). */
const editLoaded = ref(false)
const editForm = ref({
  class_name: '',
  level: 'elementary',
  age_min: '',
  age_max: '',
  language: 'english',
  gender: 'all',
  status: 'active',
})
watch(classRow, (value: SundaySchoolClassDetail | null) => {
  if (value && !editLoaded.value) {
    editLoaded.value = true
    editForm.value = {
      class_name: value.class_name,
      level: value.level ?? 'elementary',
      age_min: value.age_min != null ? String(value.age_min) : '',
      age_max: value.age_max != null ? String(value.age_max) : '',
      language: value.language ?? 'english',
      gender: value.gender ?? 'all',
      status: value.status ?? 'active',
    }
  }
})
function applyEditLevel(level: string): void {
  editForm.value.level = level
  if (level === 'junior') {
    editForm.value.age_min = '13'
    editForm.value.age_max = '17'
  } else if (level === 'senior') {
    editForm.value.age_min = '18'
    editForm.value.age_max = ''
  } else {
    editForm.value.age_min = '2'
    editForm.value.age_max = String(ELEMENTARY_MAX_AGE)
  }
}
const levelOptions = [
  { label: 'Elementary (2–13)', value: 'elementary' },
  { label: 'Junior (fixed 13–17)', value: 'junior' },
  { label: 'Senior (fixed 18+)', value: 'senior' },
]
const languageOptions = [
  { label: 'English', value: 'english' },
  { label: 'Yoruba', value: 'yoruba' },
  { label: 'Igbo', value: 'igbo' },
  { label: 'Sign Language', value: 'sign_language' },
  { label: 'Other', value: 'other' },
]
const genderOptions = [
  { label: 'All', value: 'all' },
  { label: 'Male only', value: 'male' },
  { label: 'Female only', value: 'female' },
]
const savingClass = ref(false)
const editError = ref('')
const showEditClass = ref(false)

function loadEditForm(): void {
  const value = classRow.value
  if (!value) return
  editLoaded.value = true
  editForm.value = {
    class_name: value.class_name,
    level: value.level ?? 'elementary',
    age_min: value.age_min != null ? String(value.age_min) : '',
    age_max: value.age_max != null ? String(value.age_max) : '',
    language: value.language ?? 'english',
    gender: value.gender ?? 'all',
    status: value.status ?? 'active',
  }
}

function openEditClass(): void {
  loadEditForm()
  editError.value = ''
  showEditClass.value = true
}
async function saveClass(): Promise<void> {
  savingClass.value = true
  editError.value = ''
  try {
    const num = (v: string) => (v.trim() === '' ? null : Number(v))
    const band = resolveSundaySchoolAgeBand({
      level: editForm.value.level || null,
      age_min: num(editForm.value.age_min),
      age_max: num(editForm.value.age_max),
    })
    await api.patch(`/api/sunday-school/${id}`, {
      class_name: editForm.value.class_name.trim(),
      level: editForm.value.level || null,
      age_min: band.age_min ?? null,
      age_max: band.age_max ?? null,
      language: editForm.value.language || null,
      gender: editForm.value.gender,
      status: editForm.value.status,
    })
    await refresh()
    showEditClass.value = false
  } catch (error) {
    editError.value = (error as Error).message
  } finally {
    savingClass.value = false
  }
}
const studentTotal = computed(() => students.value?.meta.total ?? 0)
const studentPageCount = computed(() =>
  Math.max(1, Math.ceil(studentTotal.value / studentLimit)),
)
watch(studentPageCount, (count: number) => {
  if (studentPage.value > count) studentPage.value = count
})

const MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]
const attendanceTrend = computed<SundaySchoolClassDetail['attendanceHistory']>(() =>
  [...(classRow.value?.attendanceHistory ?? [])].reverse(),
)
const trendLabels = computed(() =>
  attendanceTrend.value.map((row: SundaySchoolClassDetail['attendanceHistory'][number]) =>
    formatShortDate(row.service_date),
  ),
)
const trendSeries = computed(() => [
  {
    label: 'Present',
    values: attendanceTrend.value.map(
      (row: SundaySchoolClassDetail['attendanceHistory'][number]) =>
        Number(row.present_count ?? 0),
    ),
    accent: 'blue' as const,
  },
  {
    label: 'Enrolled',
    values: attendanceTrend.value.map(
      (row: SundaySchoolClassDetail['attendanceHistory'][number]) =>
        Number(row.total_count ?? 0),
    ),
    accent: 'slate' as const,
    dashed: true,
  },
])

function formatShortDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function formatMonthDay(month: number, day: number): string {
  return `${day} ${MONTHS[month - 1] ?? month}`
}

function personName(row: PoolPerson): string {
  return (
    row.display_name ||
    row.preferred_name ||
    [row.first_name, row.last_name].filter(Boolean).join(' ') ||
    row.id
  )
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}
</script>

<template>
  <div>
    <PageHeader
      :title="classRow?.class_name || 'Sunday School class'"
      description="Scoped class: stats, enrolled students, attendance trend over time, birthdays/anniversaries and recent Sunday School sessions."
    >
      <template #actions>
        <UButton
          to="/sunday-school"
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-lucide-arrow-left"
          label="All classes"
        />
        <PermissionGate :collection="COLLECTIONS.sundaySchoolClasses" action="update">
          <UButton
            color="neutral"
            variant="outline"
            size="sm"
            icon="i-lucide-pencil"
            label="Edit class"
            @click="openEditClass"
          />
        </PermissionGate>
        <UButton
          color="neutral"
          variant="ghost"
          size="sm"
          label="Refresh"
          icon="i-lucide-refresh-cw"
          @click="refresh()"
        />
      </template>
    </PageHeader>

    <PermissionGate :collection="COLLECTIONS.sundaySchoolClasses" action="read">
      <UAlert
        v-if="error"
        class="mb-4"
        color="error"
        variant="subtle"
        title="Could not load this class"
        :description="error.message"
      />

      <div v-else-if="pending" class="flex justify-center py-10">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <div v-else-if="classRow" class="grid gap-4 lg:grid-cols-3">
        <div class="space-y-4 lg:col-span-2">
          <UCard>
            <template #header>
              <h2 class="font-semibold">Class dashboard</h2>
            </template>
            <dl class="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
              <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
                <dt class="text-xs text-gray-500 dark:text-gray-400">Total class</dt>
                <dd class="text-xl font-semibold tabular-nums">
                  {{ classRow.enrolled.length }}
                </dd>
              </div>
              <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
                <dt class="text-xs text-gray-500 dark:text-gray-400">Total teachers</dt>
                <dd class="text-xl font-semibold tabular-nums">
                  {{ classRow.total_teachers_year ?? 0 }}
                </dd>
              </div>
              <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
                <dt class="text-xs text-gray-500 dark:text-gray-400">
                  Classes held in {{ classRow.current_year ?? new Date().getFullYear() }}
                </dt>
                <dd class="text-xl font-semibold tabular-nums">
                  {{ classRow.classes_held_year ?? 0 }}
                </dd>
              </div>
              <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
                <dt class="text-xs text-gray-500 dark:text-gray-400">Section</dt>
                <dd class="text-sm font-semibold capitalize">
                  {{ classRow.level || '—' }}
                </dd>
              </div>
            </dl>
            <p class="mt-2 text-xs text-gray-500 dark:text-gray-400">
              {{ classRow.branch_name || 'Area class' }} · status
              {{ classRow.status }}
            </p>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Students</h2>
            </template>
            <p class="mb-3 text-xs text-gray-500 dark:text-gray-400">
              Enrolled students below; search the eligible branch pool to enrol more.
              Enrolment is strictly by age{{
                sundaySchoolAgeBandLabel({
                  level: classRow.level,
                  age_min: classRow.age_min,
                  age_max: classRow.age_max,
                })
                  ? ` (${sundaySchoolAgeBandLabel({
                      level: classRow.level,
                      age_min: classRow.age_min,
                      age_max: classRow.age_max,
                    })})`
                  : ''
              }}<template
                v-if="classRow.gender === 'male' || classRow.gender === 'female'"
              >
                and audience ({{
                  classRow.gender === 'female' ? 'females' : 'males'
                }}
                only)</template
              >. Students enrolled in any class are hidden from the pool until unenrolled.
            </p>
            <UAlert
              v-if="actionError"
              class="mb-3"
              color="error"
              variant="subtle"
              title="Could not update enrolment"
              :description="actionError"
            />
            <ul
              v-if="enrolledRows.length > 0"
              class="mb-4 divide-y divide-gray-100 text-sm dark:divide-gray-800"
            >
              <li
                v-for="student in enrolledRows"
                :key="student.id"
                class="flex items-center justify-between gap-3 py-2"
              >
                <div class="min-w-0">
                  <NuxtLink
                    :to="`/people/${student.id}`"
                    class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                  >
                    {{ student.display_name }}
                  </NuxtLink>
                  <p
                    class="mt-0.5 flex flex-wrap items-center gap-1 text-xs text-gray-500 dark:text-gray-400"
                  >
                    <UBadge
                      v-if="student.away_status"
                      color="warning"
                      variant="subtle"
                      size="xs"
                    >
                      Temporary away ·
                      {{ AWAY_LABELS[student.away_status] ?? student.away_status }}
                    </UBadge>
                    <span v-if="student.away_note">{{ student.away_note }}</span>
                    <span v-if="student.notes" class="italic"
                      >Note: {{ student.notes }}</span
                    >
                  </p>
                  <p
                    v-if="classRow.level === 'elementary'"
                    class="mt-0.5 text-xs text-gray-500 dark:text-gray-400"
                  >
                    <template v-if="student.guardian_name">
                      Parent: {{ student.guardian_name }}
                      <span v-if="student.guardian_phone"
                        >· {{ student.guardian_phone }}</span
                      >
                      <UBadge
                        v-if="!student.has_parent_in_church"
                        color="warning"
                        variant="subtle"
                        class="ml-1"
                      >
                        No parent attending church
                      </UBadge>
                    </template>
                    <UBadge v-else color="warning" variant="subtle">
                      No parent linked
                    </UBadge>
                  </p>
                </div>
                <span
                  class="flex shrink-0 items-center gap-2 text-xs text-gray-500 dark:text-gray-400"
                >
                  {{ student.age != null ? `Age ${student.age}` : '' }}
                  <UButton
                    v-if="canEditStudentCare"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    label="Note / away"
                    @click="openStudentCare(student)"
                  />
                  <UButton
                    v-if="classRow.level === 'elementary' && canLinkGuardian"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    label="Link parent"
                    @click="openParent(student)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    label="Unenrol"
                    :loading="actionBusy === student.id"
                    @click="unenrolPerson(student.id)"
                  />
                </span>
              </li>
            </ul>
            <p class="mb-3 text-xs text-gray-500 dark:text-gray-400">
              Branch pool — {{ studentTotal }} eligible people{{
                classRow.branch_name ? ` at ${classRow.branch_name}` : ''
              }}
              not already enrolled in any class. Unenrol a student above to return them to
              the pool.
            </p>
            <UInput
              v-model="studentSearchInput"
              icon="i-lucide-search"
              placeholder="Search students"
              aria-label="Search students"
              class="mb-3"
            />
            <div
              v-if="studentsPending"
              role="status"
              aria-live="polite"
              aria-label="Loading"
              class="flex justify-center py-6"
            >
              <UIcon
                name="i-lucide-loader-circle"
                class="size-5 animate-spin text-gray-400"
              />
            </div>
            <ul
              v-else-if="studentRows.length > 0"
              class="divide-y divide-gray-100 text-sm dark:divide-gray-800"
            >
              <li
                v-for="student in poolRows"
                :key="student.id"
                class="flex items-center justify-between gap-3 py-2"
              >
                <NuxtLink
                  :to="`/people/${student.id}`"
                  class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                >
                  {{ personName(student) }}
                </NuxtLink>
                <span class="flex items-center gap-2">
                  <span class="text-xs text-gray-500 dark:text-gray-400">
                    {{ student.membership_status || student.status || '' }}
                    <span
                      v-if="enrolBlockReason(student)"
                      class="block text-red-600 dark:text-red-400"
                    >
                      {{ enrolBlockReason(student) }}
                    </span>
                  </span>
                  <UButton
                    size="xs"
                    label="Enrol"
                    :loading="actionBusy === student.id"
                    :disabled="enrolBlockReason(student) !== null"
                    @click="enrolPerson(student.id)"
                  />
                </span>
              </li>
            </ul>
            <p v-else class="text-sm text-gray-500">
              No eligible people in this branch for this class. Unenrol a student above to
              return them to the pool.
            </p>
            <div
              v-if="studentTotal > studentLimit"
              class="mt-3 flex items-center justify-between text-sm"
            >
              <p class="text-gray-500 dark:text-gray-400">
                Page {{ studentPage }} of {{ studentPageCount }} · {{ studentTotal }}
                eligible
              </p>
              <div class="flex gap-2">
                <UButton
                  color="neutral"
                  variant="outline"
                  size="xs"
                  label="Previous"
                  :disabled="studentPage <= 1"
                  @click="studentPage -= 1"
                />
                <UButton
                  color="neutral"
                  variant="outline"
                  size="xs"
                  label="Next"
                  :disabled="studentPage >= studentPageCount"
                  @click="studentPage += 1"
                />
              </div>
            </div>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Temporary away</h2>
            </template>
            <p class="mb-3 text-xs text-gray-500 dark:text-gray-400">
              Students marked temporarily away (in school, travelling, sick or other) are
              listed by category and excluded from ordinary absences.
            </p>
            <div v-if="awayGroups.length > 0" class="grid gap-3 sm:grid-cols-2">
              <div
                v-for="group in awayGroups"
                :key="group.key"
                class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
              >
                <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  {{ group.label }} ({{ group.students.length }})
                </h3>
                <ul class="mt-2 space-y-1 text-sm">
                  <li
                    v-for="student in group.students"
                    :key="`${group.key}-${student.id}`"
                    class="flex flex-wrap items-center justify-between gap-1"
                  >
                    <NuxtLink
                      :to="`/people/${student.id}`"
                      class="font-medium text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                    >
                      {{ student.display_name }}
                    </NuxtLink>
                    <span v-if="student.away_note" class="text-xs text-gray-500">
                      {{ student.away_note }}
                    </span>
                  </li>
                </ul>
              </div>
            </div>
            <p v-else class="text-sm text-gray-500">No students are temporarily away.</p>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Attendance trend &amp; history</h2>
            </template>
            <div v-if="attendanceTrend.length > 0" class="mb-5">
              <h3
                class="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500"
              >
                Attendance over time — present vs enrolled
              </h3>
              <TrendChart :labels="trendLabels" :series="trendSeries" :height="190" />
            </div>
            <p
              v-if="(classRow.attendanceHistory ?? []).length === 0"
              class="text-sm text-gray-500"
            >
              No Sunday School registers in {{ classRow.current_year }} yet.
            </p>
            <div v-else class="overflow-x-auto">
              <table v-table-standard class="min-w-full text-left text-sm">
                <thead>
                  <tr class="text-xs uppercase tracking-wide text-gray-500">
                    <th class="px-2 py-1.5 font-medium">Date</th>
                    <th class="px-2 py-1.5 font-medium">Teacher</th>
                    <th class="px-2 py-1.5 font-medium">Assistant</th>
                    <th class="px-2 py-1.5 font-medium">Present</th>
                    <th class="px-2 py-1.5 font-medium">Away</th>
                    <th class="px-2 py-1.5 font-medium">Absent</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr v-for="row in classRow.attendanceHistory ?? []" :key="row.id">
                    <td class="px-2 py-2">
                      <NuxtLink
                        :to="`/sunday-school/registers/${row.id}`"
                        class="text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                      >
                        {{ formatDate(row.service_date) }}
                      </NuxtLink>
                    </td>
                    <td class="px-2 py-2">{{ row.teacher_name || '—' }}</td>
                    <td class="px-2 py-2">{{ row.assistant_name || '—' }}</td>
                    <td class="px-2 py-2 tabular-nums">{{ row.present_count }}</td>
                    <td class="px-2 py-2 tabular-nums">{{ row.away_count ?? 0 }}</td>
                    <td class="px-2 py-2 tabular-nums">{{ row.absent_count }}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Birthdays &amp; anniversaries</h2>
            </template>
            <p class="mb-3 text-xs text-gray-500 dark:text-gray-400">
              Enrolled class members, sorted by day and month. Only the day and month are
              shown — never birth year or age.
            </p>
            <div class="grid gap-4 sm:grid-cols-2">
              <div>
                <h3
                  class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500"
                >
                  Birthdays ({{ classRow.birthdays?.length ?? 0 }})
                </h3>
                <ul
                  v-if="(classRow.birthdays ?? []).length > 0"
                  class="divide-y divide-gray-100 text-sm dark:divide-gray-800"
                >
                  <li
                    v-for="item in classRow.birthdays"
                    :key="`birthday-${item.id}`"
                    class="flex items-center justify-between gap-2 py-1.5"
                  >
                    <NuxtLink
                      :to="`/people/${item.id}`"
                      class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                    >
                      {{ item.name }}
                    </NuxtLink>
                    <span class="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                      {{ formatMonthDay(item.month, item.day) }}
                    </span>
                  </li>
                </ul>
                <p v-else class="text-sm text-gray-500">No birthdays on record.</p>
              </div>
              <div>
                <h3
                  class="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500"
                >
                  Anniversaries ({{ classRow.anniversaries?.length ?? 0 }})
                </h3>
                <ul
                  v-if="(classRow.anniversaries ?? []).length > 0"
                  class="divide-y divide-gray-100 text-sm dark:divide-gray-800"
                >
                  <li
                    v-for="item in classRow.anniversaries"
                    :key="`anniversary-${item.id}`"
                    class="flex items-center justify-between gap-2 py-1.5"
                  >
                    <NuxtLink
                      :to="`/people/${item.id}`"
                      class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                    >
                      {{ item.name }}
                    </NuxtLink>
                    <span class="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                      {{ formatMonthDay(item.month, item.day) }}
                    </span>
                  </li>
                </ul>
                <p v-else class="text-sm text-gray-500">No anniversaries on record.</p>
              </div>
            </div>
          </UCard>
        </div>

        <div class="space-y-4">
          <UCard>
            <template #header>
              <h2 class="font-semibold">About</h2>
            </template>
            <dl class="space-y-2 text-sm">
              <div>
                <dt class="text-gray-500">Class</dt>
                <dd class="font-medium">{{ classRow.class_name }}</dd>
              </div>
              <div>
                <dt class="text-gray-500">Branch</dt>
                <dd>{{ classRow.branch_name || 'Area class' }}</dd>
              </div>
              <div>
                <dt class="text-gray-500">Teacher</dt>
                <dd>{{ classRow.teacher_name || '—' }}</dd>
              </div>
            </dl>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Properties</h2>
            </template>
            <dl class="space-y-2 text-sm">
              <div>
                <dt class="text-gray-500">Status</dt>
                <dd class="capitalize">{{ classRow.status }}</dd>
              </div>
              <div>
                <dt class="text-gray-500">Enrolled</dt>
                <dd class="tabular-nums">{{ classRow.students_count ?? '—' }}</dd>
              </div>
              <div>
                <dt class="text-gray-500">Section</dt>
                <dd class="capitalize">{{ classRow.level || '—' }}</dd>
              </div>
              <div>
                <dt class="text-gray-500">Age band</dt>
                <dd class="tabular-nums">
                  {{
                    sundaySchoolAgeBandLabel({
                      level: classRow.level,
                      age_min: classRow.age_min,
                      age_max: classRow.age_max,
                    }) ?? 'All ages (no strict band)'
                  }}
                </dd>
              </div>
              <div>
                <dt class="text-gray-500">Language</dt>
                <dd class="capitalize">{{ classRow.language || '—' }}</dd>
              </div>
              <div>
                <dt class="text-gray-500">Audience</dt>
                <dd class="capitalize">{{ classRow.gender || 'all' }}</dd>
              </div>
            </dl>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Sunday registers</h2>
            </template>
            <ul v-if="classRegisters.length > 0" class="space-y-2 text-sm">
              <li v-for="reg in classRegisters" :key="reg.id">
                <NuxtLink
                  :to="`/sunday-school/registers/${reg.id}`"
                  class="text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                >
                  {{ formatDate(reg.service_date) }}
                </NuxtLink>
                <span class="text-gray-500 dark:text-gray-400">
                  · {{ reg.teacher_name || 'No teacher mapped' }} ·
                  {{ reg.present_count }} present
                </span>
              </li>
            </ul>
            <p v-else class="text-sm text-gray-500">
              No registers yet — open one from the
              <NuxtLink to="/sunday-school" class="underline"
                >Sunday School page</NuxtLink
              >
              by picking the Sunday and mapping the teacher.
            </p>
          </UCard>

          <UCard>
            <template #header>
              <div class="flex items-center justify-between">
                <h2 class="font-semibold">Events</h2>
                <UButton
                  to="/attendance?session_type=sunday_school"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  label="Sessions"
                />
              </div>
            </template>
            <ul v-if="classRow.sessions.length > 0" class="space-y-2 text-sm">
              <li v-for="session in classRow.sessions" :key="session.id">
                <NuxtLink
                  :to="`/attendance/${session.id}`"
                  class="flex items-center justify-between gap-3"
                >
                  <span>{{
                    session.session_name || formatDate(session.session_date)
                  }}</span>
                  <span class="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                    {{ session.total ?? '—' }}
                  </span>
                </NuxtLink>
                <p class="text-xs text-gray-500 dark:text-gray-400">
                  {{ formatDate(session.session_date) }}
                </p>
              </li>
            </ul>
            <p v-else class="text-sm text-gray-500">
              No recent Sunday School sessions for this branch.
            </p>
          </UCard>
        </div>
      </div>

      <UModal
        v-model:open="showEditClass"
        title="Edit class"
        description="Placement (branch/zone/area) is immutable here; name, section, age band, language, audience and status are editable."
        :dismissible="false"
      >
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Class name">
              <UInput
                v-model="editForm.class_name"
                class="w-full"
                aria-label="Class name"
              />
            </UFormField>
            <UFormField label="Section">
              <USelect
                :model-value="editForm.level"
                :items="levelOptions"
                class="w-full"
                aria-label="Class section"
                @update:model-value="(value: unknown) => applyEditLevel(String(value))"
              />
            </UFormField>
            <template v-if="editForm.level === 'elementary'">
              <UFormField label="Age from">
                <UInput
                  v-model="editForm.age_min"
                  type="number"
                  min="0"
                  :max="ELEMENTARY_MAX_AGE"
                  class="w-full"
                  aria-label="Minimum age"
                />
              </UFormField>
              <UFormField label="Age to (max 13)">
                <UInput
                  v-model="editForm.age_max"
                  type="number"
                  min="0"
                  :max="ELEMENTARY_MAX_AGE"
                  class="w-full"
                  aria-label="Maximum age"
                />
              </UFormField>
            </template>
            <p
              v-else
              class="sm:col-span-2 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:bg-gray-950 dark:text-gray-300"
            >
              {{
                editForm.level === 'junior'
                  ? 'Junior classes are fixed at ages 13–17.'
                  : 'Senior classes are fixed at ages 18 and above.'
              }}
            </p>
            <UFormField label="Language">
              <USelect
                v-model="editForm.language"
                :items="languageOptions"
                class="w-full"
                aria-label="Teaching language"
              />
            </UFormField>
            <UFormField label="Audience">
              <USelect
                v-model="editForm.gender"
                :items="genderOptions"
                class="w-full"
                aria-label="Class audience"
              />
            </UFormField>
            <UFormField label="Status">
              <USelect
                v-model="editForm.status"
                :items="[
                  { label: 'Active', value: 'active' },
                  { label: 'Inactive', value: 'inactive' },
                ]"
                class="w-full"
                aria-label="Class status"
              />
            </UFormField>
          </div>
          <UAlert
            v-if="editError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not save the class"
            :description="editError"
          />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showEditClass = false"
            />
            <UButton
              label="Save class"
              icon="i-lucide-save"
              :loading="savingClass"
              :disabled="!editLoaded"
              @click="saveClass"
            />
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="showStudentCare"
        :title="`Note / temporary away — ${careStudent?.display_name ?? 'Student'}`"
        :dismissible="false"
      >
        <template #body>
          <UAlert
            v-if="careError"
            class="mb-3"
            color="error"
            variant="subtle"
            title="Could not save the student note"
            :description="careError"
          />
          <div class="space-y-3">
            <UFormField label="Temporary away category">
              <USelect
                v-model="careForm.away_status"
                :items="[
                  { label: 'Not away (active)', value: '' },
                  { label: 'In school', value: 'in_school' },
                  { label: 'Travelling', value: 'travelling' },
                  { label: 'Sick', value: 'sick' },
                  { label: 'Other', value: 'other' },
                ]"
                class="w-full"
              />
            </UFormField>
            <UFormField v-if="careForm.away_status" label="Away note (optional)">
              <UInput v-model="careForm.away_note" class="w-full" />
            </UFormField>
            <UFormField label="Student note">
              <UTextarea v-model="careForm.notes" :rows="3" class="w-full" />
            </UFormField>
            <p class="text-xs text-gray-500">
              Temporarily-away students are listed by category on the class page and do
              not count as ordinary absent in registers.
            </p>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showStudentCare = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save student"
              :loading="careSaving"
              @click="saveStudentCare"
            />
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="showParent"
        :title="`Link parent — ${parentStudent?.display_name ?? 'Student'}`"
        :dismissible="false"
      >
        <template #body>
          <UAlert
            v-if="parentError"
            class="mb-3"
            color="error"
            variant="subtle"
            title="Could not link parent"
            :description="parentError"
          />
          <UFormField label="Parent / guardian (person)">
            <EntitySelect
              v-model="parentPick"
              :items="parentPersonOptions"
              server-search
              :loading="parentPersonPending"
              placeholder="Type a name to search…"
              class="w-full"
              @update:search-term="onParentSearch"
            />
          </UFormField>
          <p class="mt-2 text-xs text-gray-500">
            Links the parent/guardian on the student's people record.
          </p>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showParent = false"
            />
            <UButton
              icon="i-lucide-link"
              label="Link parent"
              :loading="linkingParent"
              @click="linkParent"
            />
          </div>
        </template>
      </UModal>
    </PermissionGate>
  </div>
</template>
