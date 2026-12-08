<script setup lang="ts">
/**
 * Outreach dashboard (hub tab 1): AVS mission fields + outreach list.
 */
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface PaginatedResponse {
  data: Record<string, unknown>[]
  meta?: { total?: number }
}
async function countOf(url: string): Promise<number | null> {
  try {
    const res = await api.get<PaginatedResponse>(url, { query: { page: 1, limit: 1 } })
    return typeof res.meta?.total === 'number' ? res.meta.total : null
  } catch {
    return null
  }
}

const { data: counts } = await useAsyncData('outreach-dashboard-counts', async () => ({
  locations: await countOf('/api/outreach-locations'),
  secretaries: await countOf('/api/outreach-secretaries'),
}))

const composition = computed(() => [
  { label: 'Locations', value: counts.value?.locations ?? 0, accent: 'teal' as const },
  { label: 'Secretaries', value: counts.value?.secretaries ?? 0, accent: 'blue' as const },
])

const { data: recentLocations } = await useAsyncData(
  'outreach-dashboard-recent',
  async () => {
    try {
      return await api.get<PaginatedResponse>('/api/outreach-locations', {
        query: { page: 1, limit: 5, sort: '-created_at' },
      })
    } catch {
      return { data: [] as Record<string, unknown>[] }
    }
  },
)
</script>

<template>
  <div>
    <PageHeader
      title="Outreach dashboard"
      description="Mission fields and secretaries — the AVS lists stay one tab away."
    />
    <SectionHubTabs group="outreach" active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <ScoreCard
            label="Outreach locations"
            :value=" counts?.locations ?? '—' "
            accent="blue"
            to="/avs"
          />
      <ScoreCard
            label="Secretaries"
            :value=" counts?.secretaries ?? '—' "
            accent="blue"
            to="/avs?tab=secretaries"
          />
      <ScoreCard
            label="Visited (outreach list)"
            :value=" counts?.locations ?? '—' "
            accent="green"
            to="/avs"
          />
    </div>

    <UCard class="mt-4">
      <template #header>
        <h2 class="text-sm font-semibold">Outreach composition</h2>
      </template>
      <DonutChart :segments="composition" />
    </UCard>

    <UCard class="mt-4">
      <template #header><h2 class="text-sm font-semibold">Recent locations</h2></template>
      <ul
        v-if="(recentLocations?.data ?? []).length > 0"
        class="divide-y divide-gray-100 dark:divide-gray-800"
      >
        <li
          v-for="row in recentLocations?.data ?? []"
          :key="String(row.id)"
          class="flex items-center justify-between gap-2 py-2 text-sm"
        >
          <span class="font-medium">{{ String(row.name ?? row.id) }}</span>
          <span class="text-xs text-gray-500"
            >{{ String(row.kind ?? row.location_type ?? '') }} ·
            {{ String(row.branch_name ?? row.branch ?? '') }}</span
          >
        </li>
      </ul>
      <p v-else class="py-2 text-sm text-gray-500">No outreach locations yet.</p>
      <UButton to="/avs" size="xs" variant="ghost" label="See all" class="mt-2" />
    </UCard>
  </div>
</template>
