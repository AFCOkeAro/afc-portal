<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { DashboardData } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const canRecordAttendance = computed(
  () =>
    permissions.can(COLLECTIONS.attendanceSheets, 'read') ||
    permissions.can(COLLECTIONS.attendanceSessions, 'read'),
)

const pageScope = ref({ area: '', zone: '', branch: '' })
const pageTime = ref({ preset: 'month' as const, from: '', to: '' })

function presetWindow(preset: string): { from: string; to: string } {
  const today = new Date()
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  const start = new Date(today)
  if (preset === 'week') start.setDate(start.getDate() - start.getDay())
  else if (preset === 'month') start.setDate(1)
  else if (preset === 'quarter')
    start.setMonth(start.getMonth() - (start.getMonth() % 3), 1)
  else start.setMonth(0, 1)
  return { from: iso(start), to: iso(today) }
}

const dashboardQuery = computed(() => {
  const window =
    pageTime.value.preset === 'custom'
      ? { from: pageTime.value.from, to: pageTime.value.to }
      : presetWindow(pageTime.value.preset)
  return {
    ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
    ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
    ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
    ...(pageScope.value.bsc ? { bsc: pageScope.value.bsc } : {}),
    ...(pageScope.value.centre ? { centre: pageScope.value.centre } : {}),
    ...(window.from ? { date_from: window.from } : {}),
    ...(window.to ? { date_to: window.to } : {}),
  }
})

/**
 * Exact-record drill-downs (board Dec 2026): every card links to the list
 * that produced its number, carrying the current location scope (+ the
 * server-anchored attendance window for attendance cards) so the target
 * list shows the same records — never the unfiltered register.
 */
function linkQs(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value)
  }
  const text = search.toString()
  return text ? `?${text}` : ''
}

function scopeLinkParams(): Record<string, string | undefined> {
  return {
    area: pageScope.value.area || undefined,
    zone: pageScope.value.zone || undefined,
    branch: pageScope.value.branch || undefined,
    bsc: pageScope.value.bsc || undefined,
  }
}

const peopleCardLink = computed(
  () => `/people${linkQs({ status: 'active', ...scopeLinkParams() })}`,
)
const eventsCardLink = computed(
  () => `/events${linkQs({ branch: pageScope.value.branch || undefined })}`,
)
function attendanceCardLink(type?: string): string {
  return `/attendance${linkQs({
    tab: 'services',
    session_type: type,
    date_from: data.value?.window?.from,
    date_to: data.value?.window?.to,
    ...scopeLinkParams(),
  })}`
}
const devotionalCardLink = computed(() => attendanceCardLink('devotional'))
const visitorsCardLink = computed(
  () =>
    `/visitors${linkQs({
      status: 'open',
      area: pageScope.value.area || undefined,
      zone: pageScope.value.zone || undefined,
      branch: pageScope.value.branch || undefined,
    })}`,
)
const welfareCardLink = computed(
  () =>
    `/welfare${linkQs({
      status: 'open',
      branch: pageScope.value.branch || undefined,
    })}`,
)
const branchesCardLink = computed(
  () =>
    `/churches${linkQs({
      kind: 'branches',
      zone: pageScope.value.zone || undefined,
      branch: pageScope.value.branch || undefined,
    })}`,
)
const householdsCardLink = computed(() => `/households${linkQs(scopeLinkParams())}`)
const sundaySchoolCardLink = computed(
  () =>
    `/sunday-school${linkQs({
      status: 'active',
      branch: pageScope.value.branch || undefined,
    })}`,
)

const { data, pending, error, refresh } = await useAsyncData(
  'dashboard',
  () => api.get<DashboardData>('/api/dashboard', { query: dashboardQuery.value }),
  { watch: [dashboardQuery] },
)

/**
 * Dashboard anchors per prd-addendum-v4 §1 US-S2 + wireframes-v3 screen 2.
 * Every section is capability-gated (a volunteer sees no welfare section) and
 * every count drills into the filtered list that produced it (prd-expansion
 * §1 analytics-with-drill-down). Branch totals are scope-filtered server-side,
 * so a branch admin never sees cross-branch totals.
 */
const canWelfare = computed(() => permissions.can(COLLECTIONS.welfareCases, 'read'))
const canAttendance = computed(() =>
  permissions.can(COLLECTIONS.attendanceSessions, 'read'),
)
const canEvents = computed(() => permissions.can(COLLECTIONS.events, 'read'))
const canVisitors = computed(() => permissions.can(COLLECTIONS.visitors, 'read'))
const canHouseholds = computed(() => permissions.can(COLLECTIONS.households, 'read'))
const canPeople = computed(() => permissions.can(COLLECTIONS.people, 'read'))
const canSundaySchool = computed(() =>
  permissions.can(COLLECTIONS.sundaySchoolClasses, 'read'),
)
/**
 * Birthday/celebration visibility (AFC-577): staff-only, same scoping as
 * visitor follow-ups. The section reuses the follow-ups grant (visitors
 * read) rather than the celebrations grant so a volunteer -- who may read
 * celebrations but never follow-ups -- sees no birthday content at all.
 */
