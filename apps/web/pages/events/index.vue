<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { BranchSummary, EventRow, Paginated } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

/**
 * Programmes list (AFC-649 §A): card grid matching the reference —
 * Upcoming / Past sections, search + series/year filters, scope pill,
 * registration state + counts per card.
 *
 * Data path unchanged: GET /api/events (when/search/event_type/branch/
 * status, scope-filtered server-side). "Series" reuses the existing
 * `event_type` field and "year" is derived client-side from `start_at` —
 * no schema change (staging DDL is frozen, do not re-migrate).
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const route = useRoute()
const router = useRouter()
const showForm = ref(false)
const searchInput = ref('')
const search = ref('')
const series = ref('all')
const year = ref('all')
/* US-3 AC5: type (series), branch, status and date (Upcoming/Past) filters. */
const status = ref('all')
const branch = ref(
  typeof route.query.branch === 'string' && route.query.branch.length > 0
    ? route.query.branch
    : 'all',
)
onMounted(() => {
  if (route.query.new !== undefined) showForm.value = true
})
watch(showForm, (open: boolean) => {
  if (open || route.query.new === undefined) return
  const query = { ...route.query }
  delete query.new
  void router.replace({ query })
})

let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(searchInput, (value: string) => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    search.value = value.trim()
  }, 300)
})

const baseQuery = computed(() => ({
  limit: 50,
  ...(search.value ? { search: search.value } : {}),
  ...(series.value !== 'all' ? { event_type: series.value } : {}),
  ...(branch.value !== 'all' ? { branch: branch.value } : {}),
  ...(status.value !== 'all' ? { status: status.value } : {}),
}))

const {
  data: upcoming,
  pending: upcomingPending,
  error: upcomingError,
} = await useAsyncData(
  'programmes-upcoming',
  () =>
    api.get<Paginated<EventRow>>('/api/events', {
      query: { ...baseQuery.value, page: 1, when: 'upcoming' },
    }),
  { watch: [baseQuery] },
)

const {
  data: past,
  pending: pastPending,
  error: pastError,
} = await useAsyncData(
  'programmes-past',
  () =>
    api.get<Paginated<EventRow>>('/api/events', {
      query: { ...baseQuery.value, page: 1, when: 'past' },
    }),
  { watch: [baseQuery] },
)

const branches = await useAsyncData('events-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)

const branchOptions = computed(() => [
  { label: 'All in scope', value: 'all' },
  ...(branches.data.value ?? []).map((row) => ({ label: row.name, value: row.id })),
])

const seriesOptions = [
  { label: 'All series', value: 'all' },
  { label: 'Service', value: 'service' },
  { label: 'Summit', value: 'summit' },
  { label: 'Camp', value: 'camp' },
  { label: 'Training', value: 'training' },
  { label: 'Outreach', value: 'outreach' },
  { label: 'Social', value: 'social' },
  { label: 'Other', value: 'other' },
]

const statusOptions = [
  { label: 'Any status', value: 'all' },
  { label: 'Draft', value: 'draft' },
  { label: 'Published', value: 'published' },
  { label: 'Closed', value: 'closed' },
  { label: 'Cancelled', value: 'cancelled' },
]

function eventYear(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '' : String(date.getFullYear())
}

/** Year options come from the loaded rows — no new endpoint. */
const yearOptions = computed(() => {
  const years = new Set<string>()
  for (const row of [...(upcoming.value?.data ?? []), ...(past.value?.data ?? [])]) {
    const y = eventYear(row.start_at)
    if (y) years.add(y)
  }
  const sorted = [...years].sort().reverse()
  return [
    { label: 'Any year', value: 'all' },
    ...sorted.map((y) => ({ label: y, value: y })),
  ]
})

function inYear(row: EventRow): boolean {
  return year.value === 'all' || eventYear(row.start_at) === year.value
}

const upcomingRows = computed(() =>
  (upcoming.value?.data ?? []).filter((row) => inYear(row) && !isActive(row)),
)
const pastRows = computed(() =>
  (past.value?.data ?? []).filter((row) => inYear(row) && !isActive(row)),
)

/**
 * Happening now (AFC-867): active rows surface here, not under Past — a
 * multi-day programme that started yesterday and ends tomorrow previously
 * read as finished because `start_at < now`. Partitioned client-side from
 * the already-loaded scoped sets; no new endpoint.
 */
const happeningNowRows = computed(() =>
  [...(upcoming.value?.data ?? []), ...(past.value?.data ?? [])].filter(
    (row) => inYear(row) && isActive(row),
  ),
)

/* Merged Programs dashboard (Dec 2026): headline figures on top,
   click-through list below. Counts come from the list meta totals plus
   the already-loaded scoped rows — no extra endpoint. */
const dashboardTotals = computed(() => ({
  inScope: (upcoming.value?.meta.total ?? 0) + (past.value?.meta.total ?? 0),
  upcoming: upcoming.value?.meta.total ?? 0,
  past: past.value?.meta.total ?? 0,
  live: happeningNowRows.value.length,
}))
const seriesComposition = computed(() => {
  const counts = new Map<string, number>()
  for (const row of [...(upcoming.value?.data ?? []), ...(past.value?.data ?? [])]) {
    const label = seriesLine(row)
    counts.set(label, (counts.get(label) ?? 0) + 1)
  }
  const accents = ['violet', 'blue', 'green', 'amber', 'rose', 'teal'] as const
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([label, value], i) => ({ label, value, accent: accents[i % accents.length]! }))
})
const invitationsCount = ref<number | null>(null)
const { data: inviteCountData } = await useAsyncData(
  'programmes-invitations-count',
  async () => {
    try {
      return await api.get<{ meta: { total: number } }>('/api/invites', {
        query: { page: 1, limit: 1 },
      })
    } catch {
      return null
    }
  },
)
watch(
  inviteCountData,
  (value: { meta: { total: number } } | null) => {
    invitationsCount.value = value?.meta.total ?? null
  },
  { immediate: true },
)

