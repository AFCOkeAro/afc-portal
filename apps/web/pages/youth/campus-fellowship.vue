<script setup lang="ts">
import { formatInt } from '~/utils/format'

definePageMeta({ middleware: 'staff' })

interface CampusStudent {
  id: string
  person?: string | null
  person_name?: string | null
  institution?: string | null
  institution_name?: string | null
  campus?: string | null
  course?: string | null
  level?: string | null
  admission_year?: number | null
  year_on_campus?: number | null
  status: string
  branch?: string | null
  branch_name?: string | null
  zone_name?: string | null
  mentor_person?: string | null
  mentor_name?: string | null
  poc_person?: string | null
  poc_name?: string | null
  afcf_handshake_status?: string | null
  afcmf_linked?: boolean | null
  nysc_status?: string | null
}
interface CoachingProgramme {
  id: string
  name: string
  exam: string
  year?: number | null
  status: string
  scope_note?: string | null
}
interface CampusSession {
  id: string
  title: string
  session_type: string
  category?: string | null
  session_date: string
  status: string
  attendance_count?: number
  speaker_name?: string | null
  branch_name?: string | null
}
interface SupportRow {
  id: string
  status: string
  term?: string | null
  source?: string | null
  support_date?: string | null
}

const api = useApi()
const route = useRoute()
const router = useRouter()

const { data, pending, error, refresh } = await useAsyncData(
  'youth-campus-fellowship',
  async () => {
    const [studentsRes, programmesRes, forumRes, supportRes] = await Promise.all([
      api
        .get<{ data: CampusStudent[] }>('/api/campus/students', {
          query: { limit: 200 },
        })
        .catch(() => ({ data: [] as CampusStudent[] })),
      api
        .get<{ data: CoachingProgramme[] }>('/api/campus/programmes', {
          query: { limit: 100 },
        })
        .catch(() => ({ data: [] as CoachingProgramme[] })),
      api
        .get<{ data: CampusSession[] }>('/api/youth/campus-forum')
        .catch(() => ({ data: [] as CampusSession[] })),
      api
        .get<{ data: SupportRow[] }>('/api/campus/support', {
          query: { limit: 200 },
        })
        .catch(() => ({ data: [] as SupportRow[] })),
    ])
    return {
      students: studentsRes.data ?? [],
      programmes: programmesRes.data ?? [],
      sessions: forumRes.data ?? [],
      support: supportRes.data ?? [],
    }
  },
)

const students = computed(() => data.value?.students ?? [])
const programmes = computed(() => data.value?.programmes ?? [])
const sessions = computed(() => data.value?.sessions ?? [])
const support = computed(() => data.value?.support ?? [])

const AFCF_LABELS: Record<string, string> = {
  not_contacted: 'Not contacted',
  contacted: 'Contacted',
  connected: 'Connected',
  active: 'Active',
  declined: 'Declined',
}
const LEVEL_LABELS: Record<string, string> = {
  freshman: 'Freshman',
  sophomore: 'Sophomore',
  junior: 'Junior',
  senior: 'Senior',
  final_year: 'Final year',
  graduated: 'Graduated',
  other: 'Other',
}
const SESSION_LABELS: Record<string, string> = {
  games: 'Inter-campus games',
  speaker: 'Speaker session',
  mentorship: 'Mentorship',
  activity: 'Activity',
  other: 'Other',
}
const EXAM_LABELS: Record<string, string> = {
  waec: 'WAEC',
  utme: 'UTME',
  both: 'WAEC & UTME',
  other: 'Other',
}

