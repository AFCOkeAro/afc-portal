<script setup lang="ts">
/**
 * Telegram mini app MVP: weekly attendance, upcoming events and latest branch
 * reports for the person linked to the Telegram chat. Telegram supplies
 * signed initData; the server verifies it before returning scoped data.
 */
definePageMeta({ layout: false })
useHead({ title: 'AFC Portal mini app' })

interface TelegramWebApp {
  ready?: () => void
  expand?: () => void
  initData?: string
  initDataUnsafe?: {
    user?: { id?: number | string; first_name?: string; last_name?: string }
  }
}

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
const copied = ref(false)
const initialUrlInitData = import.meta.client ? initDataFromUrl() : ''

function telegramWindow(): { Telegram?: { WebApp?: TelegramWebApp } } {
  return window as unknown as { Telegram?: { WebApp?: TelegramWebApp } }
}

function extractLaunchData(raw: string): string {
  if (!raw) return ''
  const marker = 'tgWebAppData='
  const idx = raw.indexOf(marker)
  if (idx === -1) return ''
  let rest = raw.slice(idx + marker.length)
  // Launch parameters after initData are tgWebAppVersion/Platform/ThemeParams...
  const next = rest.search(
    /&tgWebApp(?:Version|Platform|ThemeParams|StartParam|BotInline|InitData)=/,
  )
  if (next !== -1) rest = rest.slice(0, next)
  try {
    return decodeURIComponent(rest)
  } catch {
    return rest
  }
}

function initDataFromUrl(): string {
  try {
    const hash = window.location.hash.replace(/^#/, '')
    const fromHash = extractLaunchData(hash)
    if (fromHash) return fromHash
    const search = window.location.search.replace(/^\?/, '')
    return extractLaunchData(search)
  } catch {
    return ''
  }
}

function loadTelegramSdk(): Promise<TelegramWebApp | null> {
  return new Promise((resolve) => {
    const existing = telegramWindow().Telegram?.WebApp
    if (existing) {
      resolve(existing)
      return
    }
    const existingScript = document.querySelector<HTMLScriptElement>(
      'script[src="https://telegram.org/js/telegram-web-app.js"]',
    )
    const finish = () => resolve(telegramWindow().Telegram?.WebApp ?? null)
    if (existingScript) {
      if (telegramWindow().Telegram?.WebApp) finish()
      else {
        existingScript.addEventListener('load', finish, { once: true })
        existingScript.addEventListener('error', () => resolve(null), { once: true })
        setTimeout(finish, 4000)
      }
      return
    }
    const script = document.createElement('script')
    script.src = 'https://telegram.org/js/telegram-web-app.js'
    script.async = true
    script.onload = finish
    script.onerror = () => resolve(null)
    document.head.appendChild(script)
    setTimeout(finish, 4000)
  })
}

async function waitForInitData(tg: TelegramWebApp | null): Promise<string> {
  // Wait for the SDK's signed initData first — the URL hash can be partially
  // encoded/truncated by some Telegram clients, so it is only a fallback.
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const fromSdk = tg?.initData ?? telegramWindow().Telegram?.WebApp?.initData ?? ''
    if (fromSdk) return fromSdk
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return initialUrlInitData || initDataFromUrl()
}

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

async function copyChatId(): Promise<void> {
  const chatId = data.value?.chatId ?? ''
  if (!chatId) return
  let ok = false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(chatId)
      ok = true
    }
  } catch {
    // Fall back to the legacy hidden-textarea copy below.
  }
  if (!ok) {
    try {
      const area = document.createElement('textarea')
      area.value = chatId
      area.setAttribute('readonly', '')
      area.style.position = 'fixed'
      area.style.top = '0'
      area.style.left = '0'
      area.style.width = '1px'
      area.style.height = '1px'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.focus()
      area.select()
      area.setSelectionRange(0, chatId.length)
      ok = document.execCommand('copy')
      document.body.removeChild(area)
    } catch {
      ok = false
    }
  }
  copied.value = ok
  if (!ok) {
    const el = document.getElementById('telegram-chat-id')
    el?.focus()
  }
  setTimeout(() => {
    copied.value = false
  }, 2200)
}

onMounted(async () => {
  try {
    const tg = await loadTelegramSdk()
    tg?.ready?.()
    tg?.expand?.()
    const initData = await waitForInitData(tg)
    if (!initData) {
      errorMessage.value =
        'Open the mini app from the church Telegram bot: send /app and tap the Open portal mini app button, or tap the Open App menu button on the bot.'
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
    const err = cause as {
      message?: string
      data?: { statusMessage?: string; data?: { reason?: string } }
    }
    errorMessage.value =
      err.data?.data?.reason ??
      err.data?.statusMessage ??
      err.message ??
      'Could not load the mini app. Reopen it from Telegram.'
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
        <p class="mt-3 text-gray-600 dark:text-gray-300">Your chat ID:</p>
        <button
          id="telegram-chat-id"
          type="button"
          class="mt-2 w-full select-all rounded-lg bg-primary-50 px-3 py-3 text-center transition active:scale-[0.99] dark:bg-primary-950"
          :aria-label="`Copy chat ID ${data.chatId}`"
          @click="copyChatId"
        >
          <code
            class="font-mono text-2xl font-bold text-primary-700 dark:text-primary-200"
            >`{{ data.chatId }}`</code
          >
        </button>
        <p class="mt-2 text-xs font-medium text-primary-700 dark:text-primary-300">
          {{
            copied
              ? 'Copied to clipboard ✓'
              : 'Tap the code above to copy (long-press if tap does not copy)'
          }}
        </p>
        <p class="mt-2 text-gray-600 dark:text-gray-300">
          Tap the above number to copy it and paste it in your profile, or send it to the
          Area Admin Officer with your name and branch.
        </p>
      </div>
      <template v-else-if="data && data.attendance">
        <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
          <p class="text-sm font-semibold">{{ data.name }}</p>
          <p class="text-xs text-gray-500">📍 {{ data.scopeLabel }}</p>
          <button
            type="button"
            class="mt-2 inline-flex items-center gap-1 rounded-md bg-gray-100 px-2 py-1 font-mono text-xs text-gray-600 active:scale-[0.98] dark:bg-gray-800 dark:text-gray-300"
            :aria-label="`Copy chat ID ${data.chatId}`"
            @click="copyChatId"
          >
            Chat ID: {{ data.chatId }}
            <span class="text-primary-600">{{
              copied ? 'Copied ✓' : 'Tap to copy'
            }}</span>
          </button>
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
