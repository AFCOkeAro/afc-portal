<script setup lang="ts">
/**
 * Finance → Event Finance (restructure Phase 1).
 *
 * Consolidated entry into each event's budget & expenses ledger. Event
 * workspaces remain the place to record and edit entries; this page makes the
 * shared ledger reachable from Finance as agreed.
 */
import { COLLECTIONS } from '@afc/shared'
import type { EventRow, Paginated } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const canViewEventFinance = computed(() =>
  permissions.can(COLLECTIONS.eventExpenses, 'read'),
)

const { data, pending, error } = await useAsyncData('finance-event-list', () =>
  api
    .get<Paginated<EventRow>>('/api/events', {
      query: { when: 'all', limit: 100 },
    })
    .catch(() => ({ data: [] as EventRow[], meta: { total: 0, page: 1, limit: 100 } })),
)
const events = computed(() => data.value?.data ?? [])

function formatDay(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10)
  return date.toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}
</script>

<template>
  <div>
    <PageHeader
      title="Event Finance"
      description="Budgets, expenses, income, settlements and fund allocations by event — one shared ledger with the event workspace."
    />
    <SectionHubTabs group="finance" active="/finance/event-finance" />

    <UAlert
      v-if="!canViewEventFinance"
      class="mb-4"
      color="warning"
      variant="subtle"
      title="Event Finance is restricted"
      description="Your role does not include event finance access."
    />
    <UAlert
      v-else-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not load events"
      :description="error.message"
    />
    <div v-else-if="pending" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <EmptyState
      v-else-if="events.length === 0"
      title="No events available"
      description="Events you can access will appear here with links to their budget and expenses."
    />
    <UCard v-else>
      <div class="overflow-x-auto">
        <table v-table-standard class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500">
              <th class="px-3 py-2 font-medium">Event</th>
              <th class="px-3 py-2 font-medium">Start</th>
              <th class="px-3 py-2 font-medium">Status</th>
              <th class="px-3 py-2 text-right font-medium">Ledger</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr v-for="event in events" :key="String(event.id)">
              <td class="px-3 py-2.5">
                <NuxtLink
                  :to="`/events/${event.id}?tab=expenses`"
                  class="font-medium text-primary-700 hover:underline dark:text-afc-300"
                >
                  {{ event.title }}
                </NuxtLink>
                <p class="text-xs text-gray-500">
                  {{ event.branch_name || 'Area-wide' }}
                </p>
              </td>
              <td class="px-3 py-2.5 text-xs text-gray-600 dark:text-gray-300">
                {{ formatDay(event.start_at) }}
              </td>
              <td class="px-3 py-2.5">
                <UBadge
                  :color="event.status === 'published' ? 'success' : 'neutral'"
                  variant="subtle"
                  size="xs"
                >
                  {{ event.status }}
                </UBadge>
              </td>
              <td class="px-3 py-2.5 text-right">
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-receipt"
                  label="Open budget & expenses"
                  :to="`/events/${event.id}?tab=expenses`"
                />
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>
  </div>
</template>
