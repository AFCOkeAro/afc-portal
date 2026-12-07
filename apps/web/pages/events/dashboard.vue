<script setup lang="ts">
/**
 * Programs dashboard (hub tab 1): events, invitations, services.
 * Routes stay /events/* (no URL churn); the hub groups them as Programs.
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

const { data: counts } = await useAsyncData('programs-dashboard-counts', async () => ({
  events: await countOf('/api/events'),
  invites: await countOf('/api/invites'),
  services: await countOf('/api/services'),
}))

const { data: upcomingEvents } = await useAsyncData(
  'programs-dashboard-upcoming',
  async () => {
    try {
      return await api.get<PaginatedResponse>('/api/events', {
        query: { page: 1, limit: 5, sort: 'start_at' },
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
      title="Programs dashboard"
      description="Events, invitations and worship services — the lists stay one tab away."
    />
    <SectionHubTabs group="events" active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.events ?? '—' }}</p>
        <p class="text-xs text-gray-500">Events</p>
        <UButton
          to="/events"
          size="xs"
          variant="ghost"
          label="Open events"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.invites ?? '—' }}</p>
        <p class="text-xs text-gray-500">Invitations</p>
        <UButton
          to="/invites"
          size="xs"
          variant="ghost"
          label="Open invitations"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.services ?? '—' }}</p>
        <p class="text-xs text-gray-500">Sunday services</p>
        <UButton
          to="/services"
          size="xs"
          variant="ghost"
          label="Open services"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">→</p>
        <p class="text-xs text-gray-500">Plan from a template</p>
        <UButton
          to="/services/templates"
          size="xs"
          variant="ghost"
          label="Open templates"
          class="mt-2"
        />
      </UCard>
    </div>

    <UCard class="mt-4">
      <template #header><h2 class="text-sm font-semibold">Upcoming events</h2></template>
      <ul
        v-if="(upcomingEvents?.data ?? []).length > 0"
        class="divide-y divide-gray-100 dark:divide-gray-800"
      >
        <li
          v-for="row in upcomingEvents?.data ?? []"
          :key="String(row.id)"
          class="flex items-center justify-between gap-2 py-2 text-sm"
        >
          <span class="font-medium">{{ String(row.title ?? row.id) }}</span>
          <span class="text-xs text-gray-500">{{
            String(row.start_at ?? row.status ?? '')
          }}</span>
        </li>
      </ul>
      <p v-else class="py-2 text-sm text-gray-500">No upcoming events.</p>
      <UButton
        to="/events"
        size="xs"
        variant="ghost"
        label="See all events"
        class="mt-2"
      />
    </UCard>
  </div>
</template>