const scopeLabel = computed(() => {
  if (branch.value === 'all') return 'Showing all in your scope'
  const match = (branches.data.value ?? []).find((row) => row.id === branch.value)
  return `Showing ${match?.name ?? 'selected branch'}`
})

function formatDates(row: EventRow): string {
  const start = new Date(row.start_at)
  const end = row.end_at ? new Date(row.end_at) : null
  const day = (date: Date): string =>
    date.toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    })
  if (Number.isNaN(start.getTime())) return row.start_at
  if (!end || Number.isNaN(end.getTime()) || day(start) === day(end)) return day(start)
  const sameMonth =
    start.getMonth() === end.getMonth() && start.getFullYear() === end.getFullYear()
  if (sameMonth) {
    return `${start.getDate()} – ${day(end)}`
  }
  return `${day(start)} – ${day(end)}`
}

/** "Tomorrow" badge (review item 7): starts within the next 30h, so the
 * day after tomorrow never reads "Tomorrow". */
function isImminent(row: EventRow): boolean {
  const start = new Date(row.start_at).getTime()
  if (Number.isNaN(start)) return false
  const delta = start - Date.now()
  return delta > 0 && delta < 30 * 3600 * 1000
}

/**
 * Active programme (AFC-867 §A): started and not yet ended. A row without
 * an end date is a single-moment programme — live on its calendar day only,
 * so a past single-day event never reads "Live".
 */
function isActive(row: EventRow): boolean {
  const start = new Date(row.start_at).getTime()
  if (Number.isNaN(start)) return false
  const now = Date.now()
  if (row.end_at) {
    const end = new Date(row.end_at).getTime()
    if (Number.isNaN(end)) return start <= now
    return start <= now && end >= now
  }
  const begun = new Date(row.start_at)
  const today = new Date()
  return (
    start <= now &&
    begun.getFullYear() === today.getFullYear() &&
    begun.getMonth() === today.getMonth() &&
    begun.getDate() === today.getDate()
  )
}

function registrationState(row: EventRow): { label: string; open: boolean } {
  if (row.status === 'cancelled') return { label: 'Cancelled', open: false }
  if (row.status === 'closed') return { label: 'Registration closed', open: false }
  if (row.registration_open) return { label: 'Registration open', open: true }
  return { label: 'No registration', open: false }
}

function seriesLine(row: EventRow): string {
  const type = row.event_type
    ? row.event_type.charAt(0).toUpperCase() + row.event_type.slice(1)
    : 'Event'
  const y = eventYear(row.start_at)
  return y ? `${y} ${type}` : type
}

async function refreshAll(): Promise<void> {
  await Promise.all([
    refreshNuxtData('programmes-upcoming'),
    refreshNuxtData('programmes-past'),
  ])
}

/** Either panel failed to load: the card explains, the sections stand down. */
const loadError = computed(() => upcomingError.value ?? pastError.value ?? null)
</script>

