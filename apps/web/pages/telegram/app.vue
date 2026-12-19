<script setup lang="ts">
/**
 * Telegram mini app MVP: weekly attendance, upcoming events and latest branch
 * reports for the person linked to the Telegram chat. Telegram supplies
 * signed initData; the server verifies it before returning scoped data.
 */
definePageMeta({ layout: false })
useHead({
  title: 'AFC Portal mini app',
  script: [{ src: 'https://telegram.org/js/telegram-web-app.js', defer: true }],
})

interface MiniEvent {
  id: string
  title: string
  startAt: string
  location: string | null
  branchName: string | null
}
interface MiniReport {
  id: string
  month: string
  branchName: string | null
  status: string
  youthAttendance: number
  prayerAttendance: number
}
interface MiniData {
  linked: boolean
  chatId: string
  name: string
  scopeLabel: string | null
  attendance: {
    recent: Array<{
      id: string
      date: string
      title: string
      headcount: number
      sessionType: string
    }>
    last7Total: number
    last7Sessions: number
    average28: number | null
    sessions28: number
  } | null
  events: MiniEvent[]
  reports: MiniReport[]
}

const loading = ref(true)
const errorMessage = ref('')
const data = ref<MiniData | null>(null)

function formatDateTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleDateString('en-NG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Africa/Lagos',
  })
}

onMounted(async () => {
  try {
    const tg = (
      window as unknown as {
        Telegram?: { WebApp?: { ready(): void; expand?(): void; initData?: string } }
      }
    ).Telegram?.WebApp
    tg?.ready?.()
    tg?.expand?.()
    const initData = tg?.initData ?? ''
    if (!initData) {
      errorMessage.value = 'Open this page from the church Telegram bot with /app.'
      return
    }
    const fetcher = $fetch as unknown as (
      url: string,
      options: { headers: Record<string, string> },
    ) => Promise<{ data: MiniData }>
    const res = await fetcher('/api/telegram/mini', {
      headers: { 'x-telegram-init-data': initData },
    })
    data.value = res.data
  } catch (cause) {
    errorMessage.value =
      cause instanceof Error
        ? cause.message
        : 'Could not load the mini app. Reopen it from Telegram.'
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div
    class="min-h-screen bg-gray-50 p-4 text-gray-900 dark:bg-gray-950 dark:text-gray-100"
  >
    <div class="mx-auto max-w-xl space-y-4">
      <div class="flex items-center gap-3">
        <div
          class="flex size-10 items-center justify-center rounded-xl bg-primary-600 text-lg font-bold text-white"
        >
          ⛪
        </div>
        <div>
          <h1 class="text-lg font-semibold">AFC Portal</h1>
          <p class="text-xs text-gray-500">Attendance, events &amp; reports</p>
        </div>
      </div>

      <div
        v-if="loading"
        class="rounded-xl bg-white p-6 text-center text-sm text-gray-500 dark:bg-gray-900"
      >
        Loading your scope…
      </div>
      <div
        v-else-if="errorMessage"
        class="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
      >
        {{ errorMessage }}
      </div>
      <div
        v-else-if="data && !data.linked"
        class="rounded-xl bg-white p-4 text-sm dark:bg-gray-900"
      >
        <p class="font-medium">This Telegram chat is not linked yet.</p>
        <p class="mt-2 text-gray-600 dark:text-gray-300">Your Telegram chat ID is:</p>
        <p class="mt-1 rounded-lg bg-gray-100 p-2 font-mono text-base dark:bg-gray-800">
          {{ data.chatId }}
        </p>
        <p class="mt-2 text-gray-600 dark:text-gray-300">
          Ask the church office to add this ID to your person profile under Telegram
          pastor report, then reopen this app.
        </p>
      </div>
      <template v-else-if="data && data.attendance">
        <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
          <p class="text-sm font-semibold">{{ data.name }}</p>
          <p class="text-xs text-gray-500">📍 {{ data.scopeLabel }}</p>
        </div>

        <div class="grid grid-cols-2 gap-3">
          <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
            <p class="text-xs text-gray-500">Last 7 days attendance</p>
            <p class="mt-1 text-2xl font-bold tabular-nums">
              {{ data.attendance.last7Total }}
            </p>
            <p class="text-xs text-gray-500">
              {{ data.attendance.last7Sessions }} session(s)
            </p>
          </div>
          <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
            <p class="text-xs text-gray-500">4-week average</p>
            <p class="mt-1 text-2xl font-bold tabular-nums">
              {{ data.attendance.average28 === null ? '—' : data.attendance.average28 }}
            </p>
            <p class="text-xs text-gray-500">
              {{ data.attendance.sessions28 }} session(s)
            </p>
          </div>
        </div>

        <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
          <h2 class="text-sm font-semibold">📅 Upcoming events</h2>
          <ul v-if="data.events.length > 0" class="mt-3 space-y-2 text-sm">
            <li
              v-for="event in data.events"
              :key="event.id"
              class="border-b border-gray-100 pb-2 last:border-0 dark:border-gray-800"
            >
              <p class="font-medium">{{ event.title }}</p>
              <p class="text-xs text-gray-500">
                {{ formatDateTime(event.startAt) }}
                <span v-if="event.location"> · {{ event.location }}</span>
                <span v-if="event.branchName"> · {{ event.branchName }}</span>
              </p>
            </li>
          </ul>
          <p v-else class="mt-2 text-sm text-gray-500">
            No upcoming events in your scope.
          </p>
        </div>

        <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
          <h2 class="text-sm font-semibold">📊 Recent attendance</h2>
          <ul v-if="data.attendance.recent.length > 0" class="mt-3 space-y-1 text-sm">
            <li
              v-for="row in data.attendance.recent"
              :key="row.id"
              class="flex justify-between gap-3"
            >
              <span class="truncate">{{ row.date }} · {{ row.title }}</span>
              <span class="font-semibold tabular-nums">{{ row.headcount }}</span>
            </li>
          </ul>
          <p v-else class="mt-2 text-sm text-gray-500">
            No attendance sessions recorded recently.
          </p>
        </div>

        <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
          <h2 class="text-sm font-semibold">📝 Recent branch reports</h2>
          <ul v-if="data.reports.length > 0" class="mt-3 space-y-2 text-sm">
            <li
              v-for="report in data.reports"
              :key="report.id"
              class="border-b border-gray-100 pb-2 last:border-0 dark:border-gray-800"
            >
              <div class="flex items-center justify-between gap-2">
                <span class="font-medium"
                  >{{ report.month }} · {{ report.branchName }}</span
                >
                <span class="text-xs text-gray-500">{{ report.status }}</span>
              </div>
              <p class="text-xs text-gray-500">
                Youth attendance: {{ report.youthAttendance }} · Prayer:
                {{ report.prayerAttendance }}
              </p>
            </li>
          </ul>
          <p v-else class="mt-2 text-sm text-gray-500">No branch reports yet.</p>
        </div>
      </template>
    </div>
  </div>
</template>
