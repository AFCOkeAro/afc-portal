<script setup lang="ts">
/**
 * Welfare dashboard (hub tab 1): visitors, celebrations, welfare cases.
 */
import type { JourneyFunnel } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface PaginatedResponse {
  data: Record<string, unknown>[]
  meta?: { total?: number }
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

const { data: counts } = await useAsyncData('welfare-dashboard-counts', async () => ({
  visitors: await countOf('/api/visitors'),
  celebrations: await countOf('/api/celebrations'),
  cases: await countOf('/api/welfare', { status: 'open' }),
  casesTotal: await countOf('/api/welfare'),
}))

const composition = computed(() => [
  { label: 'Visitors', value: counts.value?.visitors ?? 0, accent: 'blue' as const },
  { label: 'Celebrations', value: counts.value?.celebrations ?? 0, accent: 'violet' as const },
  { label: 'Open cases', value: counts.value?.cases ?? 0, accent: 'rose' as const },
])
const funnelSteps = computed(() =>
  (funnelData.value?.stages ?? []).map((stage) => ({
    label: String(stage.key ?? '').replace(/_/g, ' '),
    value: stage.visitors ?? 0,
  })),
)

const { data: funnelData } = await useAsyncData('welfare-dashboard-funnel', async () => {
  try {
    return await api.get<JourneyFunnel>('/api/visitors/funnel')
  } catch {
    return { stages: [] } as unknown as JourneyFunnel
  }
})

async function recent(url: string) {
  try {
    return await api.get<PaginatedResponse>(url, {
      query: { page: 1, limit: 5, sort: '-created_at' },
    })
  } catch {
    return { data: [] as Record<string, unknown>[] }
  }
}
const { data: recentVisitors } = await useAsyncData('welfare-dashboard-visitors', () =>
  recent('/api/visitors'),
)
const { data: recentCases } = await useAsyncData('welfare-dashboard-cases', () =>
  recent('/api/welfare'),
)
</script>

<template>
  <div>
    <PageHeader
      title="Welfare dashboard"
      description="Newcomers, celebrations and care cases — the lists stay one tab away."
    />
    <SectionHubTabs group="welfare" active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ScoreCard
            label="Visitors"
            :value=" counts?.visitors ?? '—' "
            accent="blue"
            to="/visitors"
          />
      <ScoreCard
            label="Celebrations"
            :value=" counts?.celebrations ?? '—' "
            accent="green"
            to="/celebrations"
          />
      <ScoreCard
            label="Open welfare cases"
            :value=" counts?.cases ?? '—' "
            :hint="`${ counts?.casesTotal ?? '—' } total`"
            accent="amber"
            to="/welfare?status=open"
          />
      <UCard>
        <p class="text-2xl font-bold tabular-nums">→</p>
        <p class="text-xs text-gray-500">Follow-up funnel lives on Visitors</p>
        <UButton
          to="/visitors?tab=funnel"
          size="xs"
          variant="ghost"
          label="Open funnel"
          class="mt-2"
        />
      </UCard>
    </div>

    <UCard class="mt-4">
      <template #header>
        <div class="flex items-baseline justify-between gap-2">
          <h2 class="text-sm font-semibold">Newcomer funnel</h2>
          <UButton
            to="/visitors?tab=funnel"
            size="xs"
            variant="ghost"
            label="Open funnel"
          />
        </div>
      </template>
      <FunnelBar :steps="funnelSteps" />
    </UCard>
    <UCard class="mt-4">
      <template #header>
        <h2 class="text-sm font-semibold">Caseload composition</h2>
      </template>
      <DonutChart :segments="composition" />
    </UCard>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <UCard>
        <template #header
          ><h2 class="text-sm font-semibold">Recent visitors</h2></template
        >
        <ul
          v-if="(recentVisitors?.data ?? []).length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentVisitors?.data ?? []"
            :key="String(row.id)"
            class="py-2 text-sm"
          >
            <span class="font-medium"
              >{{ String(row.visitor_first_name ?? '') }}
              {{ String(row.visitor_last_name ?? row.id) }}</span
            >
            <span class="ml-2 text-xs text-gray-500"
              >{{ String(row.status ?? '') }} · {{ String(row.visit_date ?? '') }}</span
            >
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No visitors yet.</p>
        <UButton
          to="/visitors"
          size="xs"
          variant="ghost"
          label="See all visitors"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <template #header
          ><h2 class="text-sm font-semibold">Recent welfare cases</h2></template
        >
        <ul
          v-if="(recentCases?.data ?? []).length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentCases?.data ?? []"
            :key="String(row.id)"
            class="py-2 text-sm"
          >
            <span class="font-medium">{{ String(row.case_ref ?? row.id) }}</span>
            <span class="ml-2 text-xs text-gray-500"
              >{{ String(row.status ?? '') }} · {{ String(row.category ?? '') }}</span
            >
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No welfare cases yet.</p>
        <UButton
          to="/welfare"
          size="xs"
          variant="ghost"
          label="See all cases"
          class="mt-2"
        />
      </UCard>
    </div>
  </div>
</template>
