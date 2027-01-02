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
  {
    label: 'Secretaries',
    value: counts.value?.secretaries ?? 0,
    accent: 'blue' as const,
  },
])

interface AvsComparisonRow {
  branch: string
  branch_name: string
  zone: string | null
  actual_ministers: number
  secretary_ministers: number
  actual_teachers: number
  secretary_teachers: number
  actual_avs: number
  secretary_avs: number
  secretaries_total: number
}
interface AvsComparison {
  branches: AvsComparisonRow[]
  totals: Omit<AvsComparisonRow, 'branch' | 'branch_name' | 'zone'>
  active_locations: number
  total_locations: number
}

const { data: comparison } = await useAsyncData('outreach-dashboard-avs', async () => {
  try {
    const res = await api.get<{ data: AvsComparison }>('/api/reports/avs-dashboard')
    return res.data
  } catch {
    return null
  }
})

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
    >
      <template #actions>
        <UButton
          to="/avs-weekly-report"
          target="_blank"
          size="sm"
          icon="i-lucide-clipboard-check"
          label="Record weekly report"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="outreach" active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <ScoreCard
        label="Outreach locations"
        :value="counts?.locations ?? '—'"
        accent="blue"
        to="/avs"
      />
      <ScoreCard
        label="Secretaries"
        :value="counts?.secretaries ?? '—'"
        accent="blue"
        to="/avs?tab=secretaries"
      />
      <ScoreCard
        label="Visited (outreach list)"
        :value="counts?.locations ?? '—'"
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
      <template #header>
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 class="text-sm font-semibold">
              Secretaries who are Ministers / Teachers / AVS vs branch totals
            </h2>
            <p class="text-xs text-gray-500">
              Secretaries visiting active schools compared with the actual number of
              qualified members in each branch.
            </p>
          </div>
          <UButton
            to="/avs?tab=quarterly"
            size="xs"
            variant="ghost"
            label="Quarterly report"
          />
        </div>
      </template>
      <p v-if="!comparison" class="text-sm text-gray-500">
        Could not load the branch comparison.
      </p>
      <div v-else class="overflow-x-auto">
        <table
          v-table-standard
          class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800"
        >
          <thead>
            <tr
              class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
            >
              <th class="px-3 py-2 font-medium">Branch</th>
              <th class="px-3 py-2 font-medium text-right">Secretaries</th>
              <th class="px-3 py-2 font-medium text-right">Ministers (sec / actual)</th>
              <th class="px-3 py-2 font-medium text-right">Teachers (sec / actual)</th>
              <th class="px-3 py-2 font-medium text-right">AVS (sec / actual)</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="row in comparison.branches"
              :key="row.branch"
              class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <td class="px-3 py-2 font-medium">{{ row.branch_name }}</td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ row.secretaries_total }}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ row.secretary_ministers }} / {{ row.actual_ministers }}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ row.secretary_teachers }} / {{ row.actual_teachers }}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ row.secretary_avs }} / {{ row.actual_avs }}
              </td>
            </tr>
          </tbody>
          <tfoot class="border-t border-gray-200 dark:border-gray-800">
            <tr class="font-semibold">
              <td class="px-3 py-2">All branches</td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ comparison.totals.secretaries_total }}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ comparison.totals.secretary_ministers }} /
                {{ comparison.totals.actual_ministers }}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ comparison.totals.secretary_teachers }} /
                {{ comparison.totals.actual_teachers }}
              </td>
              <td class="px-3 py-2 text-right tabular-nums">
                {{ comparison.totals.secretary_avs }} /
                {{ comparison.totals.actual_avs }}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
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
