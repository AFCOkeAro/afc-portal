<script setup lang="ts">
/**
 * Standalone Events → Schedule (restructure Phase 1).
 *
 * Cross-event view of scheduled event sessions for the next 120 days, with
 * links into each event's Schedule tab. Reading uses the existing scoped
 * attendance sessions endpoint; nothing new is stored here.
 */
import type { AttendanceSessionRow, EventRow, Paginated } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

definePageMeta({ middleware: 'staff' })

const api = useApi()

function isoDate(offsetDays: number): string {
  const date = new Date()
  date.setDate(date.getDate() + offsetDays)
  return date.toISOString().slice(0, 10)
}

const fromDate = isoDate(0)
const toDate = isoDate(120)

const {
  data: sessionsData,
  pending,
  error,
} = await useAsyncData('events-schedule-sessions', () =>
  api
    .get<{ data: AttendanceSessionRow[] }>('/api/attendance', {
      query: {
        include_event: '1',
        limit: '-1',
        date_from: fromDate,
        date_to: toDate,
      },
    })
    .catch(() => ({ data: [] as AttendanceSessionRow[] })),
)

const { data: eventsData } = await useAsyncData('events-schedule-events', () =>
  api
    .get<Paginated<EventRow>>('/api/events', {
      query: { when: 'all', limit: 100 },
    })
    .catch(() => ({ data: [] as EventRow[], meta: { total: 0, page: 1, limit: 100 } })),
)

const eventNames = computed(
  () => new Map((eventsData.value?.data ?? []).map((row) => [String(row.id), row.title])),
)

const eventSessions = computed(() =>
  (sessionsData.value?.data ?? [])
    .filter((row) => Boolean((row as unknown as { event?: string | null }).event))
    .map((row) => {
      const eventId = String((row as unknown as { event?: string | null }).event ?? '')
      return {
        ...row,
        eventId,
        eventTitle: eventNames.value.get(eventId) ?? 'Event',
      }
    })
    .sort(
      (a, b) =>
        String(a.session_date).localeCompare(String(b.session_date)) ||
        String(a.start_time ?? '').localeCompare(String(b.start_time ?? '')),
    ),
)

const groupedSessions = computed(() => {
  const groups = new Map<string, typeof eventSessions.value>()
  for (const session of eventSessions.value) {
    const key = String(session.session_date)
    const list = groups.get(key) ?? []
    list.push(session)
    groups.set(key, list)
  }
  return [...groups.entries()].map(([date, rows]) => ({ date, rows }))
})

function formatDay(value: string): string {
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

function timeLabel(value: string | null | undefined): string {
  return value ? String(value).slice(0, 5) : ''
}
</script>

<template>
  <div>
    <PageHeader
      title="Schedule"
      description="Upcoming event sessions across all programmes in your scope. Open an event to edit its schedule."
    >
      <template #actions>
        <UButton
          to="/events"
          color="neutral"
          variant="outline"
          icon="i-lucide-calendar-days"
          label="All events"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="events" active="/events/schedule" />

    <UAlert
      v-if="error"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not load the schedule"
      :description="error.message"
    />
    <div v-else-if="pending" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <EmptyState
      v-else-if="groupedSessions.length === 0"
      title="No upcoming event sessions"
      description="Sessions created in an event's Schedule tab will appear here for the next 120 days."
    >
      <UButton class="mt-4" to="/events" label="Open events" />
    </EmptyState>
    <div v-else class="space-y-4">
      <UCard v-for="group in groupedSessions" :key="group.date">
        <template #header>
          <h2 class="text-sm font-semibold">{{ formatDay(group.date) }}</h2>
        </template>
        <ul class="divide-y divide-gray-100 dark:divide-gray-800">
          <li
            v-for="session in group.rows"
            :key="String(session.id)"
            class="flex flex-wrap items-center justify-between gap-3 py-2.5 text-sm"
          >
            <div class="flex min-w-0 items-center gap-4">
              <span class="w-24 shrink-0 font-mono text-xs text-gray-500">
                {{ timeLabel(session.start_time)
                }}<template v-if="session.end_time">
                  –{{ timeLabel(session.end_time) }}</template
                >
              </span>
              <div class="min-w-0">
                <p class="truncate font-medium text-gray-900 dark:text-white">
                  {{ session.session_name }}
                </p>
                <p class="truncate text-xs text-gray-500">
                  {{ session.eventTitle }}
                  <span v-if="session.venue"> · {{ session.venue }}</span>
                </p>
              </div>
            </div>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-arrow-up-right"
              label="Open schedule"
              :to="`/events/${session.eventId}?tab=schedule`"
            />
          </li>
        </ul>
      </UCard>
    </div>
  </div>
</template>
