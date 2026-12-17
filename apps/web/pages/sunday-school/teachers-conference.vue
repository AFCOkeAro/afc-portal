<script setup lang="ts">
import {
  COLLECTIONS,
  CONFERENCE_ATTENDANCE_STATUSES,
  CONFERENCE_ATTENDANCE_STATUS_LABELS,
} from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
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
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

const branch = ref('')
watch(
  branchOptions,
  (items: Array<{ label: string; value: string }>) => {
    if (!branch.value && items.length > 0) branch.value = items[0]?.value ?? ''
  },
  { immediate: true },
)
const conferenceDate = ref(lastSaturdayIso())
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
  () => Object.values(statusMap.value).filter((status) => status === 'present').length,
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
function markAllPresent(value: boolean): void {
  const next: Record<string, string> = { ...statusMap.value }
  for (const teacher of filteredTeachers.value) {
    next[teacher.id] = value ? 'present' : 'absent'
  }
  statusMap.value = next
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
    <SectionHubTabs group="worship" active="/sunday-school" />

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
                Typically Saturday, occasionally Friday.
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
          <p v-if="conferencesPending" class="text-sm text-gray-500">Loading…</p>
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
                {{ presentCount }} present · {{ teachers.length - presentCount }} absent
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
                  @click="markAllPresent(true)"
                />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  label="Clear shown"
                  @click="markAllPresent(false)"
                />
              </div>
              <p v-if="filteredTeachers.length === 0" class="py-3 text-sm text-gray-500">
                No workers match that search.
              </p>
              <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                <li
                  v-for="teacher in filteredTeachers"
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
                  <USelect
                    v-model="statusMap[teacher.id]"
                    :items="statusOptions"
                    size="xs"
                    class="w-40"
                    :aria-label="`Attendance status for ${teacher.name}`"
                  />
                </li>
              </ul>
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
                  :disabled="teachers.length === 0"
                  @click="saveAttendance"
                />
              </PermissionGate>
            </div>
          </template>
        </UCard>
      </div>
    </div>
  </div>
</template>
