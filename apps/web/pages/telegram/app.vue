<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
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
  initDataUnsafe?: Record<string, unknown>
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
interface MiniFeedbackQuestion {
  key: string
  label: string
  type: string
  options: string[]
}
interface MiniFeedbackEvent {
  id: string
  title: string
  startAt: string | null
  location: string | null
  branchId: string | null
  branchName: string | null
  feedbackQuestions: MiniFeedbackQuestion[]
}
interface MiniPermissions {
  canSubmitAttendance: boolean
  canSubmitYouthReport: boolean
  canSubmitQuarterlyReport: boolean
  canSubmitFeedback: boolean
  canSubmitSundaySchool: boolean
  roles: string[]
  roleLabel: string
}
interface MiniData {
  linked: boolean
  chatId: string
  name: string
  scopeLabel: string | null
  feedbackEvents: MiniFeedbackEvent[]
  permissions: MiniPermissions
  branches: Array<{ id: string; name: string }>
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
type MiniTab =
  'overview' | 'attendance' | 'sunday_school' | 'youth' | 'quarterly' | 'feedback'
const activeTab = ref<MiniTab>('overview')
const submitting = ref(false)
const submitMessage = ref('')
const submitError = ref('')
const miniHeaders = ref<Record<string, string>>({})
const inputClass =
  'min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'

function lastSundayLocal(): string {
  const now = new Date()
  const date = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 12),
  )
  date.setUTCDate(date.getUTCDate() - date.getUTCDay())
  return date.toISOString().slice(0, 10)
}
function previousMonthValue(): string {
  const now = new Date()
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
  return date.toISOString().slice(0, 7)
}
function quarterOptions(): string[] {
  const now = new Date()
  const out: string[] = []
  for (let i = 0; i < 6; i += 1) {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i * 3, 1))
    const q = Math.floor(date.getUTCMonth() / 3) + 1
    out.push(`${date.getUTCFullYear()}-Q${q}`)
  }
  return [...new Set(out)]
}
const attendanceForm = reactive({
  branch: '',
  service_date: lastSundayLocal(),
  service_key: 'sunday_school',
  men: 0,
  women: 0,
  children: 0,
  newcomers: 0,
  salvation: 0,
  sanctification: 0,
  baptism_holy_ghost: 0,
  healing: 0,
  reanointing: 0,
  other_count: 0,
})
const youthForm = reactive({
  branch: '',
  report_month: previousMonthValue(),
  youth_service_held: true,
  youth_services_count: 0,
  youth_attendance_total: 0,
  prayer_meeting_held: true,
  prayer_meetings_count: 0,
  prayer_attendance_total: 0,
  outreach_held: false,
  outreach_count: 0,
  outreach_types: '',
  souls_won: 0,
  follow_ups: 0,
  campuses_covered: '',
  campus_fellowships_count: 0,
  campus_student_attendance: 0,
  major_activities: '',
  revivals_count: 0,
  special_programs: '',
  youth_initiatives: '',
  challenges: '',
  achievements: '',
  next_month_plans: '',
})
const quarterlyForm = reactive({
  branch: '',
  quarter: quarterOptions()[0] ?? '',
  worship_activities: '',
  special_programs: '',
  outreach_evangelism: '',
  welfare_followup: '',
  member_care: '',
  infrastructure_status: '',
  ongoing_projects: '',
  recent_projects: '',
  challenges: '',
  next_quarter_plan: '',
  testimony: '',
  other_notes: '',
})
const feedbackForm = reactive({
  event: '',
  branch: '',
  rating: 5,
  message: '',
  contact: '',
  answers: {} as Record<string, string>,
})
const branches = computed<Array<{ id: string; name: string }>>(
  () => data.value?.branches ?? [],
)
const feedbackEvents = computed<MiniFeedbackEvent[]>(
  () => data.value?.feedbackEvents ?? [],
)

