<script setup lang="ts">
/**
 * Notifications centre (restructure Phase 2).
 *
 * One full-page view of the same permission-scoped feeds as the header bell:
 * overdue newcomer follow-ups, events today, upcoming birthdays/anniversaries
 * and latest announcements. Each source keeps its own read gate (visitors,
 * celebrations, events, announcements) and server-side scope, so this page
 * never reveals anything the session could not fetch directly.
 *
 * Read state uses the same per-user last-seen timestamp as the bell, so
 * opening/refreshing the centre clears the unread dot on the bell too.
 */
import { COLLECTIONS, type CalendarItem } from '@afc/shared'
import type { Paginated, VisitorRow } from '~/types/portal'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import {
  computeUnread,
  isOverdueFollowUp,
  latestTimestamp,
  notificationsSeenKey,
  todayKey,
} from '~/utils/headerNotifications'
import { formatWeekdayLong, isBirthdayItem } from '~/utils/birthday-display'

definePageMeta({ middleware: 'staff' })

interface AnnouncementRow {
  id: string | number
  title: string
  publish_from?: string | null
  publish_until?: string | null
  audience?: string | null
}

type SectionKey = 'all' | 'followups' | 'events' | 'celebrations' | 'announcements'

interface NotificationTab {
  key: SectionKey
  label: string
  count: number
  icon: string
  visible: boolean
}

type CalendarItemWithBranch = CalendarItem & { branch_name?: string | null }

const api = useApi()
const permissions = usePermissions()
const { user } = useAuth()

const loading = ref(false)
const loaded = ref(false)
const loadError = ref('')
const activeTab = ref<SectionKey>('all')
const lastSeenAt = ref<string | null>(null)
const lastRefreshedAt = ref<Date | null>(null)

const overdue = ref<VisitorRow[]>([])
const todayEvents = ref<CalendarItem[]>([])
const celebrations = ref<CalendarItem[]>([])
const announcements = ref<AnnouncementRow[]>([])

const canFollowUps = computed(() => permissions.can(COLLECTIONS.visitors, 'read'))
/** Birthdays/anniversaries stay staff-only (dashboard AFC-577 rule). */
const canCelebrations = computed(
  () =>
    permissions.can(COLLECTIONS.visitors, 'read') &&
    permissions.can(COLLECTIONS.celebrations, 'read'),
)
const canAnnouncements = computed(() =>
  permissions.can(COLLECTIONS.announcements, 'read'),
)
const canEvents = computed(() => permissions.can(COLLECTIONS.events, 'read'))
const hasAnySource = computed(
  () =>
    canFollowUps.value ||
    canCelebrations.value ||
    canAnnouncements.value ||
    canEvents.value,
)
const userId = computed(() => user.value?.id ?? null)

function readStoredSeen(id: string): string | null {
  try {
    return window.localStorage.getItem(notificationsSeenKey(id))
  } catch {
    return null
  }
}

function writeSeenNow(id: string): void {
  const now = new Date().toISOString()
  try {
    window.localStorage.setItem(notificationsSeenKey(id), now)
  } catch {
    // Storage unavailable — the centre still renders; the dot simply returns.
  }
  lastSeenAt.value = now
}

function visitorName(row: VisitorRow): string {
  return (
    [row.visitor_first_name, row.visitor_last_name].filter(Boolean).join(' ') ||
    'Unnamed visitor'
  )
}

function formatDay(value: string | null | undefined): string {
  if (!value) return ''
  const date = new Date(`${value.slice(0, 10)}T00:00:00`)
  return Number.isNaN(date.getTime()) ? value.slice(0, 10) : date.toLocaleDateString()
}

function celebrationDetail(item: CalendarItem): string {
  const birthday = isBirthdayItem(item)
  const limitedBirthday = birthday && item.turning_age == null
  const parts = [limitedBirthday ? formatWeekdayLong(item.date) : formatDay(item.date)]
  if (!limitedBirthday && item.turning_age !== null && item.turning_age !== undefined) {
    parts.push(
      item.item_type === 'anniversary'
        ? `${item.turning_age} yr${item.turning_age === 1 ? '' : 's'} married`
        : `turns ${item.turning_age}`,
    )
  }
  const branchName = (item as CalendarItemWithBranch).branch_name
  if (branchName && !limitedBirthday) parts.push(branchName)
  return parts.join(' · ')
}