<template>
  <div>
    <PageHeader
      title="Programmes"
      description="Plan, register, check in and report on every programme in one place."
    >
      <template #actions>
        <UButton
          v-if="permissions.can(COLLECTIONS.eventFeedback, 'read')"
          to="/events/feedback-templates"
          color="neutral"
          variant="outline"
          icon="i-lucide-layout-template"
          label="Feedback templates"
        />
        <PermissionGate :collection="COLLECTIONS.events" action="create">
          <UButton label="New programme" icon="i-lucide-plus" @click="showForm = true" />
        </PermissionGate>
      </template>
    </PageHeader>
    <SectionHubTabs group="events" active="/events" />

    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <ScoreCard
        label="Programmes in scope"
        :value="dashboardTotals.inScope"
        accent="blue"
        to="#upcoming"
        hint="Upcoming + past"
      />
      <ScoreCard
        label="Happening now"
        :value="dashboardTotals.live"
        accent="rose"
        to="#happening-now"
        hint="Started, not yet ended"
      />
      <ScoreCard
        label="Upcoming"
        :value="dashboardTotals.upcoming"
        accent="green"
        to="#upcoming"
        hint="Click through to the list below"
      />
      <ScoreCard
        label="Invitations sent"
        :value="invitationsCount ?? '—'"
        accent="amber"
        hint="Per programme: open one, then its Invitations tab"
      />
    </div>

    <UCard v-if="seriesComposition.length > 1" class="mt-4">
      <template #header>
        <h2 class="text-sm font-semibold">Programmes by series</h2>
      </template>
      <DonutChart :segments="seriesComposition" />
    </UCard>

    <p class="mb-3 mt-4 text-xs text-gray-500 dark:text-gray-400">
      <UIcon name="i-lucide-map-pin" class="mr-1 inline size-3" />{{ scopeLabel }}
    </p>

    <UCard>
      <div class="flex flex-col gap-3 lg:flex-row">
        <SearchInput
          v-model="searchInput"
          placeholder="Search by theme, name or code"
          aria-label="Search programmes"
          class="w-full min-w-0 lg:flex-1"
        />
        <div class="flex flex-col gap-3 sm:flex-row">
          <USelect
            v-model="series"
            :items="seriesOptions"
            aria-label="Filter by series"
            class="w-full sm:w-auto"
          />
          <USelect
            v-model="year"
            :items="yearOptions"
            aria-label="Filter by year"
            class="w-full sm:w-auto"
          />
          <USelect
            v-model="status"
            :items="statusOptions"
            aria-label="Filter by status"
            class="w-full sm:w-auto"
          />
        </div>
      </div>
      <div class="mt-3">
        <EntitySelect
          v-model="branch"
          :items="branchOptions"
          placeholder="Select branch…"
          class="w-full sm:max-w-xs"
        />
      </div>
    </UCard>

    <AfcErrorCard
      v-if="loadError"
      class="mt-6"
      title="Could not load programmes"
      :cause="loadError.message ?? 'The programme list did not load.'"
      fix="Check your connection, then retry. Your filters are kept."
      @retry="refreshAll()"
    />

    <div
      v-else-if="upcomingPending || pastPending"
      class="mt-8 flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else>
      <section id="happening-now" aria-label="Happening now" class="mt-6 scroll-mt-28">
        <h2
          class="mb-3 flex items-center gap-2 text-sm font-medium text-gray-600 dark:text-gray-300"
        >
          <span class="relative flex size-2">
            <span
              class="absolute inline-flex h-full w-full animate-ping rounded-full bg-error-400 opacity-75"
            />
            <span class="relative inline-flex size-2 rounded-full bg-error-500" />
          </span>
          Happening now
          <UBadge color="error" variant="subtle">{{ happeningNowRows.length }}</UBadge>
        </h2>
        <EmptyState
          v-if="happeningNowRows.length === 0"
          title="Nothing live right now"
          description="Programmes that have started and not yet ended will appear here with a Live badge."
        />
        <div v-else class="grid gap-4 md:grid-cols-2">
          <NuxtLink
            v-for="row in happeningNowRows"
            :key="row.id"
            :to="`/events/${row.id}`"
            class="overflow-hidden rounded-xl border-2 border-error-300 bg-white transition hover:shadow-md dark:border-error-800 dark:bg-gray-900"
          >
            <div
              class="relative h-24 bg-gradient-to-br from-primary-950 via-primary-900 to-primary-950"
            >
              <UBadge
                color="error"
                variant="solid"
                size="xs"
                class="absolute left-3 top-3"
              >
                Live now
              </UBadge>
            </div>
            <div class="space-y-1.5 p-4">
              <p class="font-semibold text-gray-900 dark:text-white">{{ row.title }}</p>
              <p class="text-xs text-gray-500 dark:text-gray-400">
                {{ seriesLine(row) }}
              </p>
              <p class="text-xs text-gray-600 dark:text-gray-300">
                <UIcon name="i-lucide-calendar" class="mr-1 inline size-3" />{{
                  formatDates(row)
                }}
              </p>
              <div
                class="flex items-center justify-between border-t border-gray-100 pt-2 text-xs dark:border-gray-800"
              >
                <UBadge
                  :color="registrationState(row).open ? 'success' : 'neutral'"
                  variant="subtle"
                >
                  {{ registrationState(row).label }}
                </UBadge>
                <p class="text-gray-500 dark:text-gray-400">
                  <span class="font-medium tabular-nums">{{ row.registered_count }}</span>
                  registered
                  <span class="ml-2 font-medium tabular-nums">{{
                    row.attended_count
                  }}</span>
                  in
                </p>
              </div>
            </div>
          </NuxtLink>
        </div>
      </section>

      <section id="upcoming" aria-label="Upcoming programmes" class="mt-6 scroll-mt-28">
        <h2
          class="mb-3 flex items-center gap-2 text-sm font-medium text-gray-600 dark:text-gray-300"
        >
          <UIcon name="i-lucide-calendar-days" class="size-4" />Upcoming
          <UBadge color="neutral" variant="subtle">{{ upcomingRows.length }}</UBadge>
        </h2>
        <EmptyState
          v-if="upcomingRows.length === 0"
          title="No upcoming programmes"
          description="Publish an event with a future start date and it will appear here."
        />
        <div v-else class="grid gap-4 md:grid-cols-2">
          <NuxtLink
            v-for="row in upcomingRows"
            :key="row.id"
            :to="`/events/${row.id}`"
            class="overflow-hidden rounded-xl border border-gray-200 bg-white transition hover:shadow-md dark:border-gray-800 dark:bg-gray-900"
          >
            <div
              class="relative h-24 bg-gradient-to-br from-primary-950 via-primary-900 to-primary-950"
            >
              <UBadge
                v-if="isImminent(row)"
                color="neutral"
                variant="solid"
                size="xs"
                class="absolute right-3 top-3"
              >
                Tomorrow
              </UBadge>
            </div>
            <div class="space-y-1.5 p-4">
              <p class="font-semibold text-gray-900 dark:text-white">{{ row.title }}</p>
              <p class="text-xs text-gray-500 dark:text-gray-400">
                {{ seriesLine(row) }}
              </p>
              <p class="text-xs text-gray-600 dark:text-gray-300">
                <UIcon name="i-lucide-calendar" class="mr-1 inline size-3" />{{
                  formatDates(row)
                }}
              </p>
              <div
                class="flex items-center justify-between border-t border-gray-100 pt-2 text-xs dark:border-gray-800"
              >
                <UBadge
                  :color="registrationState(row).open ? 'success' : 'neutral'"
                  variant="subtle"
                >
                  {{ registrationState(row).label }}
                </UBadge>
                <p class="text-gray-500 dark:text-gray-400">
                  <span class="font-medium tabular-nums">{{ row.registered_count }}</span>
                  registered
                  <span class="ml-2 font-medium tabular-nums">{{
                    row.attended_count
                  }}</span>
                  in
                </p>
              </div>
            </div>
          </NuxtLink>
        </div>
      </section>

      <section id="past" aria-label="Past programmes" class="mt-8 scroll-mt-28">
        <h2
          class="mb-3 flex items-center gap-2 text-sm font-medium text-gray-600 dark:text-gray-300"
        >
          <UIcon name="i-lucide-history" class="size-4" />Past
          <UBadge color="neutral" variant="subtle">{{ pastRows.length }}</UBadge>
        </h2>
        <EmptyState
          v-if="pastRows.length === 0"
          title="No past programmes"
          description="Finished programmes will appear here for reporting."
        />
        <div v-else class="grid gap-4 md:grid-cols-2">
          <NuxtLink
            v-for="row in pastRows"
            :key="row.id"
            :to="`/events/${row.id}`"
            class="overflow-hidden rounded-xl border border-gray-200 bg-white transition hover:shadow-md dark:border-gray-800 dark:bg-gray-900"
          >
            <div
              class="h-24 bg-gradient-to-br from-primary-950 via-primary-900 to-primary-950"
            />
            <div class="space-y-1.5 p-4">
              <p class="font-semibold text-gray-900 dark:text-white">{{ row.title }}</p>
              <p class="text-xs text-gray-500 dark:text-gray-400">
                {{ seriesLine(row) }}
              </p>
              <p class="text-xs text-gray-600 dark:text-gray-300">
                <UIcon name="i-lucide-calendar" class="mr-1 inline size-3" />{{
                  formatDates(row)
                }}
              </p>
              <div class="border-t border-gray-100 pt-2 text-xs dark:border-gray-800">
                <UBadge color="neutral" variant="subtle">{{
                  registrationState(row).label
                }}</UBadge>
              </div>
            </div>
          </NuxtLink>
        </div>
      </section>
    </template>

    <EventFormModal
      v-model:open="showForm"
      :branches="branches.data.value ?? []"
      @saved="refreshAll()"
    />
  </div>
</template>