function ensureFormDefaults(): void {
  const firstBranch = branches.value[0]?.id ?? ''
  if (
    !attendanceForm.branch ||
    !branches.value.some((b) => b.id === attendanceForm.branch)
  ) {
    attendanceForm.branch = firstBranch
  }
  if (!youthForm.branch || !branches.value.some((b) => b.id === youthForm.branch)) {
    youthForm.branch = firstBranch
  }
  if (
    !quarterlyForm.branch ||
    !branches.value.some((b) => b.id === quarterlyForm.branch)
  ) {
    quarterlyForm.branch = firstBranch
  }
  if (
    !feedbackForm.event ||
    !feedbackEvents.value.some((e) => e.id === feedbackForm.event)
  ) {
    feedbackForm.event = feedbackEvents.value[0]?.id ?? ''
    feedbackForm.answers = {}
  }
  if (!feedbackForm.branch || !branches.value.some((b) => b.id === feedbackForm.branch)) {
    feedbackForm.branch = firstBranch
  }
}

const selectedFeedbackEvent = computed<MiniFeedbackEvent | null>(
  () => feedbackEvents.value.find((e) => e.id === feedbackForm.event) ?? null,
)

function submitErrorText(cause: unknown): string {
  const err = cause as {
    message?: string
    data?: { statusMessage?: string; data?: { reason?: string } }
  }
  return (
    err.data?.data?.reason ??
    err.data?.statusMessage ??
    err.message ??
    'Could not submit. Try again.'
  )
}

async function refreshMini(): Promise<void> {
  const fetcher = $fetch as unknown as (
    url: string,
    options: { headers: Record<string, string> },
  ) => Promise<{ data: MiniData }>
  const res = await fetcher('/api/telegram/mini', { headers: miniHeaders.value })
  data.value = res.data
  ensureFormDefaults()
}

async function postMini(path: string, body: Record<string, unknown>): Promise<void> {
  await (
    $fetch as unknown as (
      url: string,
      options: {
        method: 'POST'
        headers: Record<string, string>
        body: Record<string, unknown>
      },
    ) => Promise<unknown>
  )(path, {
    method: 'POST',
    headers: miniHeaders.value,
    body,
  })
}

async function submitAttendance(): Promise<void> {
  submitting.value = true
  submitMessage.value = ''
  submitError.value = ''
  try {
    await postMini('/api/telegram/mini/attendance', { ...attendanceForm })
    submitMessage.value = 'Attendance saved ✓'
    await refreshMini()
  } catch (cause) {
    submitError.value = submitErrorText(cause)
  } finally {
    submitting.value = false
  }
}

async function submitYouthReport(): Promise<void> {
  submitting.value = true
  submitMessage.value = ''
  submitError.value = ''
  try {
    await postMini('/api/telegram/mini/youth-report', { ...youthForm })
    submitMessage.value = 'Youth monthly report submitted ✓'
    await refreshMini()
  } catch (cause) {
    submitError.value = submitErrorText(cause)
  } finally {
    submitting.value = false
  }
}

async function submitQuarterlyReport(): Promise<void> {
  submitting.value = true
  submitMessage.value = ''
  submitError.value = ''
  try {
    await postMini('/api/telegram/mini/quarterly-report', { ...quarterlyForm })
    submitMessage.value = 'Church quarterly report submitted ✓'
    await refreshMini()
  } catch (cause) {
    submitError.value = submitErrorText(cause)
  } finally {
    submitting.value = false
  }
}

async function submitFeedback(): Promise<void> {
  submitting.value = true
  submitMessage.value = ''
  submitError.value = ''
  try {
    await postMini('/api/telegram/mini/feedback', {
      event: feedbackForm.event,
      branch: selectedFeedbackEvent.value?.branchId ? undefined : feedbackForm.branch,
      rating: Number(feedbackForm.rating) || undefined,
      message: feedbackForm.message,
      contact: feedbackForm.contact,
      answers: feedbackForm.answers,
    })
    submitMessage.value = 'Feedback sent ✓'
    feedbackForm.message = ''
    feedbackForm.contact = ''
    feedbackForm.answers = {}
  } catch (cause) {
    submitError.value = submitErrorText(cause)
  } finally {
    submitting.value = false
  }
}