const stats = computed(() => {
  const active = students.value.filter((row: CampusStudent) => row.status === 'active')
  const mentorPaired = students.value.filter((row: CampusStudent) =>
    Boolean(row.mentor_person),
  ).length
  const pocPaired = students.value.filter((row: CampusStudent) =>
    Boolean(row.poc_person),
  ).length
  const afcf = students.value.filter(
    (row: CampusStudent) => row.afcf_handshake_status !== 'not_contacted',
  ).length
  const afcmf = students.value.filter(
    (row: CampusStudent) => row.afcmf_linked === true,
  ).length
  const activeProgrammes = programmes.value.filter(
    (row: CoachingProgramme) => row.status === 'active',
  ).length
  const plannedSessions = sessions.value.filter(
    (row: CampusSession) => row.status === 'planned',
  ).length
  const supportDisbursed = support.value.filter(
    (row: SupportRow) => row.status === 'disbursed',
  ).length
  const supportPending = support.value.filter(
    (row: SupportRow) => row.status === 'proposed',
  ).length
  return {
    total: students.value.length,
    active: active.length,
    mentorPaired,
    pocPaired,
    unpaired: students.value.filter(
      (row: CampusStudent) => !row.mentor_person || !row.poc_person,
    ).length,
    afcf,
    afcmf,
    activeProgrammes,
    plannedSessions,
    supportDisbursed,
    supportPending,
  }
})

const afcfBreakdown = computed(() => {
  const counts = new Map<string, number>()
  for (const row of students.value) {
    const key = row.afcf_handshake_status || 'not_contacted'
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts.entries()].map(([status, count]) => ({
    status,
    label: AFCF_LABELS[status] ?? status,
    count,
  }))
})

