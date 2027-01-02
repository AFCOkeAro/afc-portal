<script setup lang="ts">
/**
 * Office Management hub (restructure Phase 2).
 *
 * One tabbed workspace over the Church Office management registers: tasks,
 * transfers, leave requests, minutes, marriage cases and funerals. Each tab
 * keeps its own read gate and opens its full register; the summary reads only
 * the endpoints the session is already allowed to list.
 */
import { COLLECTIONS, type CollectionName, type PermissionAction } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

type ManagementTab = 'tasks' | 'transfers' | 'leave' | 'minutes' | 'marriage' | 'funerals'

interface ManagerTab {
  id: ManagementTab
  label: string
  description: string
  icon: string
  endpoint: string
  to: string
  requires: readonly [CollectionName, PermissionAction]
}

const ALL_TABS: ManagerTab[] = [
  {
    id: 'tasks',
    label: 'Tasks',
    description: 'Assigned work, due dates and the church office task queue.',
    icon: 'i-lucide-list-checks',
    endpoint: '/api/tasks',
    to: '/tasks',
    requires: [COLLECTIONS.tasks, 'read'],
  },
  {
    id: 'transfers',
    label: 'Transfers',
    description: 'Domestic and outside-area member transfers and their trail.',
    icon: 'i-lucide-arrow-right-left',
    endpoint: '/api/transfers',
    to: '/transfers',
    requires: [COLLECTIONS.transfers, 'read'],
  },
  {
    id: 'leave',
    label: 'Leave requests',
    description: 'Leave requests, approvals and staff time-off balances.',
    icon: 'i-lucide-calendar-days',
    endpoint: '/api/leave-requests',
    to: '/leave',
    requires: [COLLECTIONS.leaveRequests, 'read'],
  },
  {
    id: 'minutes',
    label: 'Minutes',
    description: 'Meeting records, actions and office minutes history.',
    icon: 'i-lucide-notebook-text',
    endpoint: '/api/minutes',
    to: '/minutes',
    requires: [COLLECTIONS.officeMinutes, 'read'],
  },
  {
    id: 'marriage',
    label: 'Marriage cases',
    description: 'Marriage matters, counselling pipeline and conducted report.',
    icon: 'i-lucide-heart',
    endpoint: '/api/marriage-cases',
    to: '/marriage',
    requires: [COLLECTIONS.marriageCases, 'read'],
  },
  {
    id: 'funerals',
    label: 'Funerals',
    description: 'Funeral cases, paper trail, programme and attendance.',
    icon: 'i-lucide-cross',
    endpoint: '/api/funerals',
    to: '/funerals',
    requires: [COLLECTIONS.funeralCases, 'read'],
  },
]

const api = useApi()
const permissions = usePermissions()
const route = useRoute()
const router = useRouter()

const availableTabs = computed(() =>
  ALL_TABS.filter((entry: ManagerTab) => permissions.can(...entry.requires)),
)
const activeTab = computed<ManagementTab>(() => {
  const raw = route.query.tab
  const value = Array.isArray(raw) ? raw[0] : raw
  return availableTabs.value.some((entry: ManagerTab) => entry.id === value)
    ? (value as ManagementTab)
    : (availableTabs.value[0]?.id ?? 'tasks')
})

function selectTab(id: ManagementTab): void {
  void router.replace({ query: { ...route.query, tab: id } })
}

function recordLink(row: Record<string, unknown>): string {
  const id = encodeURIComponent(String(row.id ?? ''))
  const tab = current.value?.id
  if (tab === 'tasks') return `/tasks/${id}`
  if (tab === 'transfers') return `/transfers/${id}`
  if (tab === 'minutes') return `/minutes/${id}`
  if (tab === 'marriage') return `/marriage/${id}`
  if (tab === 'funerals') return `/funerals/${id}`
  return current.value?.to ?? '/'
}

interface Summary {
  count: number | null
  recent: Array<Record<string, unknown>>
}

const { data, pending, error, refresh } = await useAsyncData(
  'office-management-tabs',
  async () => {
    const entries = await Promise.all(
      availableTabs.value.map(
        async (entry: ManagerTab): Promise<[ManagementTab, Summary]> => {
          try {
            const res = await api.get<{
              data: Array<Record<string, unknown>>
              meta?: { total?: number; filter_count?: number }
            }>(entry.endpoint, { query: { page: 1, limit: 5 } })
            return [
              entry.id,
              {
                count: res.meta?.total ?? res.meta?.filter_count ?? res.data?.length ?? 0,
                recent: res.data ?? [],
              },
            ]
          } catch {
            return [entry.id, { count: null, recent: [] }]
          }
        },
      ),
    )
    return Object.fromEntries(entries) as Partial<Record<ManagementTab, Summary>>
  },
)

