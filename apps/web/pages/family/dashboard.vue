<script setup lang="ts">
/**
 * Family dashboard (hub tab 1): marriage matters, pipeline, funerals.
 * Counts come from the scoped list endpoints (limit 1 → meta.total).
 */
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

const { data: counts } = await useAsyncData('family-dashboard-counts', async () => ({
  matters: await countOf('/api/marriage'),
  pipeline: await countOf('/api/marriage-cases'),
  funerals: await countOf('/api/funerals'),
}))

async function recent(url: string, sort: string) {
  try {
    return await api.get<PaginatedResponse>(url, { query: { page: 1, limit: 5, sort } })
  } catch {
    return { data: [] as Record<string, unknown>[] }
  }
}

const { data: recentMarriages } = await useAsyncData('family-dashboard-marriages', () =>
  recent('/api/marriage', '-created_at'),
)
const { data: recentFunerals } = await useAsyncData('family-dashboard-funerals', () =>
  recent('/api/funerals', '-created_at'),
)
</script>

<template>
  <div>
    <PageHeader
      title="Family dashboard"
      description="Marriage matters, the pipeline and funerals — the lists stay one tab away."
    />
    <SectionHubTabs group="family" active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.matters ?? '—' }}</p>
        <p class="text-xs text-gray-500">Marriage matters</p>
        <UButton
          to="/marriage"
          size="xs"
          variant="ghost"
          label="Open marriage"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.pipeline ?? '—' }}</p>
        <p class="text-xs text-gray-500">Marriage pipeline cases</p>
        <UButton
          to="/marriage?tab=pipeline"
          size="xs"
          variant="ghost"
          label="Open pipeline"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.funerals ?? '—' }}</p>
        <p class="text-xs text-gray-500">Funeral cases</p>
        <UButton
          to="/funerals"
          size="xs"
          variant="ghost"
          label="Open funerals"
          class="mt-2"
        />
      </UCard>
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <UCard>
        <template #header
          ><h2 class="text-sm font-semibold">Recent marriage matters</h2></template
        >
        <ul
          v-if="(recentMarriages?.data ?? []).length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentMarriages?.data ?? []"
            :key="String(row.id)"
            class="py-2 text-sm"
          >
            <span class="font-medium">{{
              String(row.matter_type ?? row.id).replace(/_/g, ' ')
            }}</span>
            <span class="ml-2 text-xs text-gray-500"
              >{{ String(row.status ?? '').replace(/_/g, ' ') }} ·
              {{ String(row.wedding_date ?? '') }}</span
            >
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No marriage matters yet.</p>
        <UButton to="/marriage" size="xs" variant="ghost" label="See all" class="mt-2" />
      </UCard>
      <UCard>
        <template #header
          ><h2 class="text-sm font-semibold">Recent funerals</h2></template
        >
        <ul
          v-if="(recentFunerals?.data ?? []).length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentFunerals?.data ?? []"
            :key="String(row.id)"
            class="py-2 text-sm"
          >
            <span class="font-medium">{{ String(row.deceased_name ?? row.id) }}</span>
            <span class="ml-2 text-xs text-gray-500"
              >{{ String(row.stage ?? '').replace(/_/g, ' ') }} ·
              {{ String(row.funeral_date ?? '') }}</span
            >
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No funeral cases yet.</p>
        <UButton to="/funerals" size="xs" variant="ghost" label="See all" class="mt-2" />
      </UCard>
    </div>
  </div>
</template>