const supportBreakdown = computed(() => {
  const counts = new Map<string, number>()
  for (const row of support.value) {
    const key = row.status || 'proposed'
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return [...counts.entries()].map(([status, count]) => ({ status, count }))
})

const recentSessions = computed(() =>
  [...sessions.value]
    .sort((a, b) => String(b.session_date).localeCompare(String(a.session_date)))
    .slice(0, 6),
)

const search = ref('')
const levelFilter = ref('all')
const statusFilter = ref('all')
const pairingFilter = ref('all')

const levelOptions = computed(() => {
  const values = [
    ...new Set<string>(
      students.value.map((row: CampusStudent) => String(row.level ?? 'other')),
    ),
  ]
  return [
    { label: 'All levels', value: 'all' },
    ...values.map((value: string) => ({
      label: LEVEL_LABELS[value] ?? value.replace(/_/g, ' '),
      value,
    })),
  ]
})
const statusOptions = [
  { label: 'All statuses', value: 'all' },
  { label: 'Active', value: 'active' },
  { label: 'Inactive', value: 'inactive' },
  { label: 'Graduated', value: 'graduated' },
]
const pairingOptions = [
  { label: 'All pairings', value: 'all' },
  { label: 'Needs mentor or POC', value: 'missing' },
  { label: 'Fully paired', value: 'complete' },
  { label: 'Mentor paired', value: 'mentor' },
  { label: 'POC paired', value: 'poc' },
]

const filteredStudents = computed(() => {
  const q = search.value.trim().toLowerCase()
  return students.value.filter((row: CampusStudent) => {
    if (levelFilter.value !== 'all' && (row.level ?? 'other') !== levelFilter.value)
      return false
    if (statusFilter.value !== 'all' && row.status !== statusFilter.value) return false
    if (pairingFilter.value === 'missing' && row.mentor_person && row.poc_person)
      return false
    if (pairingFilter.value === 'complete' && (!row.mentor_person || !row.poc_person))
      return false
    if (pairingFilter.value === 'mentor' && !row.mentor_person) return false
    if (pairingFilter.value === 'poc' && !row.poc_person) return false
    if (!q) return true
    return [
      row.person_name,
      row.institution,
      row.institution_name,
      row.campus,
      row.course,
      row.branch_name,
      row.mentor_name,
      row.poc_name,
      row.afcf_handshake_status,
      row.level,
    ]
      .join(' ')
      .toLowerCase()
      .includes(q)
  })
})

const columns: TableColumnDef<CampusStudent>[] = [
  { key: 'student', label: 'Student', value: (r) => r.person_name ?? '' },
  {
    key: 'institution',
    label: 'Institution',
    value: (r) => r.institution_name ?? r.institution ?? '',
  },
  { key: 'campus', label: 'Campus', value: (r) => r.campus ?? '' },
  { key: 'course', label: 'Course', value: (r) => r.course ?? '' },
  {
    key: 'admission_year',
    label: 'Admission year',
    value: (r) => r.admission_year ?? '',
  },
  {
    key: 'year_on_campus',
    label: 'Year on campus',
    value: (r) => r.year_on_campus ?? '',
  },
  {
    key: 'level',
    label: 'Level',
    value: (r) => LEVEL_LABELS[r.level ?? ''] ?? r.level ?? '',
  },
  { key: 'status', label: 'Status', value: (r) => r.status },
  { key: 'branch', label: 'Branch', value: (r) => r.branch_name ?? '' },
  { key: 'mentor', label: 'Mentor', value: (r) => r.mentor_name ?? '' },
  { key: 'poc', label: 'POC', value: (r) => r.poc_name ?? '' },
  {
    key: 'afcf',
    label: 'AFCF admission handshake',
    value: (r) =>
      AFCF_LABELS[r.afcf_handshake_status ?? ''] ?? r.afcf_handshake_status ?? '',
  },
  {
    key: 'afcmf',
    label: 'AFCMF graduation handshake',
    value: (r) => (r.afcmf_linked ? 'Linked' : 'Not yet'),
  },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-campus-fellowship-students',
  columns,
)

function exportStudentsCsv(): void {
  const cols: TableColumnDef<CampusStudent>[] = orderedVisibleColumns.value
  downloadCsv(
    `campus-fellowship-students-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((col) => col.label),
    filteredStudents.value.map((row: CampusStudent) =>
      cols.map((col) => col.value?.(row) ?? ''),
    ),
  )
}

function shortDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(`${value.slice(0, 10)}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
}

type CampusTab = 'overview' | 'students' | 'forum' | 'coaching'
const TABS: Array<{ id: CampusTab; label: string; icon: string }> = [
  { id: 'overview', label: 'Overview', icon: 'i-lucide-layout-dashboard' },
  { id: 'students', label: 'Students & pairing', icon: 'i-lucide-users' },
  { id: 'forum', label: 'Campus Forum', icon: 'i-lucide-presentation' },
  { id: 'coaching', label: 'Coaching', icon: 'i-lucide-graduation-cap' },
]
const tab = computed<CampusTab>(() => {
  const raw = route.query.tab
  const value = Array.isArray(raw) ? raw[0] : raw
  return TABS.some((entry) => entry.id === value) ? (value as CampusTab) : 'overview'
})
function goTab(next: CampusTab): void {
  const query = { ...route.query, tab: next }
  void router.replace({ query })
}

const quickLinks = [
  {
    label: 'Campus Forum',
    to: '/youth/campus-forum',
    icon: 'i-lucide-presentation',
    description:
      'Interactive sessions for spiritual, academic, scholarship and opportunity growth.',
  },
  {
    label: 'WAEC / UTME & Coaching',
    to: '/youth/trackers/coaching',
    icon: 'i-lucide-book-open-check',
    description: 'Coaching classes, facilitators, timetable, attendance and progress.',
  },
  {
    label: 'Higher Education & Admissions',
    to: '/youth/trackers/undergraduate',
    icon: 'i-lucide-school',
    description: 'Undergraduate tracker with AFCF admission handshake and campus record.',
  },
  {
    label: 'Graduates & AFCMF',
    to: '/youth/trackers/graduates',
    icon: 'i-lucide-award',
    description: 'Graduation verification and the separate AFCMF graduation handshake.',
  },
  {
    label: 'POCs',
    to: '/youth/trackers/pocs',
    icon: 'i-lucide-contact',
    description:
      'Youth education points of contact who follow candidates through admission.',
  },
  {
    label: 'Candidate Checklist',
    to: '/youth/trackers/checklists',
    icon: 'i-lucide-list-checks',
    description: 'Yearly candidate checklist progress through admission.',
  },
]
</script>

<template>
  <div>
    <PageHeader
      title="Campus Fellowship"
      description="Campus Fellowship and the youth academic journey: campus students, mentor and POC pairing, coaching, Campus Forum sessions, the AFCF admission handshake and the separate AFCMF graduation handshake."
    >
      <template #actions>
        <UButton
          to="/youth/campus-forum"
          color="neutral"
          variant="outline"
          icon="i-lucide-presentation"
          label="Campus Forum"
        />
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          :loading="pending"
          @click="refresh()"
        />
      </template>
    </PageHeader>
    <YouthHubTabs />

    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not load the Campus Fellowship workspace"
      :description="error.message"
    />

    <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4 xl:grid-cols-6">
      <StatCard label="Campus students" :value="formatInt(stats.total)" />
      <StatCard label="Active students" :value="formatInt(stats.active)" />
      <StatCard label="Mentor paired" :value="formatInt(stats.mentorPaired)" />
      <StatCard label="POC paired" :value="formatInt(stats.pocPaired)" />
      <StatCard label="AFCF admission handshakes" :value="formatInt(stats.afcf)" />
      <StatCard label="AFCMF graduation handshakes" :value="formatInt(stats.afcmf)" />
    </div>

    <nav
      aria-label="Campus Fellowship sections"
      class="mb-4 flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
    >
      <UButton
        v-for="entry in TABS"
        :key="entry.id"
        size="sm"
        :icon="entry.icon"
        :label="entry.label"
        :color="tab === entry.id ? 'primary' : 'neutral'"
        :variant="tab === entry.id ? 'soft' : 'ghost'"
        @click="goTab(entry.id)"
      />
    </nav>

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else>
      <template v-if="tab === 'overview'">
        <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          <NuxtLink
            v-for="link in quickLinks"
            :key="link.to"
            :to="link.to"
            class="rounded-xl border border-gray-200 p-4 transition hover:border-primary-400 hover:bg-gray-50 dark:border-gray-800 dark:hover:bg-gray-900/60"
          >
            <div class="flex items-start gap-3">
              <span
                class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200"
              >
                <UIcon :name="link.icon" class="size-5" />
              </span>
              <span>
                <span class="block text-sm font-semibold">{{ link.label }}</span>
                <span class="mt-1 block text-xs text-gray-500">{{
                  link.description
                }}</span>
              </span>
            </div>
          </NuxtLink>
        </div>

        <div class="mt-4 grid gap-4 lg:grid-cols-2">
          <UCard>
            <template #header>
              <h2 class="text-sm font-semibold">Mentor &amp; POC pairing</h2>
            </template>
            <dl class="grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt class="text-xs uppercase tracking-wide text-gray-500">
                  Mentor paired
                </dt>
                <dd class="mt-1 text-2xl font-semibold tabular-nums">
                  {{ formatInt(stats.mentorPaired) }}
                </dd>
              </div>
              <div>
                <dt class="text-xs uppercase tracking-wide text-gray-500">POC paired</dt>
                <dd class="mt-1 text-2xl font-semibold tabular-nums">
                  {{ formatInt(stats.pocPaired) }}
                </dd>
              </div>
              <div>
                <dt class="text-xs uppercase tracking-wide text-gray-500">
                  Needs a pairing
                </dt>
                <dd class="mt-1 text-2xl font-semibold tabular-nums">
                  {{ formatInt(stats.unpaired) }}
                </dd>
              </div>
            </dl>
            <p class="mt-3 text-xs text-gray-500">
              Pair each campus student or youth candidate to a mentor and a POC. Open a
              student's campus-care record or a youth profile to update the pairing.
            </p>
            <UButton
              class="mt-3"
              size="xs"
              variant="soft"
              icon="i-lucide-users"
              label="Open students & pairing"
              @click="goTab('students')"
            />
          </UCard>

          <UCard>
            <template #header>
              <h2 class="text-sm font-semibold">Two distinct handshakes</h2>
            </template>
            <div class="space-y-3 text-sm">
              <div class="flex items-center justify-between gap-2">
                <div>
                  <p class="font-medium">Admission handshake — AFCF</p>
                  <p class="text-xs text-gray-500">
                    Recorded on the student's campus-care record / undergraduate tracker.
                  </p>
                </div>
                <UBadge color="info" variant="subtle">
                  {{ formatInt(stats.afcf) }} engaged
                </UBadge>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <UBadge
                  v-for="entry in afcfBreakdown"
                  :key="entry.status"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                >
                  {{ entry.label }} · {{ formatInt(entry.count) }}
                </UBadge>
              </div>
              <div
                class="flex items-center justify-between gap-2 border-t border-gray-100 pt-3 dark:border-gray-800"
              >
                <div>
                  <p class="font-medium">Graduation handshake — AFCMF</p>
                  <p class="text-xs text-gray-500">
                    Recorded separately on the graduate record after graduation.
                  </p>
                </div>
                <UBadge color="success" variant="subtle">
                  {{ formatInt(stats.afcmf) }} linked
                </UBadge>
              </div>
              <div class="flex flex-wrap gap-1.5">
                <UBadge
                  v-for="entry in supportBreakdown"
                  :key="entry.status"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                >
                  Support {{ entry.status }} · {{ formatInt(entry.count) }}
                </UBadge>
              </div>
            </div>
          </UCard>
        </div>

        <div class="mt-4 grid gap-4 lg:grid-cols-2">
          <UCard>
            <template #header>
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-sm font-semibold">Campus Forum recent sessions</h2>
                <UButton
                  to="/youth/campus-forum"
                  size="xs"
                  variant="ghost"
                  label="Open Campus Forum"
                />
              </div>
            </template>
            <ul
              v-if="recentSessions.length > 0"
              class="divide-y divide-gray-100 text-sm dark:divide-gray-800"
            >
              <li
                v-for="session in recentSessions"
                :key="session.id"
                class="flex items-center justify-between gap-2 py-2"
              >
                <div class="min-w-0">
                  <p class="truncate font-medium">{{ session.title }}</p>
                  <p class="text-xs text-gray-500">
                    {{ shortDate(session.session_date) }} ·
                    {{ SESSION_LABELS[session.session_type] ?? session.session_type }}
                    <template v-if="session.category"> · {{ session.category }}</template>
                  </p>
                </div>
                <UBadge color="neutral" variant="subtle" size="xs">
                  {{ session.status }}
                </UBadge>
              </li>
            </ul>
            <p v-else class="text-sm text-gray-500">
              No Campus Forum sessions yet. Add inter-campus games, mentorship or a
              speaker session on the Campus Forum page.
            </p>
          </UCard>

          <UCard>
            <template #header>
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-sm font-semibold">Coaching programmes</h2>
                <UButton
                  to="/youth/trackers/coaching"
                  size="xs"
                  variant="ghost"
                  label="Open coaching"
                />
              </div>
            </template>
            <p class="mb-2 text-xs text-gray-500">
              {{ formatInt(stats.activeProgrammes) }} active programme(s) ·
              {{ formatInt(stats.plannedSessions) }} planned Campus Forum session(s).
            </p>
            <ul
              v-if="programmes.length > 0"
              class="divide-y divide-gray-100 text-sm dark:divide-gray-800"
            >
              <li
                v-for="programme in programmes.slice(0, 6)"
                :key="programme.id"
                class="flex items-center justify-between gap-2 py-2"
              >
                <div class="min-w-0">
                  <p class="truncate font-medium">{{ programme.name }}</p>
                  <p class="text-xs text-gray-500">
                    {{ EXAM_LABELS[programme.exam] ?? programme.exam }}
                    <template v-if="programme.year"> · {{ programme.year }}</template>
                  </p>
                </div>
                <UBadge color="neutral" variant="subtle" size="xs">
                  {{ programme.status }}
                </UBadge>
              </li>
            </ul>
            <p v-else class="text-sm text-gray-500">
              No coaching programmes yet. Add WAEC/UTME programmes on the coaching
              workspace.
            </p>
          </UCard>
        </div>
      </template>

      <template v-else-if="tab === 'students'">
        <UCard class="mb-4">
          <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <UInput
              v-model="search"
              icon="i-lucide-search"
              placeholder="Search student, institution, mentor or POC…"
              aria-label="Search campus students"
            />
            <USelect
              v-model="levelFilter"
              :items="levelOptions"
              aria-label="Filter by level"
            />
            <USelect
              v-model="statusFilter"
              :items="statusOptions"
              aria-label="Filter by status"
            />
            <USelect
              v-model="pairingFilter"
              :items="pairingOptions"
              aria-label="Filter by pairing"
            />
          </div>
        </UCard>

        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 class="text-sm font-semibold">
                  Campus students ({{ formatInt(filteredStudents.length) }})
                </h2>
                <p class="mt-0.5 text-xs text-gray-500">
                  Pair each student to a mentor and POC to keep their checklist and
                  admission handshake on track.
                </p>
              </div>
              <div class="flex flex-wrap items-center gap-2">
                <ColumnVisibilityMenu v-model="visibleKeys" :columns="columns" />
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-download"
                  label="Export CSV"
                  @click="exportStudentsCsv"
                />
              </div>
            </div>
          </template>
          <EmptyState
            v-if="filteredStudents.length === 0"
            title="No campus students match these filters"
            description="Widen the search/level/status/pairing filters, or create campus-care records from the Higher education tracker."
          />
          <div v-else class="overflow-x-auto">
            <table class="min-w-full text-left text-sm">
              <thead>
                <tr class="text-xs uppercase tracking-wide text-gray-500">
                  <th v-if="isVisible('student')" class="px-3 py-2 font-medium">
                    Student
                  </th>
                  <th v-if="isVisible('institution')" class="px-3 py-2 font-medium">
                    Institution
                  </th>
                  <th v-if="isVisible('campus')" class="px-3 py-2 font-medium">Campus</th>
                  <th v-if="isVisible('course')" class="px-3 py-2 font-medium">Course</th>
                  <th v-if="isVisible('admission_year')" class="px-3 py-2 font-medium">
                    Admission year
                  </th>
                  <th v-if="isVisible('year_on_campus')" class="px-3 py-2 font-medium">
                    Year on campus
                  </th>
                  <th v-if="isVisible('level')" class="px-3 py-2 font-medium">Level</th>
                  <th v-if="isVisible('status')" class="px-3 py-2 font-medium">Status</th>
                  <th v-if="isVisible('branch')" class="px-3 py-2 font-medium">Branch</th>
                  <th v-if="isVisible('mentor')" class="px-3 py-2 font-medium">Mentor</th>
                  <th v-if="isVisible('poc')" class="px-3 py-2 font-medium">POC</th>
                  <th v-if="isVisible('afcf')" class="px-3 py-2 font-medium">
                    AFCF admission handshake
                  </th>
                  <th v-if="isVisible('afcmf')" class="px-3 py-2 font-medium">
                    AFCMF graduation handshake
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr
                  v-for="(student, index) in filteredStudents"
                  :key="student.id"
                  :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
                >
                  <td v-if="isVisible('student')" class="px-3 py-2">
                    <NuxtLink
                      :to="`/campus/students/${student.id}`"
                      class="font-medium text-primary-700 underline-offset-2 hover:underline dark:text-primary-300"
                    >
                      {{ student.person_name || 'Campus student' }}
                    </NuxtLink>
                  </td>
                  <td v-if="isVisible('institution')" class="px-3 py-2">
                    {{ student.institution_name || student.institution || '—' }}
                  </td>
                  <td v-if="isVisible('campus')" class="px-3 py-2">
                    {{ student.campus || '—' }}
                  </td>
                  <td v-if="isVisible('course')" class="px-3 py-2">
                    {{ student.course || '—' }}
                  </td>
                  <td v-if="isVisible('admission_year')" class="px-3 py-2">
                    {{ student.admission_year ?? '—' }}
                  </td>
                  <td v-if="isVisible('year_on_campus')" class="px-3 py-2">
                    {{ student.year_on_campus ?? '—' }}
                  </td>
                  <td v-if="isVisible('level')" class="px-3 py-2">
                    {{ LEVEL_LABELS[student.level ?? ''] ?? student.level ?? '—' }}
                  </td>
                  <td v-if="isVisible('status')" class="px-3 py-2 capitalize">
                    {{ student.status }}
                  </td>
                  <td v-if="isVisible('branch')" class="px-3 py-2">
                    {{ student.branch_name || '—' }}
                  </td>
                  <td v-if="isVisible('mentor')" class="px-3 py-2">
                    <span v-if="student.mentor_name">{{ student.mentor_name }}</span>
                    <UBadge v-else color="warning" variant="subtle" size="xs">
                      Unpaired
                    </UBadge>
                  </td>
                  <td v-if="isVisible('poc')" class="px-3 py-2">
                    <span v-if="student.poc_name">{{ student.poc_name }}</span>
                    <UBadge v-else color="warning" variant="subtle" size="xs">
                      Unpaired
                    </UBadge>
                  </td>
                  <td v-if="isVisible('afcf')" class="px-3 py-2">
                    {{
                      AFCF_LABELS[student.afcf_handshake_status ?? ''] ??
                      student.afcf_handshake_status ??
                      '—'
                    }}
                  </td>
                  <td v-if="isVisible('afcmf')" class="px-3 py-2">
                    <UBadge
                      :color="student.afcmf_linked ? 'success' : 'neutral'"
                      variant="subtle"
                      size="xs"
                    >
                      {{ student.afcmf_linked ? 'Linked' : 'Not yet' }}
                    </UBadge>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </template>

      <template v-else-if="tab === 'forum'">
        <UCard>
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">
                Campus Forum sessions ({{ formatInt(sessions.length) }})
              </h2>
              <UButton
                to="/youth/campus-forum"
                size="xs"
                icon="i-lucide-presentation"
                label="Open Campus Forum"
              />
            </div>
          </template>
          <EmptyState
            v-if="sessions.length === 0"
            title="No Campus Forum sessions yet"
            description="Organise inter-campus games, mentorship, speaker sessions and interactive activities on the Campus Forum page."
          />
          <ul v-else class="divide-y divide-gray-100 text-sm dark:divide-gray-800">
            <li
              v-for="session in sessions"
              :key="session.id"
              class="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <div class="min-w-0">
                <p class="font-medium">{{ session.title }}</p>
                <p class="text-xs text-gray-500">
                  {{ shortDate(session.session_date) }} ·
                  {{ SESSION_LABELS[session.session_type] ?? session.session_type }}
                  <template v-if="session.category"> · {{ session.category }}</template>
                  <template v-if="session.branch_name">
                    · {{ session.branch_name }}</template
                  >
                  <template v-if="session.speaker_name">
                    · {{ session.speaker_name }}</template
                  >
                </p>
              </div>
              <div class="flex items-center gap-2">
                <UBadge color="info" variant="subtle" size="xs">
                  {{ formatInt(session.attendance_count ?? 0) }} attended
                </UBadge>
                <UBadge color="neutral" variant="subtle" size="xs">
                  {{ session.status }}
                </UBadge>
              </div>
            </li>
          </ul>
        </UCard>
      </template>

      <template v-else>
        <div class="mb-4 flex flex-wrap items-center justify-between gap-2">
          <p class="text-sm text-gray-500">
            Coaching classes with facilitators, timetable and attendance live in the
            coaching workspace.
          </p>
          <UButton
            to="/youth/trackers/coaching"
            size="sm"
            icon="i-lucide-book-open-check"
            label="Open WAEC / UTME coaching"
          />
        </div>
        <UCard>
          <template #header>
            <h2 class="text-sm font-semibold">
              Coaching programmes ({{ formatInt(programmes.length) }})
            </h2>
          </template>
          <EmptyState
            v-if="programmes.length === 0"
            title="No coaching programmes yet"
            description="Create WAEC/UTME coaching programmes, assign facilitators, build the timetable and mark attendance on the coaching workspace."
          />
          <div v-else class="overflow-x-auto">
            <table class="min-w-full text-left text-sm">
              <thead>
                <tr class="text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-3 py-2 font-medium">Programme</th>
                  <th class="px-3 py-2 font-medium">Exam</th>
                  <th class="px-3 py-2 font-medium">Year</th>
                  <th class="px-3 py-2 font-medium">Status</th>
                  <th class="px-3 py-2 font-medium">Scope note</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr v-for="programme in programmes" :key="programme.id">
                  <td class="px-3 py-2 font-medium">{{ programme.name }}</td>
                  <td class="px-3 py-2">
                    {{ EXAM_LABELS[programme.exam] ?? programme.exam }}
                  </td>
                  <td class="px-3 py-2">{{ programme.year ?? '—' }}</td>
                  <td class="px-3 py-2 capitalize">{{ programme.status }}</td>
                  <td class="px-3 py-2 text-xs text-gray-500">
                    {{ programme.scope_note || '—' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </template>
    </template>
  </div>
</template>