const ssLoading = ref(false)
const ssSaving = ref(false)
const ssError = ref('')
const ssBranch = ref('')
const ssDate = ref(lastSundayLocal())
const ssClasses = ref<
  Array<{
    id: string
    name: string
    level: string | null
    registerId: string | null
    students: Array<{ id: string; name: string; present: boolean }>
  }>
>([])
const ssClassId = ref('')
const ssPresent = ref<Record<string, boolean>>({})
const ssSelectedClass = computed(
  () => ssClasses.value.find((c) => c.id === ssClassId.value) ?? null,
)
async function loadSundaySchool(): Promise<void> {
  ssLoading.value = true
  ssError.value = ''
  try {
    if (!ssBranch.value) ssBranch.value = branches.value[0]?.id ?? ''
    const fetcher = $fetch as unknown as (
      url: string,
      options: { headers: Record<string, string>; query: Record<string, string> },
    ) => Promise<{ data: { classes: typeof ssClasses.value } }>
    const res = await fetcher('/api/telegram/mini/sunday-school', {
      headers: miniHeaders.value,
      query: { branch: ssBranch.value, date: ssDate.value },
    })
    ssClasses.value = res.data.classes ?? []
    if (!ssClasses.value.some((c) => c.id === ssClassId.value))
      ssClassId.value = ssClasses.value[0]?.id ?? ''
    const selected = ssClasses.value.find((c) => c.id === ssClassId.value)
    const map: Record<string, boolean> = {}
    for (const student of selected?.students ?? []) map[student.id] = student.present
    ssPresent.value = map
  } catch (cause) {
    ssError.value = submitErrorText(cause)
  } finally {
    ssLoading.value = false
  }
}
function chooseSundayClass(): void {
  const selected = ssSelectedClass.value
  const map: Record<string, boolean> = {}
  for (const student of selected?.students ?? []) map[student.id] = student.present
  ssPresent.value = map
}
async function saveSundaySchool(): Promise<void> {
  if (!ssClassId.value) return
  ssSaving.value = true
  ssError.value = ''
  submitMessage.value = ''
  try {
    const present = Object.entries(ssPresent.value)
      .filter(([, v]) => v)
      .map(([id]) => id)
    await postMini('/api/telegram/mini/sunday-school', {
      class: ssClassId.value,
      service_date: ssDate.value,
      present,
    })
    submitMessage.value = 'Sunday School attendance saved ✓'
    await loadSundaySchool()
  } catch (cause) {
    ssError.value = submitErrorText(cause)
  } finally {
    ssSaving.value = false
  }
}

const initialLocation =
  import.meta.client && typeof window !== 'undefined'
    ? {
        hash: window.location.hash,
        search: window.location.search,
        href: window.location.href,
      }
    : { hash: '', search: '', href: '' }

function telegramWindow(): {
  Telegram?: {
    WebApp?: TelegramWebApp
    WebView?: { initParams?: Record<string, string> }
  }
} {
  return window as unknown as {
    Telegram?: {
      WebApp?: TelegramWebApp
      WebView?: { initParams?: Record<string, string> }
    }
  }
}

function decodeInitData(value: string): string {
  let current = value.trim()
  if (current.startsWith('?') || current.startsWith('#')) current = current.slice(1)
  for (
    let pass = 0;
    pass < 3 &&
    !current.includes('hash=') &&
    !current.includes('signature=') &&
    /%3D|%26/i.test(current);
    pass += 1
  ) {
    try {
      const decoded = decodeURIComponent(current)
      if (decoded === current) break
      current = decoded
    } catch {
      break
    }
  }
  return current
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
  return decodeInitData(rest)
}

