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
async function countOf(url: string): Promise<number | null> {
  try {
    const res = await api.get<PaginatedResponse>(url, { query: { page: 1, limit: 1 } })
    return typeof res.meta?.total === 'number' ? res.meta.total : null
  } catch {
    return null
  }
}

const { data: counts } = await useAsyncData('worship-dashboard-counts', async () => ({
  classes: await countOf('/api/sunday-school'),
  churches: await countOf('/api/branches'),
  sessions: await countOf('/api/attendance'),
  blessings: await countOf('/api/blessings'),
}))

async function recent(url: string) {
  try {
    return await api.get<PaginatedResponse>(url, {
      query: { page: 1, limit: 5, sort: '-created_at' },
    })
  } catch {
    return { data: [] as Record<string, unknown>[] }
  }
}
const { data: recentSessions } = await useAsyncData('worship-dashboard-sessions', () =>
  recent('/api/attendance'),
)
const { data: recentBlessings } = await useAsyncData('worship-dashboard-blessings', () =>
  recent('/api/blessings'),
)
</script>

<template>
  <div>
    <PageHeader
      title="Worship dashboard"
      description="Classes, churches, attendance and blessings — the lists stay one tab away."
    />
    <SectionHubTabs group="worship" active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.classes ?? '—' }}</p>
        <p class="text-xs text-gray-500">Sunday school classes</p>
        <UButton
          to="/sunday-school"
          size="xs"
          variant="ghost"
          label="Open classes"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.sessions ?? '—' }}</p>
        <p class="text-xs text-gray-500">Attendance sessions</p>
        <UButton
          to="/attendance"
          size="xs"
          variant="ghost"
          label="Open attendance"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.blessings ?? '—' }}</p>
        <p class="text-xs text-gray-500">Blessings</p>
        <UButton
          to="/blessings"
          size="xs"
          variant="ghost"
          label="Open blessings"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.churches ?? '—' }}</p>
        <p class="text-xs text-gray-500">Churches (zones + branches)</p>
        <UButton
          to="/churches"
          size="xs"
          variant="ghost"
          label="Open churches"
          class="mt-2"
        />
      </UCard>
    </div>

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
