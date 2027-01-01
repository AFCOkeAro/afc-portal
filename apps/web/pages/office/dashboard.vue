<script setup lang="ts">
/**
 * Church Office dashboard (hub tab 1): minutes, tasks, transfers, departments.
 *
 * Counts come from the scoped list endpoints (limit 1 → meta.total), so the
 * figures respect the same branch scope as the lists. No new backend.
 */
import { COLLECTIONS } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const canMinutes = computed(() => permissions.can(COLLECTIONS.officeMinutes, 'read'))
const canTransfers = computed(() => permissions.can(COLLECTIONS.transfers, 'read'))

interface PaginatedMeta {
  total?: number
}
interface PaginatedResponse {
  data: Record<string, unknown>[]
  meta?: PaginatedMeta
}

async function countOf(
  url: string,
  query: Record<string, unknown> = {},
): Promise<number | null> {
  try {
    const res = await api.get<PaginatedResponse>(url, {
      query: { page: 1, limit: 1, ...query },
    })
    return typeof res.meta?.total === 'number' ? res.meta.total : null
  } catch {
    return null
  }
}

/** Shared page scope (area > zone > branch); the reads narrow server-side. */
const pageScope = ref({ area: '', zone: '', branch: '' })
const scopeQuery = computed(() => ({
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
}))

const { data: counts } = await useAsyncData(
  'office-dashboard-counts',
  async () => ({
    minutes: await countOf('/api/minutes', scopeQuery.value),
    tasks: await countOf('/api/tasks', scopeQuery.value),
    openTasks: await countOf('/api/tasks', { ...scopeQuery.value, status: 'todo' }),
    transfers: await countOf('/api/transfers', scopeQuery.value),
    departments: await countOf('/api/departments', scopeQuery.value),
  }),
  { watch: [scopeQuery] },
)

const { data: recentTasksData } = await useAsyncData(
  'office-dashboard-tasks',
  async () => {
    try {
      return await api.get<PaginatedResponse>('/api/tasks', {
        query: { page: 1, limit: 5, sort: 'due_date', ...scopeQuery.value },
      })
    } catch {
      return { data: [] as Record<string, unknown>[] }
    }
  },
  { watch: [scopeQuery] },
)

const { data: recentMinutesData } = await useAsyncData(
  'office-dashboard-minutes',
  async () => {
    try {
      return await api.get<PaginatedResponse>('/api/minutes', {
        query: { page: 1, limit: 5, sort: '-meeting_date', ...scopeQuery.value },
      })
    } catch {
      return { data: [] as Record<string, unknown>[] }
    }
  },
  { watch: [scopeQuery] },
)

const recentTasks = computed(() => recentTasksData.value?.data ?? [])
const recentMinutes = computed(() => recentMinutesData.value?.data ?? [])

function taskTitle(row: Record<string, unknown>): string {
  return String(row.title ?? row.name ?? 'Untitled task')
}
function minutesTitle(row: Record<string, unknown>): string {
  return String(row.title ?? row.meeting_title ?? row.meeting_date ?? 'Meeting')
}
const OFFICE_BLOCKS = [
  { key: 'scorecards', label: 'Headline figures' },
  { key: 'minutes-pipeline', label: 'Minutes pipeline' },
  { key: 'tasks-pipeline', label: 'Tasks pipeline' },
  { key: 'transfers', label: 'Transfers path' },
  { key: 'departments', label: 'Departments path' },
  { key: 'tasks-due', label: 'Tasks due next' },
  { key: 'recent-minutes', label: 'Recent minutes' },
]
const officeLayout = useDashboardLayout(
  OFFICE_BLOCKS.map((b) => b.key),
  'office',
)
const customizing = ref(false)
</script>