function initDataFromUrlParts(hash: string, search: string): string[] {
  const out: string[] = []
  for (const raw of [hash.replace(/^#/, ''), search.replace(/^\?/, '')]) {
    if (!raw) continue
    try {
      const fromParams = new URLSearchParams(raw).get('tgWebAppData')
      if (fromParams) out.push(decodeInitData(fromParams))
    } catch {
      // Try raw marker extraction below.
    }
    const fromMarker = extractLaunchData(raw)
    if (fromMarker) out.push(fromMarker)
  }
  return out
}

function initDataFromUnsafe(unsafe: Record<string, unknown> | undefined): string {
  if (!unsafe || typeof unsafe !== 'object') return ''
  const hash = typeof unsafe.hash === 'string' ? unsafe.hash : ''
  if (!hash) return ''
  const pairs: string[] = []
  for (const [key, value] of Object.entries(unsafe)) {
    if (key === 'hash' || value === undefined || value === null) continue
    const encoded =
      typeof value === 'string'
        ? value
        : typeof value === 'number'
          ? String(value)
          : typeof value === 'object'
            ? JSON.stringify(value)
            : ''
    if (!encoded) continue
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(encoded)}`)
  }
  pairs.push(`hash=${encodeURIComponent(hash)}`)
  return pairs.join('&')
}

function initDataCandidates(tg: TelegramWebApp | null): string[] {
  const raw: string[] = []
  if (tg?.initData) raw.push(tg.initData)
  const fromSdkParams = telegramWindow().Telegram?.WebView?.initParams?.tgWebAppData
  if (fromSdkParams) raw.push(fromSdkParams)
  const fromUnsafe = initDataFromUnsafe(tg?.initDataUnsafe)
  if (fromUnsafe) raw.push(fromUnsafe)
  if (import.meta.client) {
    raw.push(
      ...initDataFromUrlParts(initialLocation.hash, initialLocation.search),
      ...initDataFromUrlParts(window.location.hash, window.location.search),
    )
    const fromHref = extractLaunchData(initialLocation.href)
    if (fromHref) raw.push(fromHref)
    const fromCurrentHref = extractLaunchData(window.location.href)
    if (fromCurrentHref) raw.push(fromCurrentHref)
  }
  const seen = new Set<string>()
  const candidates: string[] = []
  for (const item of raw) {
    const normalized = decodeInitData(item)
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    candidates.push(normalized)
  }
  return candidates.sort((a, b) => {
    const aValid = a.includes('hash=') || a.includes('signature=') ? 1 : 0
    const bValid = b.includes('hash=') || b.includes('signature=') ? 1 : 0
    if (aValid !== bValid) return bValid - aValid
    return b.length - a.length
  })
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

async function waitForInitData(tg: TelegramWebApp | null): Promise<string[]> {
  // Wait for the SDK's signed initData first; URL launch data can be partially
  // encoded/truncated by some Telegram clients, so it is only a fallback.
  let best: string[] = []
  for (let attempt = 0; attempt < 40; attempt += 1) {
    const candidates = initDataCandidates(tg)
    if (candidates.length > 0) {
      best = candidates
      if (candidates[0]!.includes('hash=') || candidates[0]!.includes('signature=')) {
        return candidates
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  return best.length > 0 ? best : initDataCandidates(tg)
}

function safeKeys(value: string): string[] {
  try {
    return [...new URLSearchParams(value).keys()].slice(0, 20)
  } catch {
    return []
  }
}

function base64Url(value: string): string {
  const bytes = new TextEncoder().encode(value)
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function telegramDebugPayload(tg: TelegramWebApp | null, candidates: string[]): string {
  const payload = {
    hrefLen: initialLocation.href.length,
    hashLen: initialLocation.hash.length,
    searchLen: initialLocation.search.length,
    hashParamKeys: safeKeys(initialLocation.hash.replace(/^#/, '')),
    searchParamKeys: safeKeys(initialLocation.search.replace(/^\?/, '')),
    sdkLoaded: Boolean(tg),
    sdkInitLen: String(tg?.initData ?? '').length,
    sdkInitKeys: safeKeys(String(tg?.initData ?? '')),
    webViewInitParamKeys: Object.keys(
      telegramWindow().Telegram?.WebView?.initParams ?? {},
    ).slice(0, 20),
    unsafeKeys: Object.keys(tg?.initDataUnsafe ?? {}).slice(0, 20),
    candidates: candidates.slice(0, 6).map((value) => ({
      length: value.length,
      keys: safeKeys(value),
      hasHash: value.includes('hash='),
      hasSignature: value.includes('signature='),
    })),
  }
  return encodeURIComponent(JSON.stringify(payload))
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

watch(activeTab, (tab: MiniTab) => {
  if (tab === 'sunday_school' && miniHeaders.value['x-telegram-init-data'])
    void loadSundaySchool()
})

onMounted(async () => {
  try {
    const tg = await loadTelegramSdk()
    tg?.ready?.()
    tg?.expand?.()
    const candidates = await waitForInitData(tg)
    const initData = candidates[0] ?? ''
    if (!initData) {
      errorMessage.value =
        'Open the mini app from the church Telegram bot: send /app and tap the Open portal mini app button, or tap the Open App menu button on the bot.'
      return
    }
    const fetcher = $fetch as unknown as (
      url: string,
      options: { headers: Record<string, string> },
    ) => Promise<{ data: MiniData }>
    miniHeaders.value = {
      'x-telegram-init-data': initData,
      'x-telegram-init-data-candidates': base64Url(
        JSON.stringify(candidates.slice(0, 3)),
      ),
      'x-telegram-debug': telegramDebugPayload(tg, candidates),
    }
    const res = await fetcher('/api/telegram/mini', {
      headers: miniHeaders.value,
    })
    data.value = res.data
    ensureFormDefaults()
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

        <div class="flex flex-wrap gap-2">
          <button
            type="button"
            class="min-h-11 rounded-full px-3 py-1.5 text-xs font-semibold"
            :class="
              activeTab === 'overview'
                ? 'bg-primary-600 text-white'
                : 'bg-white text-gray-600 dark:bg-gray-900 dark:text-gray-300'
            "
            @click="activeTab = 'overview'"
          >
            Overview
          </button>
          <button
            v-if="data.permissions.canSubmitAttendance"
            type="button"
            class="min-h-11 rounded-full px-3 py-1.5 text-xs font-semibold"
            :class="
              activeTab === 'attendance'
                ? 'bg-primary-600 text-white'
                : 'bg-white text-gray-600 dark:bg-gray-900 dark:text-gray-300'
            "
            @click="activeTab = 'attendance'"
          >
            Attendance
          </button>
          <button
            v-if="data.permissions.canSubmitSundaySchool"
            type="button"
            class="min-h-11 rounded-full px-3 py-1.5 text-xs font-semibold"
            :class="
              activeTab === 'sunday_school'
                ? 'bg-primary-600 text-white'
                : 'bg-white text-gray-600 dark:bg-gray-900 dark:text-gray-300'
            "
            @click="activeTab = 'sunday_school'"
          >
            Sunday School
          </button>
          <button
            v-if="data.permissions.canSubmitYouthReport"
            type="button"
            class="min-h-11 rounded-full px-3 py-1.5 text-xs font-semibold"
            :class="
              activeTab === 'youth'
                ? 'bg-primary-600 text-white'
                : 'bg-white text-gray-600 dark:bg-gray-900 dark:text-gray-300'
            "
            @click="activeTab = 'youth'"
          >
            Youth report
          </button>
          <button
            v-if="data.permissions.canSubmitQuarterlyReport"
            type="button"
            class="min-h-11 rounded-full px-3 py-1.5 text-xs font-semibold"
            :class="
              activeTab === 'quarterly'
                ? 'bg-primary-600 text-white'
                : 'bg-white text-gray-600 dark:bg-gray-900 dark:text-gray-300'
            "
            @click="activeTab = 'quarterly'"
          >
            Quarterly
          </button>
          <button
            v-if="data.permissions.canSubmitFeedback"
            type="button"
            class="min-h-11 rounded-full px-3 py-1.5 text-xs font-semibold"
            :class="
              activeTab === 'feedback'
                ? 'bg-primary-600 text-white'
                : 'bg-white text-gray-600 dark:bg-gray-900 dark:text-gray-300'
            "
            @click="activeTab = 'feedback'"
          >
            Feedback
          </button>
        </div>

        <div
          v-if="submitMessage"
          class="rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200"
        >
          {{ submitMessage }}
        </div>
        <div
          v-if="ssError"
          class="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
        >
          {{ ssError }}
        </div>
        <div
          v-if="submitError"
          class="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
        >
          {{ submitError }}
        </div>

        <template v-if="activeTab === 'overview'">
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

        <template v-else-if="activeTab === 'attendance'">
          <form
            class="space-y-4 rounded-xl bg-white p-4 dark:bg-gray-900"
            @submit.prevent="submitAttendance"
          >
            <h2 class="text-sm font-semibold">Record attendance</h2>
            <p class="text-xs text-gray-500">
              Signed in as {{ data.permissions.roleLabel }}. The branch pastor and zonal
              leaders receive a copy after submission.
            </p>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="text-xs text-gray-500">
                Branch
                <select v-model="attendanceForm.branch" :class="inputClass" class="mt-1">
                  <option v-for="branch in branches" :key="branch.id" :value="branch.id">
                    {{ branch.name }}
                  </option>
                </select>
              </label>
              <label class="text-xs text-gray-500">
                Date
                <input
                  v-model="attendanceForm.service_date"
                  type="date"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500 sm:col-span-2">
                Service
                <select
                  v-model="attendanceForm.service_key"
                  :class="inputClass"
                  class="mt-1"
                >
                  <option value="prayer_room">Prayer Room</option>
                  <option value="sunday_school">Sunday School Service</option>
                  <option value="elementary">Elementary Service</option>
                  <option value="devotional_adults">Adults Devotional Service</option>
                  <option value="youth">Young People Service</option>
                  <option value="revival">Evening Revival & Evangelistic Service</option>
                  <option value="bible_study">Bible Study</option>
                  <option value="special">Special program</option>
                </select>
              </label>
              <label class="text-xs text-gray-500">
                Men
                <input
                  v-model.number="attendanceForm.men"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Women
                <input
                  v-model.number="attendanceForm.women"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Children
                <input
                  v-model.number="attendanceForm.children"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Newcomers
                <input
                  v-model.number="attendanceForm.newcomers"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
            </div>
            <div>
              <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Blessings
              </p>
              <div class="mt-2 grid gap-3 sm:grid-cols-3">
                <label class="text-xs text-gray-500">
                  Salvation
                  <input
                    v-model.number="attendanceForm.salvation"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <label class="text-xs text-gray-500">
                  Sanctification
                  <input
                    v-model.number="attendanceForm.sanctification"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <label class="text-xs text-gray-500">
                  Holy Ghost baptism
                  <input
                    v-model.number="attendanceForm.baptism_holy_ghost"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <label class="text-xs text-gray-500">
                  Healing
                  <input
                    v-model.number="attendanceForm.healing"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <label class="text-xs text-gray-500">
                  Re-anointing
                  <input
                    v-model.number="attendanceForm.reanointing"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <label class="text-xs text-gray-500">
                  Other
                  <input
                    v-model.number="attendanceForm.other_count"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
              </div>
            </div>
            <button
              type="submit"
              :disabled="submitting || !attendanceForm.branch"
              class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {{ submitting ? 'Saving…' : 'Save attendance' }}
            </button>
          </form>
        </template>

        <template v-else-if="activeTab === 'sunday_school'">
          <form
            class="space-y-4 rounded-xl bg-white p-4 dark:bg-gray-900"
            @submit.prevent="saveSundaySchool"
          >
            <h2 class="text-sm font-semibold">Sunday School class register</h2>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="text-xs text-gray-500">
                Branch
                <select
                  v-model="ssBranch"
                  :class="inputClass"
                  class="mt-1"
                  @change="loadSundaySchool()"
                >
                  <option v-for="branch in branches" :key="branch.id" :value="branch.id">
                    {{ branch.name }}
                  </option>
                </select>
              </label>
              <label class="text-xs text-gray-500">
                Sunday date
                <input
                  v-model="ssDate"
                  type="date"
                  :class="inputClass"
                  class="mt-1"
                  @change="loadSundaySchool()"
                />
              </label>
            </div>
            <div v-if="ssLoading" class="text-sm text-gray-500">Loading classes…</div>
            <div v-else-if="ssClasses.length === 0" class="text-sm text-gray-500">
              No active Sunday School classes for this branch.
            </div>
            <template v-else>
              <label class="block text-xs text-gray-500">
                Class
                <select
                  v-model="ssClassId"
                  :class="inputClass"
                  class="mt-1"
                  @change="chooseSundayClass()"
                >
                  <option v-for="cls in ssClasses" :key="cls.id" :value="cls.id">
                    {{ cls.name }} · {{ cls.students.length }} enrolled
                  </option>
                </select>
              </label>
              <div
                v-if="ssSelectedClass && ssSelectedClass.students.length > 0"
                class="space-y-2"
              >
                <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Mark present ({{ ssSelectedClass.students.length }} pupils)
                </p>
                <label
                  v-for="student in ssSelectedClass.students"
                  :key="student.id"
                  class="flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
                >
                  <input v-model="ssPresent[student.id]" type="checkbox" class="size-5" />
                  {{ student.name }}
                </label>
              </div>
              <p v-else class="text-sm text-gray-500">
                No pupils enrolled in this class yet.
              </p>
              <button
                type="submit"
                :disabled="ssSaving || !ssClassId"
                class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {{ ssSaving ? 'Saving…' : 'Save Sunday School attendance' }}
              </button>
            </template>
          </form>
        </template>

        <template v-else-if="activeTab === 'youth'">
          <form
            class="space-y-4 rounded-xl bg-white p-4 dark:bg-gray-900"
            @submit.prevent="submitYouthReport"
          >
            <h2 class="text-sm font-semibold">Submit youth monthly report</h2>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="text-xs text-gray-500">
                Branch
                <select v-model="youthForm.branch" :class="inputClass" class="mt-1">
                  <option v-for="branch in branches" :key="branch.id" :value="branch.id">
                    {{ branch.name }}
                  </option>
                </select>
              </label>
              <label class="text-xs text-gray-500">
                Month
                <input
                  v-model="youthForm.report_month"
                  type="month"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Youth services held
                <input
                  v-model.number="youthForm.youth_services_count"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Youth attendance total
                <input
                  v-model.number="youthForm.youth_attendance_total"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Prayer meetings held
                <input
                  v-model.number="youthForm.prayer_meetings_count"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Prayer attendance total
                <input
                  v-model.number="youthForm.prayer_attendance_total"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Outreach count
                <input
                  v-model.number="youthForm.outreach_count"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Souls won
                <input
                  v-model.number="youthForm.souls_won"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Follow-ups
                <input
                  v-model.number="youthForm.follow_ups"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Campus fellowships
                <input
                  v-model.number="youthForm.campus_fellowships_count"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Campus student attendance
                <input
                  v-model.number="youthForm.campus_student_attendance"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="text-xs text-gray-500">
                Revivals count
                <input
                  v-model.number="youthForm.revivals_count"
                  type="number"
                  min="0"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
            </div>
            <label class="block text-xs text-gray-500">
              Major activities
              <textarea
                v-model="youthForm.major_activities"
                rows="2"
                :class="inputClass"
                class="mt-1"
              />
            </label>
            <label class="block text-xs text-gray-500">
              Challenges
              <textarea
                v-model="youthForm.challenges"
                rows="2"
                :class="inputClass"
                class="mt-1"
              />
            </label>
            <label class="block text-xs text-gray-500">
              Achievements
              <textarea
                v-model="youthForm.achievements"
                rows="2"
                :class="inputClass"
                class="mt-1"
              />
            </label>
            <label class="block text-xs text-gray-500">
              Next month plans
              <textarea
                v-model="youthForm.next_month_plans"
                rows="2"
                :class="inputClass"
                class="mt-1"
              />
            </label>
            <button
              type="submit"
              :disabled="submitting || !youthForm.branch"
              class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {{ submitting ? 'Submitting…' : 'Submit youth report' }}
            </button>
          </form>
        </template>

        <template v-else-if="activeTab === 'quarterly'">
          <form
            class="space-y-4 rounded-xl bg-white p-4 dark:bg-gray-900"
            @submit.prevent="submitQuarterlyReport"
          >
            <h2 class="text-sm font-semibold">Submit church quarterly report</h2>
            <div class="grid gap-3 sm:grid-cols-2">
              <label class="text-xs text-gray-500">
                Branch
                <select v-model="quarterlyForm.branch" :class="inputClass" class="mt-1">
                  <option v-for="branch in branches" :key="branch.id" :value="branch.id">
                    {{ branch.name }}
                  </option>
                </select>
              </label>
              <label class="text-xs text-gray-500">
                Quarter
                <select v-model="quarterlyForm.quarter" :class="inputClass" class="mt-1">
                  <option v-for="q in quarterOptions()" :key="q" :value="q">
                    {{ q }}
                  </option>
                </select>
              </label>
            </div>
            <label class="block text-xs text-gray-500">
              Worship activities
              <textarea
                v-model="quarterlyForm.worship_activities"
                rows="2"
                :class="inputClass"
                class="mt-1"
              />
            </label>
            <label class="block text-xs text-gray-500">
              Special programs
              <textarea
                v-model="quarterlyForm.special_programs"
                rows="2"
                :class="inputClass"
                class="mt-1"
              />
            </label>
            <label class="block text-xs text-gray-500">
              Outreach / evangelism
              <textarea
                v-model="quarterlyForm.outreach_evangelism"
                rows="2"
                :class="inputClass"
                class="mt-1"
              />
            </label>
            <label class="block text-xs text-gray-500">
              Challenges
              <textarea
                v-model="quarterlyForm.challenges"
                rows="2"
                :class="inputClass"
                class="mt-1"
              />
            </label>
            <label class="block text-xs text-gray-500">
              Next quarter plan
              <textarea
                v-model="quarterlyForm.next_quarter_plan"
                rows="2"
                :class="inputClass"
                class="mt-1"
              />
            </label>
            <label class="block text-xs text-gray-500">
              Testimony
              <textarea
                v-model="quarterlyForm.testimony"
                rows="2"
                :class="inputClass"
                class="mt-1"
              />
            </label>
            <button
              type="submit"
              :disabled="submitting || !quarterlyForm.branch"
              class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {{ submitting ? 'Submitting…' : 'Submit quarterly report' }}
            </button>
          </form>
        </template>

        <template v-else-if="activeTab === 'feedback'">
          <form
            class="space-y-4 rounded-xl bg-white p-4 dark:bg-gray-900"
            @submit.prevent="submitFeedback"
          >
            <h2 class="text-sm font-semibold">Send event feedback</h2>
            <p v-if="feedbackEvents.length === 0" class="text-sm text-gray-500">
              No feedback-enabled events are available in your scope yet.
            </p>
            <template v-else>
              <label class="block text-xs text-gray-500">
                Event
                <select v-model="feedbackForm.event" :class="inputClass" class="mt-1">
                  <option v-for="item in feedbackEvents" :key="item.id" :value="item.id">
                    {{ item.title
                    }}{{ item.startAt ? ` · ${formatDateTime(item.startAt)}` : '' }}
                  </option>
                </select>
              </label>
              <label class="block text-xs text-gray-500">
                Rating
                <select
                  v-model.number="feedbackForm.rating"
                  :class="inputClass"
                  class="mt-1"
                >
                  <option :value="5">5 — Excellent</option>
                  <option :value="4">4 — Very good</option>
                  <option :value="3">3 — Good</option>
                  <option :value="2">2 — Fair</option>
                  <option :value="1">1 — Poor</option>
                </select>
              </label>
              <label class="block text-xs text-gray-500">
                Message
                <textarea
                  v-model="feedbackForm.message"
                  rows="3"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="block text-xs text-gray-500">
                Contact (optional)
                <input v-model="feedbackForm.contact" :class="inputClass" class="mt-1" />
              </label>
              <button
                type="submit"
                :disabled="submitting || !feedbackForm.event"
                class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {{ submitting ? 'Sending…' : 'Send feedback' }}
              </button>
            </template>
          </form>
        </template>
      </template>
    </div>
  </div>
</template>
