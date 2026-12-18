<script setup lang="ts">
/**
 * Communications dashboard (hub tab 1): messages, campaigns, announcements
 * plus a plain-language guide to how the pieces fit together.
 */
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import WorkflowTriggerChain from '~/components/WorkflowTriggerChain.vue'
import type { TriggerChainView } from '~/components/WorkflowTriggerChain.vue'
import { SAMPLE_TRIGGER_CHAIN } from '~/utils/workflow-sample'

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

const composition = computed(() => [
  { label: 'Messages', value: counts.value?.messages ?? 0, accent: 'blue' as const },
  { label: 'Campaigns', value: counts.value?.campaigns ?? 0, accent: 'violet' as const },
  {
    label: 'Announcements',
    value: counts.value?.announcements ?? 0,
    accent: 'amber' as const,
  },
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
const { data: recentMessages } = await useAsyncData('comms-dashboard-messages', () =>
  recent('/api/communications'),
)
const { data: recentCampaigns } = await useAsyncData('comms-dashboard-campaigns', () =>
  recent('/api/campaigns'),
)

const { data: chainData } = await useAsyncData('comms-dashboard-chain', () =>
  api
    .get<{ data: TriggerChainView }>('/api/workflows/trigger-chain', {
      query: { key: 'new_visitor_welcome_drip' },
    })
    .catch(() => ({ data: null as TriggerChainView | null })),
)
const workflowChain = computed(() => chainData.value?.data ?? null)
const previewChain = computed(() =>
  workflowChain.value && workflowChain.value.nodes.length > 0
    ? workflowChain.value
    : SAMPLE_TRIGGER_CHAIN,
)
const isSamplePreview = computed(
  () => !workflowChain.value || workflowChain.value.nodes.length === 0,
)

const guideCards = [
  {
    step: '1',
    title: 'Templates',
    description:
      'Reusable Email, SMS and WhatsApp content with placeholders and approval status. Start here — every message and workflow step points at a template.',
    to: '/communications/templates',
    action: 'Manage templates',
    icon: 'i-lucide-layout-template',
  },
  {
    step: '2',
    title: 'Workflows & triggers',
    description:
      'A trigger (when someone joins a group, a weekly schedule, an event window) followed by wait-then-send steps. The trigger timeline shows the flow visually.',
    to: '/automations',
    action: 'Open Automations',
    icon: 'i-lucide-zap',
  },
  {
    step: '3',
    title: 'Messages & deliveries',
    description:
      'One audit log per send: recipient, channel, delivery and open status. Failed ticket sends can be retried from here.',
    to: '/communications/history',
    action: 'Open message log',
    icon: 'i-lucide-send',
  },
]
</script>

<template>
  <div>
    <PageHeader
      title="Communications dashboard"
      description="Templates → workflows & triggers → messages & deliveries. This hub explains which tool does what; the lists stay one tab away."
    />
    <SectionHubTabs group="communications" active="dashboard" />

    <UAlert
      class="mb-4"
      color="info"
      variant="subtle"
      title="New communication is a planner preview, not a send button"
      description="The New communication page previews reachable audience, consent exclusions, caps and a draft message. Actual sends happen from event registrations/ticket resends and configured workflows; every send is tracked in Messages & deliveries."
    />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ScoreCard
        label="Messages sent"
        :value="counts?.messages ?? '—'"
        accent="blue"
        to="/communications/history"
      />
      <ScoreCard
        label="Campaigns"
        :value="counts?.campaigns ?? '—'"
        accent="green"
        to="/campaigns"
      />
      <ScoreCard
        label="Announcements"
        :value="counts?.announcements ?? '—'"
        accent="amber"
        to="/announcements"
      />
      <UCard>
        <p class="text-2xl font-bold tabular-nums">+</p>
        <p class="text-xs text-gray-500">Preview a new message draft</p>
        <UButton
          to="/communications/new"
          size="xs"
          variant="ghost"
          label="Open planner preview"
          class="mt-2"
        />
      </UCard>
    </div>

    <div class="mt-4 grid gap-3 md:grid-cols-3">
      <UCard v-for="card in guideCards" :key="card.step">
        <div class="flex items-start gap-2">
          <span
            class="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-primary-600 text-xs font-bold text-white"
          >
            {{ card.step }}
          </span>
          <div class="min-w-0">
            <div class="flex items-center gap-1.5">
              <UIcon :name="card.icon" class="size-4 text-primary-600" />
              <h2 class="text-sm font-semibold">{{ card.title }}</h2>
            </div>
            <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
              {{ card.description }}
            </p>
            <UButton
              class="mt-2"
              size="xs"
              color="neutral"
              variant="outline"
              :to="card.to"
              :label="card.action"
            />
          </div>
        </div>
      </UCard>
    </div>

    <UCard class="mt-4">
      <template #header>
        <div class="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 class="text-sm font-semibold">How a workflow trigger looks</h2>
            <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
              Trigger pill at the top, dotted spine, then wait-then-send cards with
              channel, weekday and a green/red status dot.
              <span v-if="isSamplePreview"
                >Showing the sample layout until steps are configured.</span
              >
            </p>
          </div>
          <div class="flex flex-wrap gap-2">
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              to="/communications/chains"
              label="Open full timeline"
            />
            <UButton
              size="xs"
              to="/automations?tab=preview"
              label="Open Automations preview"
            />
          </div>
        </div>
      </template>
      <WorkflowTriggerChain :chain="previewChain" />
    </UCard>

    <UCard class="mt-4">
      <template #header>
        <h2 class="text-sm font-semibold">Comms composition</h2>
      </template>
      <DonutChart :segments="composition" />
    </UCard>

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
          label="See messages & deliveries"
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