const summaries = computed<Partial<Record<ManagementTab, Summary>>>(
  () => data.value ?? {},
)
const current = computed(
  () =>
    availableTabs.value.find((entry: ManagerTab) => entry.id === activeTab.value) ?? null,
)
const currentSummary = computed<Summary>(
  () => summaries.value?.[activeTab.value] ?? { count: null, recent: [] },
)
const totalSummary = computed(() => {
  const values = availableTabs.value.map(
    (entry: ManagerTab) => summaries.value?.[entry.id]?.count,
  )
  return values.every(
    (value: number | null | undefined) => value === null || value === undefined,
  )
    ? null
    : values.reduce(
        (sum: number, value: number | null | undefined) => sum + (value ?? 0),
        0,
      )
})

function rowTitle(row: Record<string, unknown>): string {
  return String(
    row.title ??
      row.meeting_title ??
      row.deceased_display ??
      row.deceased_name ??
      row.requester_name ??
      row.person_name ??
      row.name ??
      row.id ??
      'Untitled record',
  )
}

function rowMeta(row: Record<string, unknown>): string {
  const parts = [
    row.status,
    row.stage,
    row.due_date,
    row.effective_date,
    row.start_date,
    row.meeting_date,
    row.funeral_date,
    row.created_at,
  ]
    .filter(
      (value) => value !== null && value !== undefined && String(value).trim() !== '',
    )
    .map((value) => String(value).slice(0, 10))
  return [...new Set(parts)].slice(0, 3).join(' · ')
}
</script>

<template>
  <div>
    <PageHeader
      title="Office Management"
      description="Tasks, transfers, leave, minutes, marriage and funerals in one tabbed Church Office workspace."
    >
      <template #actions>
        <UButton
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          label="Refresh"
          :loading="pending"
          @click="refresh()"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="office" active="/office/management" />

    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not load office management summaries"
      :description="error.message"
    />

    <div class="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ScoreCard
        label="Office records in scope"
        :value="totalSummary ?? '—'"
        accent="blue"
      />
      <ScoreCard label="Management tabs" :value="availableTabs.length" accent="green" />
      <ScoreCard
        :label="current?.label ?? 'Current tab'"
        :value="currentSummary.count ?? '—'"
        accent="amber"
      />
      <ScoreCard
        label="Recent items shown"
        :value="currentSummary.recent.length"
        accent="violet"
      />
    </div>

    <div
      v-if="availableTabs.length > 0"
      class="mb-3 flex flex-wrap gap-2"
      aria-label="Open registers directly"
    >
      <UButton
        v-for="entry in availableTabs"
        :key="`direct-${entry.id}`"
        :to="entry.to"
        size="sm"
        color="neutral"
        variant="outline"
        :icon="entry.icon"
        :label="`Open ${entry.label}`"
      />
    </div>

    <nav
      v-if="availableTabs.length > 0"
      aria-label="Office management sections"
      class="mb-4 flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
    >
      <UButton
        v-for="entry in availableTabs"
        :key="entry.id"
        size="sm"
        :icon="entry.icon"
        :variant="activeTab === entry.id ? 'soft' : 'ghost'"
        :color="activeTab === entry.id ? 'primary' : 'neutral'"
        :label="`${entry.label} (${summaries?.[entry.id]?.count ?? '—'})`"
        @click="selectTab(entry.id)"
      />
    </nav>

    <EmptyState
      v-if="availableTabs.length === 0"
      title="No office management registers"
      description="Your account does not hold read access to tasks, transfers, leave, minutes, marriage cases or funerals."
    />

    <UCard v-else-if="current">
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-base font-semibold">{{ current.label }}</h2>
            <p class="mt-0.5 text-xs text-gray-500">{{ current.description }}</p>
          </div>
          <UButton
            :to="current.to"
            color="neutral"
            variant="outline"
            size="xs"
            icon="i-lucide-arrow-up-right"
            :label="`Open ${current.label.toLowerCase()}`"
          />
        </div>
      </template>

      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-8"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <p v-else-if="currentSummary.count === null" class="text-sm text-gray-500">
        This register could not be read for your account right now.
      </p>
      <template v-else>
        <div class="mb-3 flex items-baseline gap-2">
          <p class="text-2xl font-semibold tabular-nums">{{ currentSummary.count }}</p>
          <p class="text-xs text-gray-500">
            record{{ currentSummary.count === 1 ? '' : 's' }} in scope
          </p>
        </div>
        <p v-if="currentSummary.recent.length === 0" class="text-sm text-gray-500">
          No records yet. Open {{ current.label.toLowerCase() }} to add the first one.
        </p>
        <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
          <li v-for="row in currentSummary.recent" :key="String(row.id)">
            <NuxtLink
              :to="recordLink(row)"
              class="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <span class="min-w-0">
                <span
                  class="block truncate text-sm font-medium text-gray-900 dark:text-white"
                >
                  {{ rowTitle(row) }}
                </span>
                <span class="text-xs text-gray-500 dark:text-gray-400">
                  {{ rowMeta(row) || 'Open for details' }}
                </span>
              </span>
              <UIcon name="i-lucide-chevron-right" class="size-4 text-gray-400" />
            </NuxtLink>
          </li>
        </ul>
      </template>
    </UCard>
  </div>
</template>
