<script setup lang="ts">
import {
  COLLECTIONS,
  CONFERENCE_ATTENDANCE_STATUSES,
  CONFERENCE_ATTENDANCE_STATUS_LABELS,
  formatFriendlyDate,
  teachersConferenceInfoForDate,
} from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import TeachingRosterBoard from '~/components/TeachingRosterBoard.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const route = useRoute()
const { branchOptions, branchesPending } = useBranchOptions()

interface ConferenceRow {
  id: string
  branch: string
  branch_name?: string | null
  conference_date: string
  title?: string | null
  notes?: string | null
  present_count?: number
}
interface TeacherRow {
  id: string
  name: string
  phone?: string | null
  branch?: string | null
  worker_roles?: string[]
  person_status?: string | null
  unavailable_reason?: 'disciplined' | 'transferred' | null
  attendance_blocked?: boolean
}

function lastSaturdayIso(): string {
  const d = new Date()
  d.setDate(d.getDate() - ((d.getDay() + 1) % 7))
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function weekdayLabel(value: string): string {
  if (!value) return ''
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString(undefined, { weekday: 'long' })
}
function formatDate(value: string): string {
  if (!value) return '—'
  return formatFriendlyDate(value) || value
}

const branch = ref(typeof route.query.branch === 'string' ? route.query.branch : '')
watch(
  branchOptions,
  (items: Array<{ label: string; value: string }>) => {
    if (
      !branch.value ||
      (items.length > 0 && !items.some((item) => item.value === branch.value))
    ) {
      branch.value = items[0]?.value ?? ''
    }
  },
  { immediate: true },
)
const conferenceDate = ref(lastSaturdayIso())
const conferenceSchedule = computed(() =>
  teachersConferenceInfoForDate(conferenceDate.value),
)
const conferenceScheduleLabel = computed(() => {
  const info = conferenceSchedule.value
  if (!info) return null
  const pieces = [`${info.start_time}`]
  if (info.label) pieces.push(info.label)
  if (info.location) pieces.push(`at ${info.location}`)
  return pieces.join(' · ')
})
const conferences = ref<ConferenceRow[]>([])
const conferencesPending = ref(false)
const pageError = ref('')
const notice = ref('')

async function loadConferences(): Promise<void> {
  conferencesPending.value = true
  try {
    const res = await api.get<{ data: ConferenceRow[] }>(
      '/api/sunday-school/teacher-conferences',
      { query: { limit: 30 } },
    )
    conferences.value = res.data ?? []
  } catch (cause) {
    pageError.value =
      cause instanceof Error ? cause.message : 'Could not load conferences'
  } finally {
    conferencesPending.value = false
  }
}

const selected = ref<ConferenceRow | null>(null)

/** The Sunday served by the selected conference (or the date being opened). */
function nextSundayIso(value: string): string {
  if (!value) return ''
  const date = new Date(`${value}T12:00:00`)
  if (Number.isNaN(date.getTime())) return ''
  const add = date.getDay() === 0 ? 0 : 7 - date.getDay()
  date.setDate(date.getDate() + add)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
const rosterBranch = computed(() => selected.value?.branch ?? branch.value)
const rosterSunday = computed(() =>
  nextSundayIso(selected.value?.conference_date ?? conferenceDate.value),
)
const teachers = ref<TeacherRow[]>([])
const statusMap = ref<Record<string, string>>({})
const statusOptions = CONFERENCE_ATTENDANCE_STATUSES.map((status: string) => ({
  label: CONFERENCE_ATTENDANCE_STATUS_LABELS[status] ?? status,
  value: status,
}))
const detailPending = ref(false)
const saving = ref(false)
const opening = ref(false)
const presentCount = computed(
  () =>
    teachers.value.filter(
      (teacher: TeacherRow) =>
        !teacher.unavailable_reason && statusMap.value[teacher.id] === 'present',
    ).length,
)
const teacherSearch = ref('')
const filteredTeachers = computed(() => {
  const q = teacherSearch.value.trim().toLowerCase()
  if (!q) return teachers.value
  return teachers.value.filter((teacher: TeacherRow) =>
    `${teacher.name} ${teacher.phone ?? ''} ${(teacher.worker_roles ?? []).join(' ')}`
      .toLowerCase()
      .includes(q),
  )
})
const unavailableTeachers = computed(() =>
  filteredTeachers.value.filter((teacher: TeacherRow) =>
    Boolean(teacher.unavailable_reason),
  ),
)
const markableTeachers = computed(() =>
  filteredTeachers.value.filter((teacher: TeacherRow) => !teacher.unavailable_reason),
)
function unavailableLabel(reason: string | null | undefined): string {
  return reason === 'disciplined'
    ? 'On discipline — attendance disabled until lifted by authority'
    : 'Transferred out — attendance disabled for this branch'
}
function markAllPresent(value: boolean): void {
  const next: Record<string, string> = { ...statusMap.value }
  for (const teacher of markableTeachers.value) {
    next[teacher.id] = value ? 'present' : 'absent'
  }
  statusMap.value = next
}

const statusTarget = ref<TeacherRow | null>(null)
const showStatusPicker = ref(false)
function isTaggedNotAround(status: string | undefined): boolean {
  return Boolean(status && status !== 'present' && status !== 'absent')
}
const presentSectionTeachers = computed(() =>
  markableTeachers.value.filter(
    (teacher: TeacherRow) => !isTaggedNotAround(statusMap.value[teacher.id] ?? 'absent'),
  ),
)
const notAroundTeachers = computed(() =>
  markableTeachers.value.filter((teacher: TeacherRow) =>
    isTaggedNotAround(statusMap.value[teacher.id] ?? 'absent'),
  ),
)
const notAroundCount = computed(
  () =>
    teachers.value.filter(
      (teacher: TeacherRow) =>
        !teacher.unavailable_reason &&
        isTaggedNotAround(statusMap.value[teacher.id] ?? 'absent'),
    ).length,
)
function statusLabel(status: string): string {
  return CONFERENCE_ATTENDANCE_STATUS_LABELS[status] ?? status
}
function setStatus(personId: string, status: string): void {
  statusMap.value = { ...statusMap.value, [personId]: status }
}
function setPresent(personId: string, checked: boolean): void {
  setStatus(personId, checked ? 'present' : 'absent')
}
function openStatusPicker(teacher: TeacherRow): void {
  statusTarget.value = teacher
  showStatusPicker.value = true
}
function chooseStatus(status: string): void {
  if (statusTarget.value) setStatus(statusTarget.value.id, status)
  showStatusPicker.value = false
}

async function loadDetail(id: string): Promise<void> {
  detailPending.value = true
  pageError.value = ''
  try {
    const res = await api.get<{
      data: {
        conference: ConferenceRow
        teachers: TeacherRow[]
        present_person_ids: string[]
        statuses?: Record<string, string>
      }
    }>(`/api/sunday-school/teacher-conferences/${id}`)
    selected.value = res.data.conference
    teachers.value = res.data.teachers ?? []
    const map: Record<string, string> = {}
    const present = new Set(res.data.present_person_ids ?? [])
    for (const t of teachers.value) {
      if (t.unavailable_reason) {
        map[t.id] = 'absent'
        continue
      }
      map[t.id] = res.data.statuses?.[t.id] ?? (present.has(t.id) ? 'present' : 'absent')
    }
    statusMap.value = map
  } catch (cause) {
    pageError.value =
      cause instanceof Error ? cause.message : 'Could not load that conference'
  } finally {
    detailPending.value = false
  }
}

async function openConference(): Promise<void> {
  if (!conferenceDate.value) {
    pageError.value = 'Choose a date for the conference.'
    return
  }
  opening.value = true
  pageError.value = ''
  notice.value = ''
  try {
    const res = await api.post<{ data: ConferenceRow; existing?: boolean }>(
      '/api/sunday-school/teacher-conferences',
      {
        branch: branch.value || undefined,
        conference_date: conferenceDate.value,
      },
    )
    notice.value = res.existing
      ? 'Opened the existing conference for that date.'
      : 'Conference opened for that date.'
    await Promise.all([loadConferences(), loadDetail(res.data.id)])
  } catch (cause) {
    pageError.value = cause instanceof Error ? cause.message : 'Could not open conference'
  } finally {
    opening.value = false
  }
}

async function saveAttendance(): Promise<void> {
  if (!selected.value) return
  saving.value = true
  pageError.value = ''
  notice.value = ''
  try {
    const statuses: Record<string, string> = {}
    for (const teacher of teachers.value) {
      if (teacher.unavailable_reason) continue
      statuses[teacher.id] = statusMap.value[teacher.id] ?? 'absent'
    }
    const presentCountNow = Object.values(statuses).filter(
      (status) => status === 'present',
    ).length
    await api.post(
      `/api/sunday-school/teacher-conferences/${selected.value.id}/attendance`,
      { statuses },
    )
    notice.value = `Attendance saved — ${presentCountNow} present.`
    await Promise.all([loadConferences(), loadDetail(selected.value.id)])
  } catch (cause) {
    pageError.value = cause instanceof Error ? cause.message : 'Could not save attendance'
  } finally {
    saving.value = false
  }
}

onMounted(() => {
  void loadConferences()
})
</script>

<template>
  <div>
    <PageHeader
      title="Teacher's Conference"
      description="Weekly branch Teacher's Conference — usually Saturday, occasionally Friday. Mark attendance for all Teachers, Ministers and Pastors present."
    >
      <template #actions>
        <UButton
          to="/sunday-school"
          color="neutral"
          variant="ghost"
          size="sm"
          icon="i-lucide-arrow-left"
          label="Sunday School"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="sunday_school" active="/sunday-school/teachers-conference" />

    <UAlert
      v-if="pageError"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Something went wrong"
      :description="pageError"
    />
    <UAlert v-if="notice" class="mb-3" color="success" variant="subtle" :title="notice" />

    <div class="grid gap-4 lg:grid-cols-3">
      <div class="space-y-4">
        <UCard>
          <template #header>
            <h2 class="text-sm font-semibold">Open a conference</h2>
          </template>
          <div class="grid gap-3">
            <UFormField label="Branch">
              <EntitySelect
                v-model="branch"
                :items="branchOptions"
                :loading="branchesPending"
                placeholder="Choose branch…"
                class="w-full"
              />
            </UFormField>
            <UFormField
              :label="`Date (${weekdayLabel(conferenceDate) || 'pick a date'})`"
            >
              <UInput v-model="conferenceDate" type="date" class="w-full" />
              <p class="mt-1 text-xs text-gray-500">
                Every Saturday 11:00 AM; last Saturday moves to Friday 6:00 PM; first
                Saturday of Jan/Apr/Jul/Oct Combined; first Saturday of Feb/Jun/Aug/Dec
                Zonal.
              </p>
              <p
                v-if="conferenceScheduleLabel"
                class="mt-1 text-xs font-medium text-primary-700 dark:text-primary-300"
              >
                Selected date: {{ conferenceScheduleLabel }}
              </p>
            </UFormField>
            <PermissionGate
              :collection="COLLECTIONS.sundaySchoolRegisters"
              action="create"
            >
              <UButton
                icon="i-lucide-calendar-check"
                label="Open conference"
                :loading="opening"
                @click="openConference"
              />
            </PermissionGate>
          </div>
        </UCard>

        <UCard>
          <template #header>
            <h2 class="text-sm font-semibold">Recent conferences</h2>
          </template>
          <p
            v-if="conferencesPending"
            role="status"
            aria-live="polite"
            class="text-sm text-gray-500"
          >
            Loading…
          </p>
          <p v-else-if="conferences.length === 0" class="text-sm text-gray-500">
            No conferences recorded yet.
          </p>
          <ul v-else class="divide-y divide-gray-100 text-sm dark:divide-gray-800">
            <li v-for="row in conferences" :key="row.id" class="py-2">
              <button
                type="button"
                class="flex w-full items-center justify-between gap-2 text-left hover:text-primary-600"
                @click="loadDetail(row.id)"
              >
                <span>
                  <span class="block font-medium">{{
                    formatDate(row.conference_date)
                  }}</span>
                  <span class="text-xs text-gray-500">
                    {{ row.branch_name || 'Branch' }} ·
                    {{ row.present_count ?? 0 }} present
                  </span>
                </span>
                <UIcon name="i-lucide-chevron-right" class="size-4" />
              </button>
            </li>
          </ul>
        </UCard>
      </div>

      <div class="lg:col-span-2">
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-sm font-semibold">
                  {{
                    selected
                      ? `Attendance — ${formatDate(selected.conference_date)}`
                      : 'Select a conference'
                  }}
                </h2>
                <p v-if="selected" class="text-xs text-gray-500">
                  {{ selected.branch_name || 'Branch' }} ·
                  {{ weekdayLabel(selected.conference_date) }}
                </p>
              </div>
              <span v-if="selected" class="text-sm tabular-nums text-gray-500">
                {{ presentCount }} present ·
                {{ teachers.length - unavailableTeachers.length - presentCount }} absent
                <template v-if="notAroundCount > 0">
                  · {{ notAroundCount }} tagged not around
                </template>
                <template v-if="unavailableTeachers.length > 0">
                  · {{ unavailableTeachers.length }} unavailable
                </template>
              </span>
            </div>
          </template>

          <p v-if="!selected" class="text-sm text-gray-500">
            Open a conference or pick one from Recent conferences.
          </p>
          <div v-else-if="detailPending" class="flex justify-center py-10">
            <UIcon
              name="i-lucide-loader-circle"
              class="size-6 animate-spin text-gray-400"
            />
          </div>
          <template v-else>
            <p v-if="teachers.length === 0" class="text-sm text-gray-500">
              No workers labelled Teacher or Minister were found in this branch.
            </p>
            <template v-else>
              <div class="mb-2 flex flex-wrap items-center gap-2">
                <UInput
                  v-model="teacherSearch"
                  icon="i-lucide-search"
                  placeholder="Search worker by name, phone or role…"
                  aria-label="Search conference workers"
                  class="min-w-52 flex-1"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  label="Mark shown present"
                  :disabled="markableTeachers.length === 0"
                  @click="markAllPresent(true)"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  label="Clear shown"
                  :disabled="markableTeachers.length === 0"
                  @click="markAllPresent(false)"
                />
              </div>
              <p v-if="filteredTeachers.length === 0" class="py-3 text-sm text-gray-500">
                No workers match that search.
              </p>
              <div v-else class="space-y-4">
                <section aria-label="Mark present">
                  <div class="mb-1 flex items-center justify-between gap-2">
                    <h3
                      class="text-xs font-semibold uppercase tracking-wide text-gray-500"
                    >
                      Mark present ({{ presentSectionTeachers.length }})
                    </h3>
                    <span class="text-xs text-gray-500">
                      Tick each worker present. Use the tag icon for someone not around.
                    </span>
                  </div>
                  <p
                    v-if="presentSectionTeachers.length === 0"
                    class="py-2 text-sm text-gray-500"
                  >
                    No available workers to mark — check tagged reasons or unavailable
                    workers below.
                  </p>
                  <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                    <li
                      v-for="teacher in presentSectionTeachers"
                      :key="teacher.id"
                      class="flex items-center gap-3 py-2 text-sm"
                    >
                      <UCheckbox
                        :model-value="statusMap[teacher.id] === 'present'"
                        :aria-label="`Mark ${teacher.name} present`"
                        @update:model-value="
                          (checked: boolean) => setPresent(teacher.id, checked)
                        "
                      />
                      <div class="min-w-0 flex-1">
                        <p class="font-medium">{{ teacher.name }}</p>
                        <p class="text-xs text-gray-500">
                          <span v-if="teacher.phone">{{ teacher.phone }} · </span>
                          {{ (teacher.worker_roles ?? []).join(', ') }}
                        </p>
                      </div>
                      <UBadge
                        :color="
                          statusMap[teacher.id] === 'present' ? 'success' : 'neutral'
                        "
                        variant="subtle"
                        size="xs"
                      >
                        {{ statusMap[teacher.id] === 'present' ? 'Present' : 'Absent' }}
                      </UBadge>
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-user-x"
                        :aria-label="`Tag ${teacher.name} as not around`"
                        title="Tag as not around (travelled, sick, student…)"
                        @click="openStatusPicker(teacher)"
                      />
                    </li>
                  </ul>
                </section>

                <section aria-label="Not around or tagged absent">
                  <div class="mb-1 flex items-center justify-between gap-2">
                    <h3
                      class="text-xs font-semibold uppercase tracking-wide text-gray-500"
                    >
                      Not around / tagged ({{ notAroundTeachers.length }})
                    </h3>
                    <span class="text-xs text-gray-500">
                      Use the pencil icon to change the reason.
                    </span>
                  </div>
                  <p
                    v-if="notAroundTeachers.length === 0"
                    class="py-2 text-sm text-gray-500"
                  >
                    No one tagged as not around yet. Travelled, sick, student, gospel
                    errand, maternity and other reasons will appear here.
                  </p>
                  <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                    <li
                      v-for="teacher in notAroundTeachers"
                      :key="teacher.id"
                      class="flex items-center gap-3 py-2 text-sm"
                    >
                      <div class="min-w-0 flex-1">
                        <p class="font-medium">{{ teacher.name }}</p>
                        <p class="text-xs text-gray-500">
                          <span v-if="teacher.phone">{{ teacher.phone }} · </span>
                          {{ (teacher.worker_roles ?? []).join(', ') }}
                        </p>
                      </div>
                      <UBadge color="warning" variant="subtle" size="xs">
                        {{ statusLabel(statusMap[teacher.id] ?? 'absent') }}
                      </UBadge>
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-pencil"
                        :aria-label="`Change status for ${teacher.name}`"
                        title="Change status"
                        @click="openStatusPicker(teacher)"
                      />
                    </li>
                  </ul>
                </section>

                <section
                  v-if="unavailableTeachers.length > 0"
                  aria-label="Unavailable workers"
                >
                  <div class="mb-1 flex items-center justify-between gap-2">
                    <h3
                      class="text-xs font-semibold uppercase tracking-wide text-gray-500"
                    >
                      Unavailable — no attendance marking ({{
                        unavailableTeachers.length
                      }})
                    </h3>
                    <span class="text-xs text-gray-500">
                      Discipline/transfer must be cleared by the authority first.
                    </span>
                  </div>
                  <ul class="divide-y divide-gray-100 dark:divide-gray-800">
                    <li
                      v-for="teacher in unavailableTeachers"
                      :key="teacher.id"
                      class="flex items-center gap-3 py-2 text-sm"
                    >
                      <div class="min-w-0 flex-1">
                        <p class="font-medium">{{ teacher.name }}</p>
                        <p class="text-xs text-gray-500">
                          <span v-if="teacher.phone">{{ teacher.phone }} · </span>
                          {{ (teacher.worker_roles ?? []).join(', ') }}
                        </p>
                        <p
                          class="mt-0.5 text-xs font-medium text-amber-700 dark:text-amber-300"
                        >
                          {{ unavailableLabel(teacher.unavailable_reason) }}
                        </p>
                      </div>
                      <UBadge
                        :color="
                          teacher.unavailable_reason === 'disciplined'
                            ? 'error'
                            : 'warning'
                        "
                        variant="subtle"
                        size="xs"
                      >
                        {{
                          teacher.unavailable_reason === 'disciplined'
                            ? 'On discipline'
                            : 'Transferred'
                        }}
                      </UBadge>
                    </li>
                  </ul>
                </section>
              </div>
            </template>
            <div class="mt-4 flex justify-end">
              <PermissionGate
                :collection="COLLECTIONS.sundaySchoolRegisters"
                action="update"
              >
                <UButton
                  icon="i-lucide-save"
                  label="Save attendance"
                  :loading="saving"
                  :disabled="teachers.length - unavailableTeachers.length === 0"
                  @click="saveAttendance"
                />
              </PermissionGate>
            </div>
          </template>
        </UCard>
      </div>
    </div>

    <TeachingRosterBoard
      class="mt-4"
      :branch="rosterBranch"
      :service-date="rosterSunday"
      lock-branch
      heading="Central weekly teaching assignment"
    />

    <UModal
      v-model:open="showStatusPicker"
      :title="statusTarget ? `Status — ${statusTarget.name}` : 'Change status'"
      description="Present or Absent keeps the worker in the mark-present section. Any other reason moves them to Not around."
      :dismissible="false"
    >
      <template #body>
        <div class="grid gap-2 sm:grid-cols-2">
          <UButton
            v-for="option in statusOptions"
            :key="option.value"
            :label="option.label"
            :color="
              statusTarget && statusMap[statusTarget.id] === option.value
                ? 'primary'
                : 'neutral'
            "
            :variant="
              statusTarget && statusMap[statusTarget.id] === option.value
                ? 'solid'
                : 'outline'
            "
            block
            @click="chooseStatus(option.value)"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
