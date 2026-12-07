<script setup lang="ts">
/**
 * Church Office dashboard (hub tab 1): minutes, tasks, transfers, departments.
 *
 * Counts come from the scoped list endpoints (limit 1 → meta.total), so the
 * figures respect the same branch scope as the lists. No new backend.
 */
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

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

const { data: counts } = await useAsyncData('office-dashboard-counts', async () => ({
  minutes: await countOf('/api/minutes'),
  tasks: await countOf('/api/tasks'),
  openTasks: await countOf('/api/tasks', { status: 'todo' }),
  transfers: await countOf('/api/transfers'),
  departments: await countOf('/api/departments'),
}))

const { data: recentTasksData } = await useAsyncData(
  'office-dashboard-tasks',
  async () => {
    try {
      return await api.get<PaginatedResponse>('/api/tasks', {
        query: { page: 1, limit: 5, sort: 'due_date' },
      })
    } catch {
      return { data: [] as Record<string, unknown>[] }
    }
  },
)

const { data: recentMinutesData } = await useAsyncData(
  'office-dashboard-minutes',
  async () => {
    try {
      return await api.get<PaginatedResponse>('/api/minutes', {
        query: { page: 1, limit: 5, sort: '-meeting_date' },
      })
    } catch {
      return { data: [] as Record<string, unknown>[] }
    }
  },
)

const recentTasks = computed(() => recentTasksData.value?.data ?? [])
const recentMinutes = computed(() => recentMinutesData.value?.data ?? [])

function taskTitle(row: Record<string, unknown>): string {
  return String(row.title ?? row.name ?? 'Untitled task')
}
function minutesTitle(row: Record<string, unknown>): string {
  return String(row.title ?? row.meeting_title ?? row.meeting_date ?? 'Meeting')
}
</script>

<template>
  <div>
    <PageHeader
      title="Church Office dashboard"
      description="Minutes, tasks, transfers and departments — the lists stay one tab away."
    />
    <SectionHubTabs group="office" active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.minutes ?? '—' }}</p>
        <p class="text-xs text-gray-500">Meeting minutes</p>
        <UButton
          to="/minutes"
          size="xs"
          variant="ghost"
          label="Open minutes"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.openTasks ?? '—' }}</p>
        <p class="text-xs text-gray-500">Open tasks · {{ counts?.tasks ?? '—' }} total</p>
        <UButton
          to="/tasks?status=todo"
          size="xs"
          variant="ghost"
          label="Open tasks"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.transfers ?? '—' }}</p>
        <p class="text-xs text-gray-500">Monetary transfers</p>
        <UButton
          to="/transfers"
          size="xs"
          variant="ghost"
          label="Open transfers"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.departments ?? '—' }}</p>
        <p class="text-xs text-gray-500">Departments</p>
        <UButton
          to="/departments"
          size="xs"
          variant="ghost"
          label="Open departments"
          class="mt-2"
        />
      </UCard>
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <UCard>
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
      <UCard>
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