<template>
  <div>
    <PageFilterBar v-model:scope="pageScope" class="mb-3" />
    <PageHeader
      title="Church Office dashboard"
      description="Minutes, tasks, transfers and departments — the lists stay one tab away."
    />
    <SectionHubTabs group="office" active="dashboard" />

    <div class="mb-4 flex flex-wrap gap-2" aria-label="Church Office quick actions">
      <PermissionGate :collection="COLLECTIONS.transfers" action="create">
        <UButton
          to="/transfers?new=1"
          size="sm"
          icon="i-lucide-arrow-right-left"
          label="Transfer"
        />
      </PermissionGate>
      <PermissionGate :collection="COLLECTIONS.leaveRequests" action="create">
        <UButton
          to="/leave?tab=requests&new=1"
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-calendar-range"
          label="Leave"
        />
      </PermissionGate>
      <PermissionGate :collection="COLLECTIONS.marriageMatters" action="create">
        <UButton
          to="/marriage?tab=matters&new=1"
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-heart"
          label="Marriage introduction"
        />
      </PermissionGate>
      <PermissionGate :collection="COLLECTIONS.funeralCases" action="create">
        <UButton
          to="/funerals?new=1"
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-cross"
          label="Funeral"
        />
      </PermissionGate>
      <PermissionGate :collection="COLLECTIONS.officeMinutes" action="create">
        <UButton
          to="/minutes?new=1"
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-notebook-text"
          label="Minutes"
        />
      </PermissionGate>
      <PermissionGate :collection="COLLECTIONS.tasks" action="create">
        <UButton
          to="/tasks?new=1"
          size="sm"
          color="neutral"
          variant="outline"
          icon="i-lucide-list-checks"
          label="Task"
        />
      </PermissionGate>
    </div>

    <div class="mb-3 flex justify-end">
      <UButton
        size="sm"
        :color="customizing ? 'primary' : 'neutral'"
        variant="soft"
        icon="i-lucide-layout-dashboard"
        :label="customizing ? 'Done' : 'Customize'"
        @click="customizing = !customizing"
      />
    </div>

    <DashboardCustomizePanel
      v-if="customizing"
      dashboard-key="office"
      :blocks="OFFICE_BLOCKS"
    />

    <div
      v-show="!officeLayout.isHidden('scorecards')"
      :style="{ order: officeLayout.rankOf('scorecards', 0) }"
      class="grid grid-cols-2 gap-3 xl:grid-cols-4"
    >
      <ScoreCard
        v-if="canMinutes"
        label="Meeting minutes"
        :value="counts?.minutes ?? '—'"
        accent="blue"
        to="/minutes"
      />
      <ScoreCard
        label="Open tasks"
        :value="counts?.openTasks ?? '—'"
        :hint="`${counts?.tasks ?? '—'} total`"
        accent="green"
        to="/tasks?status=todo"
      />
      <ScoreCard
        v-if="canTransfers"
        label="Monetary transfers"
        :value="counts?.transfers ?? '—'"
        accent="amber"
        to="/transfers"
      />
      <ScoreCard
        label="Departments"
        :value="counts?.departments ?? '—'"
        accent="rose"
        to="/departments"
      />
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <UCard
        v-if="canMinutes && !officeLayout.isHidden('minutes-pipeline')"
        :style="{ order: officeLayout.rankOf('minutes-pipeline', 1) }"
      >
        <template #header>
          <div class="flex items-baseline justify-between gap-2">
            <h2 class="text-sm font-semibold">Minutes pipeline</h2>
            <UButton to="/minutes" size="xs" variant="ghost" label="Open minutes" />
          </div>
        </template>
        <FunnelBar
          :steps="[
            { label: 'Recorded', value: counts?.minutes ?? 0, accent: 'blue' },
            {
              label: 'This month',
              value: recentMinutes.length,
              hint: 'Latest five on record',
              accent: 'green',
            },
          ]"
        />
        <UButton
          to="/minutes/new"
          size="xs"
          variant="soft"
          label="Record minutes"
          icon="i-lucide-plus"
          class="mt-3"
        />
      </UCard>
      <UCard
        v-show="!officeLayout.isHidden('tasks-pipeline')"
        :style="{ order: officeLayout.rankOf('tasks-pipeline', 2) }"
      >
        <template #header>
          <div class="flex items-baseline justify-between gap-2">
            <h2 class="text-sm font-semibold">Tasks pipeline</h2>
            <UButton to="/tasks" size="xs" variant="ghost" label="Open tasks" />
          </div>
        </template>
        <FunnelBar
          :steps="[
            { label: 'All tasks', value: counts?.tasks ?? 0, accent: 'amber' },
            { label: 'Open now', value: counts?.openTasks ?? 0, accent: 'rose' },
            {
              label: 'Due next',
              value: recentTasks.length,
              hint: 'Earliest due dates',
              accent: 'blue',
            },
          ]"
        />
        <UButton
          to="/tasks"
          size="xs"
          variant="soft"
          label="Work the queue"
          icon="i-lucide-list-checks"
          class="mt-3"
        />
      </UCard>
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <UCard
        v-if="canTransfers && !officeLayout.isHidden('transfers')"
        :style="{ order: officeLayout.rankOf('transfers', 3) }"
      >
        <template #header>
          <div class="flex items-baseline justify-between gap-2">
            <h2 class="text-sm font-semibold">Transfers path</h2>
            <UButton to="/transfers" size="xs" variant="ghost" label="Open transfers" />
          </div>
        </template>
        <ProgressMeter
          :segments="[
            {
              label: 'Transfers on record',
              value: counts?.transfers ?? 0,
              accent: 'amber',
            },
            {
              label: 'Departments holding them',
              value: counts?.departments ?? 0,
              accent: 'rose',
            },
          ]"
          :headline="String(counts?.transfers ?? '—')"
          hint="people moves in this scope"
        />
        <UButton
          to="/transfers"
          size="xs"
          variant="soft"
          label="Transfer person"
          icon="i-lucide-arrow-right-left"
          class="mt-3"
        />
      </UCard>
      <UCard
        v-show="!officeLayout.isHidden('departments')"
        :style="{ order: officeLayout.rankOf('departments', 4) }"
      >
        <template #header>
          <div class="flex items-baseline justify-between gap-2">
            <h2 class="text-sm font-semibold">Departments path</h2>
            <UButton
              to="/departments"
              size="xs"
              variant="ghost"
              label="Open departments"
            />
          </div>
        </template>
        <ProgressMeter
          :segments="[
            { label: 'Departments', value: counts?.departments ?? 0, accent: 'rose' },
            {
              label: 'Open tasks to staff',
              value: counts?.openTasks ?? 0,
              accent: 'green',
            },
          ]"
          :headline="String(counts?.departments ?? '—')"
          hint="ministries, groups and classes"
        />
        <UButton
          to="/departments"
          size="xs"
          variant="soft"
          label="Staff a department"
          icon="i-lucide-network"
          class="mt-3"
        />
      </UCard>
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <UCard
        v-show="!officeLayout.isHidden('tasks-due')"
        :style="{ order: officeLayout.rankOf('tasks-due', 5) }"
      >
        <template #header><h2 class="text-sm font-semibold">Tasks due next</h2></template>
        <ul
          v-if="recentTasks.length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentTasks"
            :key="String(row.id)"
            class="flex items-center justify-between gap-2 py-2 text-sm"
          >
            <span class="min-w-0 truncate font-medium">{{ taskTitle(row) }}</span>
            <span class="shrink-0 text-xs text-gray-500"
              >{{ String(row.status ?? '') }} · {{ String(row.due_date ?? '') }}</span
            >
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No tasks on record yet.</p>
        <UButton
          to="/tasks"
          size="xs"
          variant="ghost"
          label="See all tasks"
          class="mt-2"
        />
      </UCard>
      <UCard
        v-if="canMinutes && !officeLayout.isHidden('recent-minutes')"
        :style="{ order: officeLayout.rankOf('recent-minutes', 6) }"
      >
        <template #header><h2 class="text-sm font-semibold">Recent minutes</h2></template>
        <ul
          v-if="recentMinutes.length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentMinutes"
            :key="String(row.id)"
            class="flex items-center justify-between gap-2 py-2 text-sm"
          >
            <span class="min-w-0 truncate font-medium">{{ minutesTitle(row) }}</span>
            <span class="shrink-0 text-xs text-gray-500">{{
              String(row.meeting_date ?? '')
            }}</span>
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No minutes on record yet.</p>
        <UButton
          to="/minutes"
          size="xs"
          variant="ghost"
          label="See all minutes"
          class="mt-2"
        />
      </UCard>
    </div>
  </div>
</template>