const canCelebrations = computed(() => canVisitors.value)
const canTasks = computed(() => permissions.can(COLLECTIONS.tasks, 'read'))

interface MyWorkTask {
  id: string
  title: string
  status?: string | null
  priority?: string | null
  due_date?: string | null
}
interface MyWorkFollowUp {
  id: string
  visitor_first_name?: string | null
  visitor_last_name?: string | null
  next_follow_up_date?: string | null
  phone?: string | null
  status?: string | null
}
const {
  data: myWork,
  pending: myWorkPending,
  refresh: refreshMyWork,
} = await useAsyncData(
  'dashboard-my-work',
  async () => {
    const scopeParams = {
      ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
      ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
      ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
    }
    let taskError = ''
    let followUpError = ''
    const [taskRows, followUpRows] = await Promise.all([
      canTasks.value
        ? api
            .get<{ data: MyWorkTask[] }>('/api/tasks', {
              query: {
                mine: '1',
                status: 'todo,in_progress,blocked',
                limit: 5,
                sort: 'due_date',
                ...scopeParams,
              },
            })
            .then((res) => res.data ?? [])
            .catch(() => {
              taskError = 'Could not load your assigned tasks.'
              return [] as MyWorkTask[]
            })
        : Promise.resolve([] as MyWorkTask[]),
      canVisitors.value
        ? api
            .get<{ data: MyWorkFollowUp[] }>('/api/visitors', {
              query: { status: 'follow_up', limit: 5, ...scopeParams },
            })
            .then((res) => res.data ?? [])
            .catch(() => {
              followUpError = 'Could not load visitor follow-ups.'
              return [] as MyWorkFollowUp[]
            })
        : Promise.resolve([] as MyWorkFollowUp[]),
    ])
    return { tasks: taskRows, followUps: followUpRows, taskError, followUpError }
  },
  {
    watch: [
      () => pageScope.value.area,
      () => pageScope.value.zone,
      () => pageScope.value.branch,
    ],
  },
)
function followUpName(row: MyWorkFollowUp): string {
  return (
    [row.visitor_first_name, row.visitor_last_name].filter(Boolean).join(' ') ||
    'Unnamed visitor'
  )
}

/* ---- Dashboard customization (board request Dec 2026): reorder, hide,
 * personal link cards. Persisted per browser via useDashboardLayout. ---- */
const BLOCK_KEYS = [
  'my-work',
  'overview',
  'attendance-events',
  'followups-welfare',
  'recent',
  'families',
  'sunday-school',
]
const BLOCK_LABELS: Record<string, string> = {
  'my-work': 'My work',
  overview: 'Overview cards',
  'attendance-events': 'Attendance & events',
  'followups-welfare': 'Follow-ups & welfare',
  recent: 'New joiners',
  families: 'Families',
  'sunday-school': 'Sunday school',
}
const layout = useDashboardLayout(BLOCK_KEYS, 'main')
const mainBlocks = BLOCK_KEYS.map((k) => ({ key: k, label: BLOCK_LABELS[k] ?? k }))
const customizing = ref(false)
const blockStyle = (key: string, fallback: number) => ({
  order: layout.rankOf(key, fallback),
})

const sections = computed(() => [
  ...(canTasks.value || canVisitors.value ? [{ id: 'my-work', label: 'My work' }] : []),
  { id: 'overview', label: 'Overview' },
  ...(canAttendance.value ? [{ id: 'attendance', label: 'Attendance' }] : []),
  ...(canEvents.value ? [{ id: 'events', label: 'Events' }] : []),
  { id: 'recent', label: 'New joiners' },
  ...(canVisitors.value ? [{ id: 'follow-ups', label: 'Follow-ups' }] : []),
  ...(canWelfare.value ? [{ id: 'welfare-with-scope', label: 'Welfare' }] : []),
  ...(canHouseholds.value ? [{ id: 'families', label: 'Families' }] : []),
  ...(canSundaySchool.value ? [{ id: 'sunday-school', label: 'Sunday school' }] : []),
  ...(canCelebrations.value ? [{ id: 'celebrations', label: 'Celebrations' }] : []),
])

