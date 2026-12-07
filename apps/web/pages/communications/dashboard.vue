<script setup lang="ts">
/**
 * Communications dashboard (hub tab 1): messages, campaigns, announcements.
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

const { data: counts } = await useAsyncData('comms-dashboard-counts', async () => ({
  messages: await countOf('/api/communications'),
  campaigns: await countOf('/api/campaigns'),
  announcements: await countOf('/api/announcements'),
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
const { data: recentMessages } = await useAsyncData('comms-dashboard-messages', () =>
  recent('/api/communications'),
)
const { data: recentCampaigns } = await useAsyncData('comms-dashboard-campaigns', () =>
  recent('/api/campaigns'),
)
</script>

<template>
  <div>
    <PageHeader
      title="Communications dashboard"
      description="Messages, campaigns and announcements — the lists stay one tab away."
    />
    <SectionHubTabs group="communications" active="dashboard" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.messages ?? '—' }}</p>
        <p class="text-xs text-gray-500">Messages sent</p>
        <UButton
          to="/communications"
          size="xs"
          variant="ghost"
          label="Open delivery log"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.campaigns ?? '—' }}</p>
        <p class="text-xs text-gray-500">Campaigns</p>
        <UButton
          to="/campaigns"
          size="xs"
          variant="ghost"
          label="Open campaigns"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">{{ counts?.announcements ?? '—' }}</p>
        <p class="text-xs text-gray-500">Announcements</p>
        <UButton
          to="/announcements"
          size="xs"
          variant="ghost"
          label="Open announcements"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <p class="text-2xl font-bold tabular-nums">+</p>
        <p class="text-xs text-gray-500">Start a new message</p>
        <UButton
          to="/communications/new"
          size="xs"
          variant="ghost"
          label="New communication"
          class="mt-2"
        />
      </UCard>
    </div>

    <div class="mt-4 grid gap-4 xl:grid-cols-2">
      <UCard>
        <template #header
          ><h2 class="text-sm font-semibold">Recent messages</h2></template
        >
        <ul
          v-if="(recentMessages?.data ?? []).length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentMessages?.data ?? []"
            :key="String(row.id)"
            class="py-2 text-sm"
          >
            <span class="font-medium">{{
              String(row.subject ?? row.title ?? row.id)
            }}</span>
            <span class="ml-2 text-xs text-gray-500">{{
              String(row.status ?? row.channel ?? '')
            }}</span>
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No messages yet.</p>
        <UButton
          to="/communications/history"
          size="xs"
          variant="ghost"
          label="See history"
          class="mt-2"
        />
      </UCard>
      <UCard>
        <template #header
          ><h2 class="text-sm font-semibold">Recent campaigns</h2></template
        >
        <ul
          v-if="(recentCampaigns?.data ?? []).length > 0"
          class="divide-y divide-gray-100 dark:divide-gray-800"
        >
          <li
            v-for="row in recentCampaigns?.data ?? []"
            :key="String(row.id)"
            class="py-2 text-sm"
          >
            <span class="font-medium">{{ String(row.name ?? row.title ?? row.id) }}</span>
            <span class="ml-2 text-xs text-gray-500">{{ String(row.status ?? '') }}</span>
          </li>
        </ul>
        <p v-else class="py-2 text-sm text-gray-500">No campaigns yet.</p>
        <UButton
          to="/campaigns"
          size="xs"
          variant="ghost"
          label="See all campaigns"
          class="mt-2"
        />
      </UCard>
    </div>
  </div>
</template>
