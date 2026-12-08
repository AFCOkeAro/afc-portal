<script setup lang="ts">
/**
 * Youth dashboard (hub tab 1): teenagers (campus) + youth profiles.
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

const { data: counts } = await useAsyncData('youth-dashboard-counts', async () => ({
  programmes: await countOf('/api/campus/programmes'),
  students: await countOf('/api/campus/students'),
  youth: await countOf('/api/youth'),
}))

const composition = computed(() => [
  {
    label: 'Programmes',
    value: counts.value?.programmes ?? 0,
    accent: 'violet' as const,
  },
  { label: 'Students', value: counts.value?.students ?? 0, accent: 'blue' as const },
  { label: 'Youth profiles', value: counts.value?.youth ?? 0, accent: 'green' as const },
])

async function recent(url: string) {
  try {
    return await api.get<PaginatedResponse>(url, {
      query: { page: 1, limit: 5, sort: '-created_at' },
    })
  } catch {
    return { data: [] as Record<string, unknown>[] }
  }
}
const { data: recentStudents } = await useAsyncData('youth-dashboard-students', () =>
  recent('/api/campus/students'),
)
const { data: recentYouth } = await useAsyncData('youth-dashboard-youth', () =>
  recent('/api/youth'),
)
</script>

<template>
  <div>
    <PageHeader
      title="Youth dashboard"
      description="Teenagers and youth profiles — the lists stay one tab away."
    />
    <SectionHubTabs group="youth" active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      <ScoreCard
        label="Coaching programmes"
        :value="counts?.programmes ?? '—'"
        accent="violet"
        to="/campus"
      />
      <ScoreCard
        label="Campus students"
        :value="counts?.students ?? '—'"
        accent="blue"
        to="/campus/students"
      />
      <ScoreCard
        label="Youth profiles"
        :value="counts?.youth ?? '—'"
        accent="green"
        to="/youth"
      />
    </div>

    <UCard class="mt-4">
      <template #header>
        <h2 class="text-sm font-semibold">Youth composition</h2>
      </template>
      <DonutChart :segments="composition" />
    </UCard>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <UCard>
        <template #header>
          <h2 class="text-sm font-semibold">Recent students</h2>
        </template>
        <ul
          v-if="(recentStudents?.data ?? []).length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentStudents?.data ?? []"
            :key="String(row.id)"
            class="py-2 text-sm"
          >
            <span class="font-medium">{{
              String(row.full_name ?? row.name ?? row.id)
            }}</span>
            <span class="ml-2 text-xs text-gray-500">{{
              String(row.status ?? row.programme_name ?? '')
            }}</span>
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No students yet.</p>
        <UButton
          to="/campus/students"
          size="xs"
          variant="ghost"
          label="See all"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <template #header>
          <h2 class="text-sm font-semibold">Recent youth profiles</h2>
        </template>
        <ul
          v-if="(recentYouth?.data ?? []).length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentYouth?.data ?? []"
            :key="String(row.id)"
            class="py-2 text-sm"
          >
            <span class="font-medium">{{
              String(row.full_name ?? row.name ?? row.id)
            }}</span>
            <span class="ml-2 text-xs text-gray-500">{{ String(row.status ?? '') }}</span>
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No youth profiles yet.</p>
        <UButton to="/youth" size="xs" variant="ghost" label="See all" class="mt-2" />
      </UCard>
    </div>
  </div>
</template>