const attendanceChange = computed(() => {
  const current = data.value?.metrics.attendanceCurrent ?? 0
  const prior = data.value?.metrics.attendancePrior ?? 0
  if (prior === 0) return current > 0 ? 'No prior period' : 'No attendance yet'
  const change = Math.round(((current - prior) / prior) * 100)
  return `${change >= 0 ? '+' : ''}${change}% vs prior 30 days`
})

const attendanceDelta = computed(() => {
  const current = data.value?.metrics.attendanceCurrent ?? 0
  const prior = data.value?.metrics.attendancePrior ?? 0
  if (prior === 0) return null
  return Math.round(((current - prior) / prior) * 1000) / 10
})

/** Per-service averages (board convention Dec 2026): each service type on
 * its own. Devotional is the headline; the rest render as sub-cards below. */
const devotionalAvg = computed(() => {
  const row = (data.value?.metrics.attendanceByType ?? []).find(
    (t: { type: string }) => t.type === 'devotional',
  )
  return row?.avg ?? null
})
const SERVICE_LABELS: Record<string, string> = {
  devotional: 'Devotional',
  revival_service: 'Evening (Revival)',
  sunday_school: 'Sunday School',
  elementary: 'Elementary',
  youth_service: 'Youth',
}
const serviceAverages = computed(() =>
  (data.value?.metrics.attendanceByType ?? []).map(
    (row: {
      type: string
      frequency: number
      avg: number | null
      priorAvg: number | null
    }) => ({
      type: row.type,
      label: SERVICE_LABELS[row.type] ?? row.type.replace(/_/g, ' '),
      frequency: row.frequency,
      avg: row.avg,
      priorAvg: row.priorAvg,
      delta:
        row.avg !== null && row.priorAvg !== null && row.priorAvg !== 0
          ? Math.round(((row.avg - row.priorAvg) / row.priorAvg) * 1000) / 10
          : null,
    }),
  ),
)

/** Trend points arrive per branch per date; the chart plots the daily totals. */
const trendByDate = computed((): Array<{ date: string; total: number }> => {
  const totals = new Map<string, number>()
  for (const point of data.value?.attendanceTrend ?? []) {
    totals.set(point.date, (totals.get(point.date) ?? 0) + point.total)
  }
  const rows: Array<{ date: string; total: number }> = []
  for (const [date, total] of totals.entries()) rows.push({ date, total })
  rows.sort((x, y) => (x.date < y.date ? -1 : 1))
  return rows
})
const trendLabels = computed((): string[] => {
  const labels: string[] = []
  for (const row of trendByDate.value) {
    const parsed = new Date(`${row.date}T00:00:00`)
    labels.push(
      Number.isNaN(parsed.getTime())
        ? row.date.slice(5)
        : parsed.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }),
    )
  }
  return labels
})
const trendValues = computed((): number[] => {
  const values: number[] = []
  for (const row of trendByDate.value) values.push(row.total)
  return values
})

function formatDateTime(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      })
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

function isBirthdayCelebration(item: { kind?: string; label?: string }): boolean {
  return item.kind === 'birthday' || String(item.label ?? '').toLowerCase() === 'birthday'
}

function isLimitedBirthdayCelebration(item: {
  kind?: string
  label?: string
  turning_age?: number | null
}): boolean {
  return isBirthdayCelebration(item) && item.turning_age == null
}