async function load(): Promise<void> {
  if (loading.value || !userId.value) return
  loading.value = true
  loadError.value = ''
  try {
    const jobs: Promise<void>[] = []

    if (canFollowUps.value) {
      jobs.push(
        api
          .get<Paginated<VisitorRow>>('/api/visitors', {
            query: { status: 'open', limit: 100 },
          })
          .then((res) => {
            const today = todayKey()
            overdue.value = (res.data ?? [])
              .filter((row) => isOverdueFollowUp(row.next_follow_up_date, today))
              .sort((a, b) =>
                (a.next_follow_up_date ?? '').localeCompare(b.next_follow_up_date ?? ''),
              )
              .slice(0, 100)
          })
          .catch(() => {
            overdue.value = []
          }),
      )
    }

    if (canCelebrations.value) {
      const from = new Date()
      const to = new Date()
      to.setDate(to.getDate() + 14)
      jobs.push(
        api
          .get<{ data: CalendarItem[] }>('/api/celebrations/calendar', {
            query: {
              date_from: from.toISOString().slice(0, 10),
              date_to: to.toISOString().slice(0, 10),
            },
          })
          .then((res) => {
            const rows = (res.data ?? []).filter(
              (item: CalendarItem) => item.date >= todayKey(),
            )
            rows.sort((a: CalendarItem, b: CalendarItem) =>
              a.date < b.date ? -1 : a.date > b.date ? 1 : 0,
            )
            celebrations.value = rows.slice(0, 100)
          })
          .catch(() => {
            celebrations.value = []
          }),
      )
    }

    if (canEvents.value) {
      const today = todayKey()
      jobs.push(
        api
          .get<{ data: CalendarItem[] }>('/api/calendar', {
            query: {
              date_from: today,
              date_to: today,
              item_type: 'event',
            },
          })
          .then((res) => {
            todayEvents.value = (res.data ?? []).slice(0, 50)
          })
          .catch(() => {
            todayEvents.value = []
          }),
      )
    }

    if (canAnnouncements.value) {
      jobs.push(
        api
          .get<{ data: AnnouncementRow[] }>('/api/announcements', {
            query: { limit: 50 },
          })
          .then((res) => {
            announcements.value = (res.data ?? []).slice(0, 50)
          })
          .catch(() => {
            announcements.value = []
          }),
      )
    }

    await Promise.all(jobs)
    loaded.value = true
    lastRefreshedAt.value = new Date()
    if (userId.value) writeSeenNow(userId.value)
  } catch {
    loadError.value = 'Could not load notifications.'
  } finally {
    loading.value = false
  }
}

const totalCount = computed(
  () =>
    overdue.value.length +
    todayEvents.value.length +
    celebrations.value.length +
    announcements.value.length,
)

const latestItemTime = computed(() =>
  latestTimestamp([
    ...overdue.value.map((row: VisitorRow) => row.next_follow_up_date ?? row.visit_date),
    ...celebrations.value.map((item: CalendarItem) => item.date),
    ...todayEvents.value.map((item: CalendarItem) => item.date),
    ...announcements.value.map((row: AnnouncementRow) => row.publish_from ?? null),
  ]),
)
const unread = computed(() =>
  computeUnread(totalCount.value, latestItemTime.value, lastSeenAt.value),
)

const tabs = computed<NotificationTab[]>(() => {
  const list: NotificationTab[] = [
    {
      key: 'all',
      label: 'All',
      count: totalCount.value,
      icon: 'i-lucide-bell',
      visible: true,
    },
    {
      key: 'followups',
      label: 'Overdue follow-ups',
      count: overdue.value.length,
      icon: 'i-lucide-user-round-x',
      visible: canFollowUps.value,
    },
    {
      key: 'events',
      label: 'Events today',
      count: todayEvents.value.length,
      icon: 'i-lucide-calendar-days',
      visible: canEvents.value,
    },
    {
      key: 'celebrations',
      label: 'Celebrations',
      count: celebrations.value.length,
      icon: 'i-lucide-party-popper',
      visible: canCelebrations.value,
    },
    {
      key: 'announcements',
      label: 'Announcements',
      count: announcements.value.length,
      icon: 'i-lucide-megaphone',
      visible: canAnnouncements.value,
    },
  ]
  return list.filter((tab) => tab.visible)
})

