<script setup lang="ts">
/**
 * Worship dashboard (hub tab 1): Sunday school, churches, attendance, blessings.
 */
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface PaginatedResponse {
  data: Record<string, unknown>[]
  meta?: { total?: number }
}
/** Shared page scope (area > zone > branch); the reads narrow server-side. */
const pageScope = ref({ area: '', zone: '', branch: '' })
const scopeQuery = computed(() => ({
  ...(pageScope.value.area ? { area: pageScope.value.area } : {}),
  ...(pageScope.value.zone ? { zone: pageScope.value.zone } : {}),
  ...(pageScope.value.branch ? { branch: pageScope.value.branch } : {}),
}))

async function countOf(
  url: string,
  extra: Record<string, unknown> = {},
): Promise<number | null> {
  try {
    const res = await api.get<PaginatedResponse>(url, {
      query: { page: 1, limit: 1, ...extra, ...scopeQuery.value },
    })
    return typeof res.meta?.total === 'number' ? res.meta.total : null
  } catch {
    return null
  }
}

// Windows land on data (board convention): the imported worship history
// starts 2024-01-01, so default/current-month counts read as zero.
const HISTORY = { date_from: '2024-01-01' }
const BLESSING_HISTORY = { period: 'custom', date_from: '2024-01-01' }

const { data: counts } = await useAsyncData(
  'worship-dashboard-counts',
  async () => ({
    classes: await countOf('/api/sunday-school'),
    churches: await countOf('/api/branches'),
    sessions: await countOf('/api/attendance', HISTORY),
    services: await countOf('/api/services'),
    blessings: await countOf('/api/blessings', BLESSING_HISTORY),
  }),
  { watch: [scopeQuery] },
)

const composition = computed(() => [
  { label: 'Classes', value: counts.value?.classes ?? 0, accent: 'indigo' as const },
  { label: 'Services', value: counts.value?.sessions ?? 0, accent: 'green' as const },
  { label: 'Blessings', value: counts.value?.blessings ?? 0, accent: 'amber' as const },
  {
    label: 'Sunday services',
    value: counts.value?.services ?? 0,
    accent: 'violet' as const,
  },
  { label: 'Churches', value: counts.value?.churches ?? 0, accent: 'teal' as const },
])

async function recent(url: string, extra: Record<string, unknown> = {}) {
  try {
    return await api.get<PaginatedResponse>(url, {
      query: { page: 1, limit: 5, sort: '-created_at', ...extra, ...scopeQuery.value },
    })
  } catch {
    return { data: [] as Record<string, unknown>[] }
  }
}
const { data: recentSessions } = await useAsyncData(
  'worship-dashboard-sessions',
  () => recent('/api/attendance', HISTORY),
  { watch: [scopeQuery] },
)
const { data: recentBlessings } = await useAsyncData(
  'worship-dashboard-blessings',
  () => recent('/api/blessings', BLESSING_HISTORY),
  { watch: [scopeQuery] },
)
</script>

<template>
  <div>
    <PageHeader
      title="Worship dashboard"
      description="Classes, services, churches, attendance and blessings — the lists stay one tab away."
    />
    <SectionHubTabs group="worship" active="dashboard" />
    <PageFilterBar v-model:scope="pageScope" class="mb-3" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
      <ScoreCard
        label="Sunday school classes"
        :value="counts?.classes ?? '—'"
        accent="blue"
        to="/sunday-school"
      />
      <ScoreCard
        label="Sunday services"
        :value="counts?.services ?? '—'"
        accent="violet"
        to="/services"
      />
      <ScoreCard
        label="Attendance sessions"
        :value="counts?.sessions ?? '—'"
        accent="green"
        to="/attendance"
      />
      <ScoreCard
        label="Blessings"
        :value="counts?.blessings ?? '—'"
        accent="amber"
        to="/blessings"
      />
      <ScoreCard
        label="Churches (zones + branches)"
        :value="counts?.churches ?? '—'"
        accent="rose"
        to="/churches"
      />
    </div>

    <UCard class="mt-4">
      <template #header>
        <h2 class="text-sm font-semibold">Worship composition</h2>
      </template>
      <DonutChart :segments="composition" />
    </UCard>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <UCard>
        <template #header
          ><h2 class="text-sm font-semibold">Recent attendance</h2></template
        >
        <ul
          v-if="(recentSessions?.data ?? []).length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentSessions?.data ?? []"
            :key="String(row.id)"
            class="py-2 text-sm"
          >
            <span class="font-medium">{{
              String(row.title ?? row.service_type ?? row.id)
            }}</span>
            <span class="ml-2 text-xs text-gray-500">{{
              String(row.session_date ?? row.meeting_date ?? '')
            }}</span>
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No attendance sessions yet.</p>
        <UButton
          to="/attendance/report"
          size="xs"
          variant="ghost"
          label="Open reporting"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <template #header
          ><h2 class="text-sm font-semibold">Recent blessings</h2></template
        >
        <ul
          v-if="(recentBlessings?.data ?? []).length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentBlessings?.data ?? []"
            :key="String(row.id)"
            class="py-2 text-sm"
          >
            <span class="font-medium">{{ String(row.title ?? row.id) }}</span>
            <span class="ml-2 text-xs text-gray-500">{{ String(row.status ?? '') }}</span>
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No blessings yet.</p>
        <UButton
          to="/blessings"
          size="xs"
          variant="ghost"
          label="See all blessings"
          class="mt-2"
        />
      </UCard>
    </div>
  </div>
</template>