function birthdayWeekday(value: string): string {
  const date = new Date(`${String(value).slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? String(value).slice(0, 10)
    : date.toLocaleDateString(undefined, { weekday: 'long' })
}
</script>

<template>
  <div>
    <PageHeader
      title="Dashboard"
      :description="
        data
          ? `${data.scope.label} · ${data.scope.branchCount} branches in scope`
          : 'Loading the current picture.'
      "
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          :loading="pending"
          @click="refresh()"
        />
        <UButton
          size="sm"
          :color="customizing ? 'primary' : 'neutral'"
          variant="soft"
          icon="i-lucide-layout-dashboard"
          :label="customizing ? 'Done' : 'Customize'"
          @click="customizing = !customizing"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="dashboard" active="/dashboard" />

    <PageFilterBar
      v-model:scope="pageScope"
      v-model:time="pageTime"
      show-time
      show-centres
    />

    <div class="mb-4 flex flex-wrap gap-2" aria-label="Quick actions">
      <UButton
        v-if="canRecordAttendance"
        to="/attendance/weekly?kind=sunday&capture=1&locked=1"
        size="sm"
        icon="i-lucide-clipboard-plus"
        label="Record attendance"
      />
      <UButton
        v-if="permissions.can(COLLECTIONS.visitors, 'create')"
        to="/visitors?new=1"
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-user-plus"
        label="New visitor"
      />
      <UButton
        v-if="permissions.can(COLLECTIONS.people, 'create')"
        to="/people?new=1"
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-user"
        label="New person"
      />
      <UButton
        v-if="permissions.can(COLLECTIONS.households, 'create')"
        to="/households/new"
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-home"
        label="New household"
      />
      <UButton
        v-if="permissions.can(COLLECTIONS.tasks, 'create')"
        to="/tasks?new=1"
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-list-checks"
        label="New task"
      />
      <UButton
        v-if="permissions.can(COLLECTIONS.branchFinancialRecords, 'create')"
        to="/finance?tab=expenses&new=1"
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-receipt"
        label="Add expense"
      />
      <UButton
        v-if="permissions.can(COLLECTIONS.communications, 'create')"
        to="/communications/new"
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-send"
        label="New communication"
      />
      <UButton
        v-if="permissions.can(COLLECTIONS.eventRegistrations, 'update')"
        to="/events"
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-user-check"
        label="Registration / check-in"
      />
    </div>

    <SectionNav v-if="data && !error" :sections="sections" />

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the dashboard"
      :description="error.message"
    />

    <DashboardCustomizePanel
      v-if="customizing && data"
      dashboard-key="main"
      :blocks="mainBlocks"
    />

    <div v-else-if="pending" class="flex justify-center py-16">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else-if="data">
      <section
        v-if="canTasks || canVisitors"
        id="my-work"
        class="mb-8 scroll-mt-28"
        v-show="!layout.isHidden('my-work')"
        :style="blockStyle('my-work', 5)"
      >
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 class="text-base font-semibold" tabindex="-1">My work</h2>
            <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Assigned tasks and visitor follow-ups waiting on you.
            </p>
          </div>
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-refresh-cw"
            label="Refresh"
            :loading="myWorkPending"
            @click="refreshMyWork()"
          />
        </div>
        <div
          v-if="myWorkPending && !myWork"
          class="mt-3 flex items-center gap-2 text-sm text-gray-500"
          role="status"
        >
          <UIcon name="i-lucide-loader-circle" class="size-4 animate-spin" />
          Loading your work…
        </div>
        <div v-else class="mt-3 grid gap-4 lg:grid-cols-2">
          <UCard v-if="canTasks">
            <template #header>
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-sm font-semibold">My tasks</h3>
                <UButton
                  to="/tasks?mine=1"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  label="View all"
                />
              </div>
            </template>
            <UAlert
              v-if="myWork?.taskError"
              color="warning"
              variant="subtle"
              :description="myWork.taskError"
            />
            <p
              v-else-if="(myWork?.tasks ?? []).length === 0"
              class="text-sm text-gray-500"
            >
              No open tasks assigned to you.
            </p>
            <ul v-else class="divide-y divide-gray-100 text-sm dark:divide-gray-800">
              <li
                v-for="task in myWork?.tasks ?? []"
                :key="task.id"
                class="flex items-center justify-between gap-2 py-2"
              >
                <UButton
                  :to="`/tasks/${task.id}`"
                  color="neutral"
                  variant="link"
                  size="xs"
                  class="min-w-0 truncate px-0 text-left font-medium"
                  :label="task.title"
                />
                <span class="shrink-0 text-xs text-gray-500">
                  {{ task.due_date ?? task.status ?? '' }}
                </span>
              </li>
            </ul>
          </UCard>
          <UCard v-if="canVisitors">
            <template #header>
              <div class="flex items-center justify-between gap-2">
                <h3 class="text-sm font-semibold">Visitor follow-ups</h3>
                <UButton
                  to="/visitors?status=follow_up"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  label="View all"
                />
              </div>
            </template>
            <UAlert
              v-if="myWork?.followUpError"
              color="warning"
              variant="subtle"
              :description="myWork.followUpError"
            />
            <p
              v-else-if="(myWork?.followUps ?? []).length === 0"
              class="text-sm text-gray-500"
            >
              No visitor follow-ups waiting.
            </p>
            <ul v-else class="divide-y divide-gray-100 text-sm dark:divide-gray-800">
              <li
                v-for="row in myWork?.followUps ?? []"
                :key="row.id"
                class="flex items-center justify-between gap-2 py-2"
              >
                <UButton
                  :to="`/visitors/${row.id}`"
                  color="neutral"
                  variant="link"
                  size="xs"
                  class="min-w-0 truncate px-0 text-left font-medium"
                  :label="followUpName(row)"
                />
                <span class="shrink-0 text-xs text-gray-500">
                  {{ row.next_follow_up_date ?? row.status ?? '' }}
                </span>
              </li>
            </ul>
          </UCard>
        </div>
      </section>

      <section
        id="overview"
        class="scroll-mt-28"
        v-show="!layout.isHidden('overview')"
        :style="blockStyle('overview', 0)"
      >
        <h2 class="sr-only" tabindex="-1">Overview</h2>
        <div
          v-if="layout.state.value.customs.length > 0"
          class="grid grid-cols-2 gap-3 xl:grid-cols-4"
        >
          <ScoreCard
            v-for="card in layout.state.value.customs"
            :key="card.id"
            :label="card.label"
            :value="'Link'"
            :accent="card.accent"
            :to="card.to"
          />
        </div>
        <div class="grid grid-cols-2 gap-3 xl:grid-cols-4">
          <ScoreCard
            label="People"
            :value="data.metrics.people"
            hint="Active records in scope"
            accent="blue"
            :to="peopleCardLink"
          />
          <ScoreCard
            label="Upcoming events"
            :value="data.metrics.upcomingEvents"
            :hint="`${data.metrics.upcomingRegistrations} registrations`"
            accent="violet"
            :to="eventsCardLink"
          />
          <ScoreCard
            label="Devotional attendance · avg (30d)"
            :value="devotionalAvg ?? '—'"
            :hint="attendanceChange"
            :delta="attendanceDelta"
            delta-suffix="%"
            accent="green"
            :to="devotionalCardLink"
          />
          <ScoreCard
            v-if="canVisitors"
            label="Open follow-ups"
            :value="data.metrics.openFollowUps"
            hint="Visitors awaiting a next step"
            accent="amber"
            :to="visitorsCardLink"
          />
          <ScoreCard
            v-if="canWelfare"
            label="Open welfare"
            :value="data.metrics.openWelfare"
            hint="Open and in-progress cases"
            accent="rose"
            :to="welfareCardLink"
          />
          <ScoreCard
            label="Branches"
            :value="data.scope.branchCount"
            hint="Active branches in scope"
            accent="teal"
            :to="branchesCardLink"
          />
          <ScoreCard
            v-if="canHouseholds"
            label="Households"
            :value="data.metrics.households"
            :hint="`Avg ${Math.round(data.family.avg_members)} members`"
            accent="green"
            :to="householdsCardLink"
          />
          <ScoreCard
            v-if="canSundaySchool"
            label="Sunday school"
            :value="data.metrics.sundaySchoolClasses"
            :hint="`${data.metrics.sundaySchoolEnrolment} enrolled`"
            accent="indigo"
            :to="sundaySchoolCardLink"
          />
          <ScoreCard
            v-if="canCelebrations"
            label="Celebrations · 30 days"
            :value="data.metrics.upcomingCelebrations"
            hint="Birthdays and anniversaries"
            accent="amber"
            to="/celebrations"
          />
        </div>
      </section>
      <!-- Per-service averages (board convention Dec 2026): the headline is
           the Devotional average; each other service has its own sub-card. -->
      <div
        v-if="serviceAverages.length > 0 && !layout.isHidden('overview')"
        class="mt-4 grid grid-cols-2 gap-3 xl:grid-cols-5"
      >
        <ScoreCard
          v-for="service in serviceAverages"
          :key="service.type"
          :label="`${service.label} avg · 30d`"
          :value="service.avg ?? '—'"
          :hint="`×${service.frequency} sessions`"
          :delta="service.delta"
          delta-suffix="%"
          accent="green"
          :to="attendanceCardLink(service.type)"
        />
      </div>

      <section
        v-if="canPeople || canHouseholds"
        id="recent"
        class="mt-6 scroll-mt-28"
        v-show="!layout.isHidden('recent')"
        :style="blockStyle('recent', 3)"
      >
        <h2 class="text-base font-semibold">New registrations</h2>
        <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
          Newest active records in scope, by join date (membership date where the record
          carries one, else the day it was created).
        </p>
        <div class="mt-3 grid gap-6 lg:grid-cols-2">
          <div class="space-y-6">
            <CollapsibleCard
              v-if="canPeople"
              :empty="data.recentJoins.people.length === 0"
            >
              <template #header>
                <div class="flex items-center justify-between">
                  <h3 class="text-sm font-semibold">People</h3>
                  <UButton
                    :to="`/people${linkQs({ sort: 'recent', ...scopeLinkParams() })}`"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    label="View all"
                  />
                </div>
              </template>
              <p
                v-if="data.recentJoins.people.length === 0"
                class="text-sm text-gray-500"
              >
                No recent joins.
              </p>
              <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                <li v-for="person in data.recentJoins.people" :key="person.id">
                  <NuxtLink
                    :to="`/people/${person.id}`"
                    class="flex items-center justify-between gap-4 py-2 hover:text-primary-600"
                  >
                    <span class="min-w-0">
                      <span class="block truncate text-sm font-medium">{{
                        person.name
                      }}</span>
                      <span
                        class="block truncate text-xs text-gray-500 dark:text-gray-400"
                      >
                        {{ person.branch_name ?? 'No branch' }}
                      </span>
                    </span>
                    <span
                      class="shrink-0 text-xs tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{ formatDate(person.date) }}
                    </span>
                  </NuxtLink>
                </li>
              </ul>
            </CollapsibleCard>
            <CollapsibleCard
              v-if="data.recentJoins.households_visible"
              :empty="data.recentJoins.households.length === 0"
            >
              <template #header>
                <div class="flex items-center justify-between">
                  <h3 class="text-sm font-semibold">Families</h3>
                  <UButton
                    :to="householdsCardLink"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    label="View all"
                  />
                </div>
              </template>
              <p
                v-if="data.recentJoins.households.length === 0"
                class="text-sm text-gray-500"
              >
                No recent households.
              </p>
              <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                <li v-for="family in data.recentJoins.households" :key="family.id">
                  <NuxtLink
                    :to="`/households/${family.id}`"
                    class="flex items-center justify-between gap-4 py-2 hover:text-primary-600"
                  >
                    <span class="min-w-0">
                      <span class="block truncate text-sm font-medium">{{
                        family.name
                      }}</span>
                      <span
                        class="block truncate text-xs text-gray-500 dark:text-gray-400"
                      >
                        {{ family.branch_name ?? 'No branch' }}
                      </span>
                    </span>
                    <span
                      class="shrink-0 text-xs tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{ formatDate(family.date) }}
                    </span>
                  </NuxtLink>
                </li>
              </ul>
            </CollapsibleCard>
          </div>
          <div v-if="canCelebrations">
            <CollapsibleCard
              id="celebrations"
              class="scroll-mt-28 h-full"
              :empty="data.upcomingCelebrations.length === 0"
            >
              <template #header>
                <div class="flex items-center justify-between">
                  <h2 class="text-base font-semibold" tabindex="-1">
                    Upcoming birthdays &amp; anniversaries
                  </h2>
                  <UButton
                    to="/celebrations"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    label="All"
                  />
                </div>
              </template>
              <EmptyState
                v-if="data.upcomingCelebrations.length === 0"
                title="Nothing in the next 30 days"
                description="No birthdays or anniversaries fall inside the window."
              />
              <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                <li
                  v-for="item in data.upcomingCelebrations"
                  :key="`${item.kind}-${item.id}-${item.date}`"
                  class="py-3 first:pt-0 last:pb-0"
                >
                  <NuxtLink
                    :to="item.href"
                    class="flex items-start justify-between gap-3"
                  >
                    <div class="min-w-0">
                      <p class="text-sm font-medium">{{ item.name }}</p>
                      <p
                        v-if="!isLimitedBirthdayCelebration(item)"
                        class="text-xs text-gray-500 dark:text-gray-400"
                      >
                        {{ item.label
                        }}{{
                          item.turning_age !== null && item.turning_age !== undefined
                            ? isBirthdayCelebration(item)
                              ? ` · turns ${item.turning_age}`
                              : ` · ${item.turning_age} yr${item.turning_age === 1 ? '' : 's'} married`
                            : ''
                        }}
                        · {{ item.branch_name || 'No branch' }}
                      </p>
                    </div>
                    <span
                      class="whitespace-nowrap text-xs tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{
                        isLimitedBirthdayCelebration(item)
                          ? birthdayWeekday(item.date)
                          : formatDate(item.date)
                      }}
                    </span>
                  </NuxtLink>
                </li>
              </ul>
            </CollapsibleCard>
          </div>
        </div>
      </section>

      <div
        v-if="canAttendance || canEvents"
        class="mt-6 grid gap-6 xl:grid-cols-3"
        v-show="!layout.isHidden('attendance-events')"
        :style="blockStyle('attendance-events', 1)"
      >
        <CollapsibleCard
          v-if="canAttendance"
          id="attendance"
          class="scroll-mt-28 xl:col-span-2"
          :empty="data.attendanceTrend.length === 0"
        >
          <template #header>
            <div class="flex items-center justify-between">
              <h2 class="text-base font-semibold">Attendance trend</h2>
              <span class="text-xs text-gray-500 dark:text-gray-400">Last 12 weeks</span>
            </div>
          </template>

          <EmptyState
            v-if="data.attendanceTrend.length === 0"
            title="No attendance recorded yet"
            description="Capture a session to start the trend."
          >
            <UButton class="mt-4" to="/attendance" label="Go to attendance" />
          </EmptyState>

          <TrendChart
            v-else
            :series="[{ label: 'Attendance', values: trendValues, accent: 'green' }]"
            :labels="trendLabels"
          />
        </CollapsibleCard>

        <CollapsibleCard
          v-if="canEvents"
          id="events"
          class="scroll-mt-28"
          :empty="data.upcomingEvents.length === 0"
        >
          <template #header>
            <div class="flex items-center justify-between">
              <h2 class="text-base font-semibold" tabindex="-1">Next events</h2>
              <UButton
                :to="eventsCardLink"
                color="neutral"
                variant="ghost"
                size="xs"
                label="All"
              />
            </div>
          </template>
          <EmptyState
            v-if="data.upcomingEvents.length === 0"
            title="Nothing scheduled"
            description="No published events in the coming weeks."
          />
          <ul v-else class="space-y-3">
            <li v-for="event in data.upcomingEvents" :key="event.id">
              <NuxtLink
                :to="`/events/${event.id}`"
                class="block rounded-lg p-2 hover:bg-gray-50 dark:hover:bg-gray-900"
              >
                <p class="text-sm font-medium">{{ event.title }}</p>
                <p class="text-xs text-gray-500 dark:text-gray-400">
                  {{ formatDateTime(event.start_at) }} ·
                  {{ event.registered_count }} registered
                </p>
              </NuxtLink>
            </li>
          </ul>
        </CollapsibleCard>
      </div>

      <div
        v-if="canVisitors || canWelfare"
        class="mt-6 grid gap-6 xl:grid-cols-2"
        v-show="!layout.isHidden('followups-welfare')"
        :style="blockStyle('followups-welfare', 2)"
      >
        <CollapsibleCard
          v-if="canVisitors"
          id="follow-ups"
          class="scroll-mt-28"
          :empty="data.followUps.length === 0"
        >
          <template #header>
            <div class="flex items-center justify-between">
              <h2 class="text-base font-semibold" tabindex="-1">Follow-ups</h2>
              <UButton
                :to="visitorsCardLink"
                color="neutral"
                variant="ghost"
                size="xs"
                label="All"
              />
            </div>
          </template>
          <EmptyState
            v-if="data.followUps.length === 0"
            title="No open follow-ups"
            description="Every visitor has a next step recorded."
          />
          <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
            <li
              v-for="visitor in data.followUps"
              :key="visitor.id"
              class="py-3 first:pt-0 last:pb-0"
            >
              <NuxtLink
                :to="`/visitors/${visitor.id}`"
                class="flex items-start justify-between gap-3"
              >
                <div>
                  <p class="text-sm font-medium">
                    {{ visitor.visitor_first_name }} {{ visitor.visitor_last_name }}
                  </p>
                  <p class="text-xs text-gray-500 dark:text-gray-400">
                    Visited {{ formatDate(visitor.visit_date) }} ·
                    {{ visitor.branch_name || 'No branch' }}
                  </p>
                </div>
                <UBadge color="warning" variant="subtle">{{
                  visitor.status.replace(/_/g, ' ')
                }}</UBadge>
              </NuxtLink>
            </li>
          </ul>
        </CollapsibleCard>

        <CollapsibleCard
          v-if="canWelfare"
          id="welfare-with-scope"
          class="scroll-mt-28"
          :empty="data.welfareCases.length === 0"
        >
          <template #header>
            <div class="flex items-center justify-between">
              <h2 class="text-base font-semibold" tabindex="-1">Welfare cases</h2>
              <UButton
                to="/welfare"
                color="neutral"
                variant="ghost"
                size="xs"
                label="All"
              />
            </div>
          </template>
          <EmptyState
            v-if="data.welfareCases.length === 0"
            title="No open cases"
            description="No welfare case needs attention right now."
          />
          <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
            <li
              v-for="welfareCase in data.welfareCases"
              :key="welfareCase.id"
              class="py-3 first:pt-0 last:pb-0"
            >
              <NuxtLink
                :to="`/welfare/${welfareCase.id}`"
                class="flex items-start justify-between gap-3"
              >
                <div>
                  <p class="font-mono text-xs font-medium">{{ welfareCase.case_ref }}</p>
                  <p class="text-xs text-gray-500 dark:text-gray-400">
                    {{ welfareCase.category }} ·
                    {{ welfareCase.branch_name || 'No branch' }}
                  </p>
                </div>
                <UBadge color="warning" variant="subtle">{{
                  (welfareCase.status ?? 'open').replace(/_/g, ' ')
                }}</UBadge>
              </NuxtLink>
            </li>
          </ul>
        </CollapsibleCard>
      </div>

      <div
        v-if="canHouseholds || canSundaySchool"
        class="mt-6 grid gap-6 xl:grid-cols-2"
        v-show="!layout.isHidden('families')"
        :style="blockStyle('families', 4)"
      >
        <CollapsibleCard v-if="canHouseholds" id="families" class="scroll-mt-28">
          <template #header>
            <div class="flex items-center justify-between">
              <h2 class="text-base font-semibold" tabindex="-1">Families</h2>
              <UButton
                to="/households"
                color="neutral"
                variant="ghost"
                size="xs"
                label="All"
              />
            </div>
          </template>
          <dl class="grid grid-cols-3 gap-2 text-center">
            <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
              <dt class="text-xs text-gray-500 dark:text-gray-400">Households</dt>
              <dd class="text-xl font-semibold tabular-nums">
                {{ data.family.households }}
              </dd>
            </div>
            <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
              <dt class="text-xs text-gray-500 dark:text-gray-400">Avg members</dt>
              <dd class="text-xl font-semibold tabular-nums">
                {{ Math.round(data.family.avg_members) }}
              </dd>
            </div>
            <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
              <dt class="text-xs text-gray-500 dark:text-gray-400">Unlinked</dt>
              <dd class="text-xl font-semibold tabular-nums">
                {{ data.family.unlinked_people }}
              </dd>
            </div>
          </dl>
          <div class="mt-3 flex flex-wrap gap-2">
            <UButton
              to="/households"
              color="neutral"
              variant="outline"
              size="xs"
              label="Browse households"
            />
            <UButton
              to="/people?household=unlinked"
              color="neutral"
              variant="outline"
              size="xs"
              label="Unlinked people"
            />
          </div>
          <p class="mt-3 text-xs text-gray-500 dark:text-gray-400">
            Same figures as the people summary — scoped to your branches.
          </p>
        </CollapsibleCard>

        <CollapsibleCard
          v-if="canSundaySchool"
          id="sunday-school"
          class="scroll-mt-28"
          :empty="
            data.sundaySchoolClasses.length === 0 &&
            data.sundaySchoolSessions.length === 0
          "
        >
          <template #header>
            <div class="flex items-center justify-between">
              <h2 class="text-base font-semibold" tabindex="-1">Sunday school</h2>
              <div class="flex gap-1">
                <UButton
                  to="/sunday-school"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  label="Classes"
                />
                <UButton
                  to="/attendance"
                  color="neutral"
                  variant="ghost"
                  size="xs"
                  label="Sessions"
                />
              </div>
            </div>
          </template>
          <dl class="grid grid-cols-2 gap-2 text-center">
            <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
              <dt class="text-xs text-gray-500 dark:text-gray-400">Classes</dt>
              <dd class="text-xl font-semibold tabular-nums">
                {{ data.sundaySchool.classes }}
              </dd>
            </div>
            <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
              <dt class="text-xs text-gray-500 dark:text-gray-400">Enrolled</dt>
              <dd class="text-xl font-semibold tabular-nums">
                {{ data.sundaySchool.enrolment }}
              </dd>
            </div>
          </dl>
          <EmptyState
            v-if="
              data.sundaySchoolClasses.length === 0 &&
              data.sundaySchoolSessions.length === 0
            "
            title="No classes yet"
            description="No active Sunday School classes in scope."
          />
          <ul v-else-if="data.sundaySchoolClasses.length > 0" class="mt-3 space-y-2">
            <li
              v-for="sundayClass in data.sundaySchoolClasses"
              :key="sundayClass.id"
              class="flex items-center justify-between gap-3 rounded-lg p-2 hover:bg-gray-50 dark:hover:bg-gray-900"
            >
              <div>
                <NuxtLink
                  :to="`/sunday-school/${sundayClass.id}`"
                  class="text-sm font-medium hover:text-primary-600"
                >
                  {{ sundayClass.class_name }}
                </NuxtLink>
                <p class="text-xs text-gray-500 dark:text-gray-400">
                  {{ sundayClass.branch_name || 'Area class' }}
                </p>
              </div>
              <span class="text-xs tabular-nums text-gray-500 dark:text-gray-400">
                {{ sundayClass.students_count ?? 0 }} enrolled
              </span>
            </li>
          </ul>
          <ul
            v-if="data.sundaySchoolSessions.length > 0"
            class="mt-3 divide-y divide-gray-100 dark:divide-gray-800"
          >
            <li
              v-for="session in data.sundaySchoolSessions"
              :key="session.id"
              class="py-2 first:pt-0 last:pb-0"
            >
              <NuxtLink
                :to="`/attendance/${session.id}`"
                class="flex items-center justify-between gap-3"
              >
                <p class="text-xs text-gray-500 dark:text-gray-400">
                  {{ formatDate(session.session_date) }} ·
                  {{ session.branch_name || 'No branch' }}
                </p>
                <span class="text-xs tabular-nums">{{ session.total }}</span>
              </NuxtLink>
            </li>
          </ul>
        </CollapsibleCard>
      </div>
    </template>
  </div>
</template>