const visibleTabs = computed<NotificationTab[]>(() =>
  tabs.value.filter((tab: NotificationTab) => tab.visible),
)

function showSection(key: Exclude<SectionKey, 'all'>): boolean {
  return activeTab.value === 'all' || activeTab.value === key
}

watch(activeTab, (next: SectionKey) => {
  if (!tabs.value.some((tab: NotificationTab) => tab.key === next))
    activeTab.value = 'all'
})

function refresh(): void {
  void load()
}

watch(userId, (next: string | null) => {
  lastSeenAt.value = next ? readStoredSeen(next) : null
  if (next) void load()
})

onMounted(() => {
  const id = userId.value
  if (id) lastSeenAt.value = readStoredSeen(id)
  void load()
})
</script>

<template>
  <div>
    <PageHeader
      title="Notifications"
      description="Overdue follow-ups, events today, upcoming celebrations and announcements — each source stays permission-scoped."
    >
      <template #actions>
        <UButton
          icon="i-lucide-refresh-cw"
          color="neutral"
          variant="outline"
          label="Refresh"
          :loading="loading"
          @click="refresh"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="dashboard" active="/notifications" />

    <div
      class="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900"
    >
      <p class="text-sm text-gray-600 dark:text-gray-300">
        <template v-if="!hasAnySource">
          No notification sources are available to this account.
        </template>
        <template v-else-if="unread"> New notifications since your last visit. </template>
        <template v-else> You’re all caught up. </template>
      </p>
      <p v-if="lastRefreshedAt" class="text-xs text-gray-500 dark:text-gray-400">
        Updated
        {{
          lastRefreshedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        }}
      </p>
    </div>

    <UAlert
      v-if="loadError"
      class="mb-4"
      color="error"
      variant="subtle"
      title="Could not load notifications"
      :description="loadError"
    />

    <nav
      v-if="hasAnySource"
      aria-label="Notification sections"
      class="mb-4 flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
    >
      <UButton
        v-for="tab in visibleTabs"
        :key="tab.key"
        size="sm"
        :icon="tab.icon"
        :variant="activeTab === tab.key ? 'soft' : 'ghost'"
        :color="activeTab === tab.key ? 'primary' : 'neutral'"
        :label="`${tab.label} (${tab.count})`"
        @click="activeTab = tab.key"
      />
    </nav>

    <div
      v-if="loading && !loaded"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-12"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <EmptyState
      v-else-if="!hasAnySource"
      title="No notification sources"
      description="Your account does not currently have read access to newcomers, celebrations, events or announcements."
    />

    <EmptyState
      v-else-if="loaded && totalCount === 0"
      title="You’re all caught up"
      description="No overdue follow-ups, events today, upcoming celebrations or announcements in your scope."
    />

    <div v-else class="space-y-4">
      <UCard v-if="canFollowUps && showSection('followups')">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold">Overdue follow-ups</h2>
              <p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Open newcomer follow-ups whose next follow-up date is before today.
              </p>
            </div>
            <UButton
              to="/visitors?status=open"
              color="neutral"
              variant="outline"
              size="xs"
              label="Open newcomers"
            />
          </div>
        </template>
        <p v-if="overdue.length === 0" class="text-sm text-gray-500">
          No overdue follow-ups.
        </p>
        <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
          <li v-for="row in overdue" :key="row.id">
            <NuxtLink
              :to="`/visitors/${row.id}`"
              class="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <span>
                <span class="block text-sm font-medium text-gray-900 dark:text-white">
                  {{ visitorName(row) }}
                </span>
                <span class="text-xs text-gray-500 dark:text-gray-400">
                  Due {{ formatDay(row.next_follow_up_date ?? row.visit_date) }}
                  {{ row.follow_up_owner ? `· ${row.follow_up_owner}` : '' }}
                </span>
              </span>
              <UBadge color="warning" variant="subtle" size="sm">Overdue</UBadge>
            </NuxtLink>
          </li>
        </ul>
      </UCard>

      <UCard v-if="canEvents && showSection('events')">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold">Events today</h2>
              <p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Published events happening today in your scope.
              </p>
            </div>
            <UButton
              to="/calendar?view=day"
              color="neutral"
              variant="outline"
              size="xs"
              label="Open calendar"
            />
          </div>
        </template>
        <p v-if="todayEvents.length === 0" class="text-sm text-gray-500">
          No events today.
        </p>
        <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
          <li v-for="item in todayEvents" :key="item.id">
            <NuxtLink
              :to="item.href ?? '/calendar'"
              class="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <span>
                <span class="block text-sm font-medium text-gray-900 dark:text-white">
                  {{ item.title }}
                  <span
                    v-if="item.total_days && item.day_index"
                    class="ml-1 text-xs font-normal text-gray-500"
                  >
                    Day {{ item.day_index }}/{{ item.total_days }}
                  </span>
                </span>
                <span class="text-xs text-gray-500 dark:text-gray-400">
                  {{ formatDay(item.date) }}
                </span>
              </span>
              <UBadge color="info" variant="subtle" size="sm">Today</UBadge>
            </NuxtLink>
          </li>
        </ul>
      </UCard>

      <UCard v-if="canCelebrations && showSection('celebrations')">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold">Birthdays &amp; anniversaries</h2>
              <p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Celebrations in the next 14 days for the people you can see.
              </p>
            </div>
            <UButton
              to="/celebrations"
              color="neutral"
              variant="outline"
              size="xs"
              label="Open celebrations"
            />
          </div>
        </template>
        <p v-if="celebrations.length === 0" class="text-sm text-gray-500">
          Nothing in the next 14 days.
        </p>
        <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
          <li
            v-for="item in celebrations"
            :key="`${item.item_type}-${item.id}-${item.date}`"
          >
            <NuxtLink
              :to="item.href ?? '/celebrations'"
              class="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <span>
                <span class="block text-sm font-medium text-gray-900 dark:text-white">
                  {{ item.title }}
                </span>
                <span class="text-xs text-gray-500 dark:text-gray-400">
                  {{ celebrationDetail(item) }}
                </span>
              </span>
              <UBadge
                :color="item.item_type === 'anniversary' ? 'warning' : 'primary'"
                variant="subtle"
                size="sm"
              >
                {{ item.item_type === 'anniversary' ? 'Anniversary' : 'Birthday' }}
              </UBadge>
            </NuxtLink>
          </li>
        </ul>
      </UCard>

      <UCard v-if="canAnnouncements && showSection('announcements')">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="text-sm font-semibold">Announcements</h2>
              <p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                Latest notices published for your scope.
              </p>
            </div>
            <UButton
              to="/announcements"
              color="neutral"
              variant="outline"
              size="xs"
              label="Open announcements"
            />
          </div>
        </template>
        <p v-if="announcements.length === 0" class="text-sm text-gray-500">
          No announcements.
        </p>
        <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
          <li v-for="row in announcements" :key="String(row.id)">
            <NuxtLink
              :to="`/announcements/${String(row.id)}`"
              class="flex flex-wrap items-center justify-between gap-2 rounded-lg px-2 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-900/60"
            >
              <span>
                <span class="block text-sm font-medium text-gray-900 dark:text-white">
                  {{ row.title }}
                </span>
                <span
                  v-if="row.publish_from"
                  class="text-xs text-gray-500 dark:text-gray-400"
                >
                  {{ formatDay(row.publish_from) }}
                </span>
              </span>
              <UBadge color="neutral" variant="subtle" size="sm">Notice</UBadge>
            </NuxtLink>
          </li>
        </ul>
      </UCard>
    </div>
  </div>
</template>
