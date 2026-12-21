// @ts-nocheck
<script setup lang="ts">
/**
 * Public kiosk self-check-in (AFC-985 Phase 1).
 *
 * Locked-down surface per wireframe S3 (docs/wireframes/...-kiosk.html):
 * find by ticket code OR by name, confirm, check in. Two deliberate
 * deviations from the older AFC-307 wireframe, both ordered by the Phase 1
 * scope (approved plan rev 5) and stated here rather than picked silently:
 *
 *  1. Name search EXISTS here though S3 forbade it (attendee-enumeration
 *     worry, D-K5). Mitigations, all enforced server-side by
 *     resolveCheckIn + the check-in route: a name must narrow to exactly one
 *     live row or the server answers 409 with a COUNT; the kiosk then offers
 *     a masked-contact picker (kiosk-candidates: at most five rows, email
 *     j***@… and phone ***1234 only) so an attendee can recognise their own
 *     row and check in by exact id. No roster is ever listed.
 *  2. Scan tab EXISTS here though S3 showed type-only entry: the same camera
 *     engine as pairing reads the attendee's ticket QR into the ticket flow.
 *  3. Offline-first outbox EXISTS here though S3 deferred it. Offline taps
 *     store intents (ticket/name + timestamp + client key) in this tablet's
 *     localStorage — no roster cached, nothing enumerable — and replay posts
 *     them through the same route with mode=kiosk, so the child/consent gate
 *     runs on replay too.
 *
 * Auth note: this route is public (no staff login on the device), but the
 * POST keeps the existing update-grant gate — no new public write path is
 * invented here. A tablet without the grant gets the amber device-refused
 * state (Kiosk 8 analog) directing to the usherer's desk. Widening that
 * boundary is a CTO decision, not a kiosk default.
 *
 * Safeguarding: under-13 / missing-guardian-consent rows never self-check-in
 * (rose exception-desk states, Kiosk 5/6). Already-attended is an idempotent
 * notice (Kiosk 4), never an error. Cancelled rows show the exception-desk
 * message (Kiosk 7 analog).
 */
import { shouldListSession } from '@afc/shared'
import {
  extractCheckInCode,
  extractCheckInCount,
  extractCheckInName,
  isTerminalKioskCode,
  useKioskOutbox,
} from '~/composables/useKioskOutbox'

definePageMeta({ layout: 'kiosk' })

type Stage = 'idle' | 'lookup' | 'confirm' | 'session' | 'lock' | 'sending' | 'done'
type Tab = 'ticket' | 'name' | 'scan'

interface DoneResult {
  kind: 'success' | 'already' | 'refusal' | 'queued'
  name: string
  ticketCode: string
  at: string
  /** Terminal server code for refusals (checkin_child, …). */
  code?: string
  /** Match count for ambiguous names — rendered, never a roster. */
  count?: number
  /** Session this check-in was assigned to (kiosk session picker). */
  sessionName?: string | null
  /** True when the same person was already in that session. */
  sessionAlready?: boolean
  /** Time the session attendance was first recorded (or attempt logged). */
  sessionTime?: string | null
  /** True when this scan recorded the return from an outdoor session. */
  sessionReturned?: boolean
  /** Time the return was recorded. */
  sessionReturnedAt?: string | null
  /** A post-return re-scan was recorded for the audit trail. */
  sessionAfterCheckout?: boolean
  branchName?: string | null
  teamName?: string | null
  categoryName?: string | null
  /** Residential room for this registration, when allocated. */
  room?: {
    name: string
    room_code?: string | null
    building: string | null
    notes: string | null
  } | null
}

const route = useRoute()
const id = String(route.params.id ?? '')
const outbox = useKioskOutbox(id)

const tab = ref<Tab>('ticket')
/** Session this kiosk is locked to (chosen on the first arrival scan). */
const lockedSession = ref<KioskSession | null>(null)
/** Operator asks before any room is surfaced (Dec 2026): default off so
 *  day attendees are never roomed by assumption. */
const accommodationNeeded = ref(false)
const previewAlready = ref(false)
const previewAccommodation = ref<boolean | null>(null)
const previewChecked = ref(false)
const ticketInput = ref('')
const nameInput = ref('')
const stage = ref<Stage>('idle')
const result = ref<DoneResult | null>(null)
const printBusy = ref(false)
const printNotice = ref('')
const printFailed = ref(false)
const deviceRefused = ref(false)
const deviceRefusalMessage = ref('')
const deviceToken = ref('')
const pairState = ref<'checking' | 'needs-pair' | 'ready'>('checking')
const pairError = ref('')
const pairCodeInput = ref('')
const pairBusy = ref(false)
const pairScanning = ref(false)
const pairVideo = ref<HTMLVideoElement | null>(null)
let pairStream: MediaStream | null = null
let pairFrame: number | null = null
let pairDecoder:
  ((data: Uint8ClampedArray, w: number, h: number) => { data?: string } | null) | null =
  null
const syncMessage = ref('')
const eventTitle = ref('Church event')
let clearTimer: ReturnType<typeof setTimeout> | null = null

const queuedCount = computed(() => outbox.queuedCount.value)
const online = computed(() => outbox.online.value)

const AGE_LABELS: Record<string, string> = {
  adult: 'Adult',
  youth: 'Youth (18+)',
  teen: 'Teen (13–17)',
  child: 'Child (under 13)',
  unknown: '',
}

function displayNameOf(row: Record<string, unknown>): string {
  const name =
    `${String(row.registrant_first_name ?? '').trim()} ${String(row.registrant_last_name ?? '').trim()}`.trim()
  if (name) return name
  const code = String(row.ticket_code ?? '').trim()
  return code || 'Guest'
}

function applyScheduleRows(
  rows: Array<{
    id?: unknown
    session_name?: unknown
    session_date?: unknown
    start_time?: unknown
    end_time?: unknown
    venue?: unknown
    requires_checkout?: unknown
  }>,
  scope: string = 'today_or_upcoming',
  windowSettings: {
    session_checkin_cutoff_minutes_after_start?: number | null
    session_list_hide_minutes_after_end?: number | null
  } = {},
): void {
  const now = new Date()
  // Ended sessions drop out of the picker after the event's configured
  // grace period, except return-logging sessions (requires_checkout).
  const listedRows = rows.filter((row) =>
    shouldListSession(
      windowSettings,
      {
        session_date: String(row.session_date ?? ''),
        start_time: row.start_time ? String(row.start_time) : null,
        end_time: row.end_time ? String(row.end_time) : null,
        requires_checkout: row.requires_checkout === true,
      },
      now,
    ),
  )
  const today = new Date()
  const stamp = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const toPickable = (row: {
    id?: unknown
    session_name?: unknown
    session_date?: unknown
    start_time?: unknown
    end_time?: unknown
    venue?: unknown
    requires_checkout?: unknown
  }): KioskSession => ({
    id: String(row.id ?? ''),
    date: String(row.session_date ?? ''),
    name: String(row.session_name ?? 'Session'),
    time:
      [row.start_time, row.end_time]
        .map((part) => String(part ?? '').slice(0, 5))
        .filter(Boolean)
        .join('–') || '',
    venue: String(row.venue ?? ''),
    requiresCheckout: row.requires_checkout === true,
  })
  const todays = listedRows
    .filter((row) => String(row.session_date ?? '') === stamp)
    .map(toPickable)
    .filter((row) => row.id !== '')
  const normalized =
    scope === 'today' || scope === 'all_upcoming' ? scope : 'today_or_upcoming'
  kioskScope.value = normalized
  if (normalized === 'today') {
    sessionsToday.value = todays
    upcomingSessions.value = todays
    sessionsLookahead.value = false
    reconcileLockedSession()
    return
  }
  if (normalized === 'all_upcoming') {
    const all = listedRows
      .filter((row) => String(row.session_date ?? '') >= stamp)
      .sort((a, b) =>
        String(a.session_date ?? '').localeCompare(String(b.session_date ?? '')),
      )
      .slice(0, 100)
      .map(toPickable)
      .filter((row) => row.id !== '')
    sessionsToday.value = []
    upcomingSessions.value = all
    sessionsLookahead.value = todays.length === 0 && all.length > 0
    reconcileLockedSession()
    return
  }
  // Nothing scheduled today (rehearsals, early arrivals, testing): fall
  // back to upcoming sessions so the picker — and the check-in — still
  // lands on a real session instead of skipping the choice silently.
  const upcoming =
    todays.length > 0
      ? todays
      : listedRows
          .filter((row) => String(row.session_date ?? '') >= stamp)
          .sort((a, b) =>
            String(a.session_date ?? '').localeCompare(String(b.session_date ?? '')),
          )
          .slice(0, 30)
          .map(toPickable)
          .filter((row) => row.id !== '')
  sessionsToday.value = todays
  upcomingSessions.value = upcoming
  sessionsLookahead.value = todays.length === 0 && upcoming.length > 0
  reconcileLockedSession()
}

async function loadEventTitle(): Promise<void> {
  const storedToken = deviceToken.value || readDeviceToken()
  if (storedToken) {
    try {
      const response = await fetch(`/api/events/${id}/kiosk-sessions`, {
        headers: { 'x-afc-device-token': storedToken },
      })
      if (response.ok) {
        const body = (await response.json()) as {
          data?: Array<{
            id: string
            session_name: string
            session_date: string
            start_time: string | null
            end_time: string | null
            venue: string | null
            requires_checkout?: boolean
          }>
          scope?: string
          window?: {
            checkin_opens_at?: string | null
            session_checkin_cutoff_minutes_after_start?: number | null
            session_list_hide_minutes_after_end?: number | null
          }
        }
        const rows = Array.isArray(body?.data) ? body.data : []
        if (rows.length > 0) {
          applyScheduleRows(
            rows,
            String(body?.scope ?? 'today_or_upcoming'),
            body?.window ?? {},
          )
          fetch(`/api/public/events/${id}`)
            .then((response) => response.json())
            .then((feed: { data?: { title?: string } }) => {
              if (feed?.data?.title) eventTitle.value = feed.data.title
            })
            .catch(() => {})
          return
        }
      }
    } catch {
      /* Fall through to the public feed below. */
    }
  }
  fetch(`/api/public/events/${id}`)
    .then((response) => response.json())
    .then(
      (feed: {
        data?: {
          title?: string
          schedule?: Array<{
            id: string
            session_name: string
            session_date: string
            start_time: string | null
            end_time: string | null
            venue: string | null
            requires_checkout?: boolean
          }>
          checkin_window?: {
            session_checkin_cutoff_minutes_after_start?: number | null
            session_list_hide_minutes_after_end?: number | null
          }
        }
      }) => {
        const title = feed?.data?.title
        if (title) eventTitle.value = title
        const rows = Array.isArray(feed?.data?.schedule) ? feed.data.schedule : []
        applyScheduleRows(rows, 'today_or_upcoming', feed?.data?.checkin_window ?? {})
      },
    )
    .catch(() => {
      /* Offline or unpublished: the badge falls back to 'Church event'. */
    })
}

interface KioskSession {
  id: string
  date: string
  name: string
  time: string
  venue: string
  /** Return-logging sessions never age out of the picker. */
  requiresCheckout?: boolean
}

const sessionsToday = ref<KioskSession[]>([])
const upcomingSessions = ref<KioskSession[]>([])
const sessionsLookahead = ref(false)
/** Operator-chosen picker width (today / today_or_upcoming / all_upcoming). */
const kioskScope = ref('today_or_upcoming')
/** Today's sessions when any run today, otherwise the upcoming ones. */
const pickableSessions = computed(() =>
  sessionsToday.value.length > 0 ? sessionsToday.value : upcomingSessions.value,
)

const SESSION_LOCK_KEY = `afc.kiosk.session.v1.${id}`

function readLockedSession(): KioskSession | null {
  try {
    const raw = localStorage.getItem(SESSION_LOCK_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<KioskSession>
    if (!parsed || typeof parsed.id !== 'string' || parsed.id === '') return null
    return {
      id: parsed.id,
      date: String(parsed.date ?? ''),
      name: String(parsed.name ?? 'Session'),
      time: String(parsed.time ?? ''),
      venue: String(parsed.venue ?? ''),
      requiresCheckout: parsed.requiresCheckout === true,
    }
  } catch {
    return null
  }
}

function persistLockedSession(session: KioskSession | null): void {
  try {
    if (session) localStorage.setItem(SESSION_LOCK_KEY, JSON.stringify(session))
    else localStorage.removeItem(SESSION_LOCK_KEY)
  } catch {
    /* Private mode: the lock still holds for this page load. */
  }
}

function lockSession(session: KioskSession): void {
  lockedSession.value = session
  persistLockedSession(session)
}

function unlockSession(): void {
  lockedSession.value = null
  persistLockedSession(null)
}

/** Drop a saved lock that no longer exists in the loaded session list. */
function reconcileLockedSession(): void {
  if (!lockedSession.value) return
  if (pickableSessions.value.length === 0) return
  if (
    !pickableSessions.value.some(
      (session: KioskSession) => session.id === lockedSession.value?.id,
    )
  ) {
    unlockSession()
  }
}

function openSessionLockPicker(): void {
  if (pickableSessions.value.length === 0) return
  stage.value = 'lock'
}

function chooseLockedSession(session: KioskSession): void {
  lockSession(session)
  startOver()
}

function unlockAndBack(): void {
  unlockSession()
  startOver()
}

function startOver(): void {
  if (clearTimer) {
    clearTimeout(clearTimer)
    clearTimer = null
  }
  stage.value = 'idle'
  result.value = null
  printNotice.value = ''
  printFailed.value = false
  previewAlready.value = false
  previewAccommodation.value = null
  previewChecked.value = false
  accommodationNeeded.value = false
  ticketInput.value = ''
  nameInput.value = ''
  candidates.value = []
  candidatesError.value = ''
  stopTicketScan()
}

function scheduleAutoClear(): void {
  if (clearTimer) clearTimeout(clearTimer)
  // The success screen clears itself so the next attendee cannot see the
  // previous name (S3 K3). The button below does the same immediately.
  clearTimer = setTimeout(startOver, 12000)
}

/**
 * The one-time device credential arrives in the URL fragment (never the
 * query, so it is not sent to the server in a request line or proxy log).
 * It is moved into this tablet's localStorage and stripped from the address
 * bar; later check-ins send it as a header.
 */
const DEVICE_KEY = `afc.kiosk.device.v1.${id}`

function readDeviceToken(): string {
  let stored = ''
  try {
    stored = localStorage.getItem(DEVICE_KEY) ?? ''
  } catch {
    stored = ''
  }
  const raw = window.location.hash.replace(/^#/, '')
  if (raw) {
    const fromHash = new URLSearchParams(raw).get('device')?.trim() ?? ''
    if (fromHash) {
      try {
        localStorage.setItem(DEVICE_KEY, fromHash)
      } catch {
        /* Private mode: the link still works for this page load. */
      }
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search,
      )
      return fromHash
    }
  }
  return stored
}

function readPairCode(): string {
  const raw = window.location.hash.replace(/^#/, '')
  if (!raw) return ''
  return new URLSearchParams(raw).get('pair')?.trim() ?? ''
}

function stripPairHash(): void {
  if (!window.location.hash.includes('pair=')) return
  window.history.replaceState(null, '', window.location.pathname + window.location.search)
}

async function exchangePairing(rawCode: string): Promise<boolean> {
  const code = String(rawCode ?? '').trim()
  if (!code) return false
  pairBusy.value = true
  pairError.value = ''
  try {
    const response = await fetch(`/api/events/${id}/devices/pair`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
    })
    const body = (await response.json().catch(() => ({}))) as {
      data?: { credential?: string }
      statusMessage?: string
      message?: string
    }
    if (!response.ok) {
      pairError.value =
        body.statusMessage ||
        body.message ||
        'That pairing code is not valid or has expired. Ask for a new QR.'
      return false
    }
    const credential = String(body.data?.credential ?? '')
    if (!credential) {
      pairError.value = 'The portal did not return a device credential.'
      return false
    }
    try {
      localStorage.setItem(DEVICE_KEY, credential)
    } catch {
      /* Private mode: this page load still works. */
    }
    deviceToken.value = credential
    stripPairHash()
    pairCodeInput.value = ''
    pairState.value = 'ready'
    return true
  } catch {
    pairError.value = 'Could not reach the portal. Check the connection and try again.'
    return false
  } finally {
    pairBusy.value = false
  }
}

function extractPairCode(value: string): string {
  const text = String(value ?? '').trim()
  if (!text) return ''
  try {
    const url = new URL(text)
    const hash = new URLSearchParams(url.hash.replace(/^#/, ''))
    return hash.get('pair')?.trim() || url.searchParams.get('pair')?.trim() || ''
  } catch {
    return text
  }
}

async function decodePairFrame(data: Uint8ClampedArray, width: number, height: number) {
  if (!pairDecoder) {
    const module = await import('jsqr')
    pairDecoder = module.default ?? module
  }
  return pairDecoder ? pairDecoder(data, width, height) : null
}

function stopPairScan(): void {
  pairScanning.value = false
  if (pairFrame !== null) {
    cancelAnimationFrame(pairFrame)
    pairFrame = null
  }
  if (pairVideo.value) pairVideo.value.srcObject = null
  if (pairStream) {
    for (const track of pairStream.getTracks()) track.stop()
    pairStream = null
  }
}

async function scanPairFrame(): Promise<void> {
  if (!pairScanning.value) return
  const video = pairVideo.value
  if (video && video.readyState >= 2 && video.videoWidth > 0) {
    const width = video.videoWidth
    const height = video.videoHeight
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (context) {
      context.drawImage(video, 0, 0, width, height)
      const image = context.getImageData(0, 0, width, height)
      const found = await decodePairFrame(image.data, width, height)
      const code = extractPairCode(found?.data ?? '')
      if (code) {
        stopPairScan()
        await exchangePairing(code)
        return
      }
    }
  }
  pairFrame = requestAnimationFrame(() => {
    void scanPairFrame()
  })
}

async function startPairScan(): Promise<void> {
  pairError.value = ''
  if (!navigator.mediaDevices?.getUserMedia) {
    pairError.value = 'This browser cannot open the camera. Type the pairing code below.'
    return
  }
  try {
    pairStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false,
    })
    pairScanning.value = true
    await nextTick()
    if (pairVideo.value) {
      pairVideo.value.srcObject = pairStream
      await pairVideo.value.play()
    }
    void scanPairFrame()
  } catch {
    pairError.value = 'Could not open the camera. Type the pairing code below.'
    stopPairScan()
  }
}

async function initPairing(): Promise<void> {
  const stored = readDeviceToken()
  if (stored) {
    deviceToken.value = stored
    pairState.value = 'ready'
    return
  }
  const code = readPairCode()
  if (code && (await exchangePairing(code))) return
  if (code) pairError.value = 'That pairing link is no longer valid. Ask for a new QR.'
  pairState.value = 'needs-pair'
}

onMounted(() => {
  void initPairing()
})

interface GapCandidate {
  id: string
  name: string
  email_masked: string | null
  phone_masked: string | null
  branch_name: string | null
}

const candidates = ref<GapCandidate[]>([])
const candidatesLoading = ref(false)
const candidatesError = ref('')

/**
 * Masked-contact picker for ambiguous names. The server returns at most five
 * rows with masked contacts only — enough to recognise your own row, never
 * a roster. Requires network; offline keeps the count-only refusal.
 */
async function loadCandidates(name: string): Promise<void> {
  candidates.value = []
  candidatesError.value = ''
  const needle = name.trim()
  if (!needle || !navigator.onLine) return
  if (!deviceToken.value) deviceToken.value = readDeviceToken()
  candidatesLoading.value = true
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (deviceToken.value) headers['x-afc-device-token'] = deviceToken.value
    const response = await fetch(`/api/events/${id}/kiosk-candidates`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ name: needle }),
    })
    const body = (await response.json().catch(() => ({}))) as {
      data?: { candidates?: GapCandidate[] }
    }
    if (!response.ok) throw new Error('Candidate lookup failed')
    candidates.value = Array.isArray(body.data?.candidates)
      ? body.data.candidates.slice(0, 5)
      : []
  } catch {
    candidatesError.value = 'Could not load matching names — the welcome desk can help.'
  } finally {
    candidatesLoading.value = false
  }
}

function candidateContact(candidate: GapCandidate): string {
  return [candidate.email_masked, candidate.phone_masked, candidate.branch_name]
    .filter(Boolean)
    .join(' · ')
}

async function pickCandidate(candidate: GapCandidate): Promise<void> {
  // Auto-populate the visible name field, then check in by exact id.
  nameInput.value = candidate.name
  tab.value = 'name'
  await confirmCheckIn({
    registration_id: candidate.id,
    name: candidate.name,
    ...(lockedSession.value ? { session_id: lockedSession.value.id } : {}),
  })
}

/* ---- Ticket-QR scan tab: same camera engine as pairing, feeding check-in. */
const scanVideo = ref<HTMLVideoElement | null>(null)
const scanBusy = ref(false)
const scanActive = ref(false)
const scanError = ref('')
let scanStream: MediaStream | null = null
let scanFrame: number | null = null

watch(tab, (next: Tab) => {
  if (next !== 'scan') stopTicketScan()
})

/** Accept a ticket code, a ticket QR image URL, or a check-in link. */
function extractTicketCode(raw: string): string {
  const text = String(raw ?? '').trim()
  if (!text) return ''
  const withoutQuery = text.split(/[?#]/)[0] ?? text
  const parts = withoutQuery.split('/')
  const last = (parts[parts.length - 1] ?? '').trim()
  return last || text
}

async function scanTicketFrame(): Promise<void> {
  if (!scanActive.value) return
  const video = scanVideo.value
  if (video && video.readyState >= 2 && video.videoWidth > 0) {
    const width = video.videoWidth
    const height = video.videoHeight
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d', { willReadFrequently: true })
    if (context) {
      context.drawImage(video, 0, 0, width, height)
      const image = context.getImageData(0, 0, width, height)
      const found = await decodePairFrame(image.data, width, height)
      const code = extractTicketCode(found?.data ?? '')
      if (code) {
        stopTicketScan()
        ticketInput.value = code
        tab.value = 'ticket'
        goConfirm()
        return
      }
    }
  }
  scanFrame = requestAnimationFrame(() => {
    void scanTicketFrame()
  })
}

function stopTicketScan(): void {
  scanActive.value = false
  if (scanFrame !== null) {
    cancelAnimationFrame(scanFrame)
    scanFrame = null
  }
  if (scanVideo.value) scanVideo.value.srcObject = null
  if (scanStream) {
    for (const track of scanStream.getTracks()) track.stop()
    scanStream = null
  }
}

async function startTicketScan(): Promise<void> {
  scanError.value = ''
  if (!navigator.mediaDevices?.getUserMedia) {
    scanError.value = 'This browser cannot open the camera. Type the ticket code instead.'
    return
  }
  scanBusy.value = true
  try {
    scanStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false,
    })
    scanActive.value = true
    await nextTick()
    if (scanVideo.value) {
      scanVideo.value.srcObject = scanStream
      await scanVideo.value.play()
    }
    void scanTicketFrame()
  } catch {
    scanError.value = 'Could not open the camera. Type the ticket code instead.'
    stopTicketScan()
  } finally {
    scanBusy.value = false
  }
}

interface CheckInQuery {
  ticket_code?: string
  name?: string
  registration_id?: string
  session_id?: string
  accommodation_needed?: boolean
}

/** The one-row query the confirm screen sends. registration_id comes from the
 * candidate picker (name disambiguation); the outbox intent still records
 * the human-readable ticket/name for the print trail and offline replay. */
function currentQuery(): CheckInQuery | null {
  const ticket = ticketInput.value.trim()
  const name = nameInput.value.trim()
  if (tab.value === 'ticket' && ticket) return { ticket_code: ticket }
  if (tab.value === 'name' && name) return { name }
  return null
}

async function previewCheckIn(
  query: CheckInQuery,
): Promise<{ already: boolean; accommodation_needed: boolean | null } | null> {
  if (!deviceToken.value) deviceToken.value = readDeviceToken()
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (deviceToken.value) headers['x-afc-device-token'] = deviceToken.value
  const response = await fetch(`/api/events/${id}/check-in`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ...query, preview: true, mode: 'kiosk' }),
  })
  if (!response.ok) return null
  const body = (await response.json().catch(() => ({}))) as {
    meta?: { already?: boolean; accommodation_needed?: boolean | null }
  }
  return {
    already: Boolean(body.meta?.already),
    accommodation_needed:
      typeof body.meta?.accommodation_needed === 'boolean'
        ? body.meta.accommodation_needed
        : null,
  }
}

/** Look up whether this person is already checked in BEFORE asking the
 * accommodation question again. A repeat scan reuses the stored answer. */
async function goConfirm(): Promise<void> {
  const query = currentQuery()
  if (!query) return
  deviceRefused.value = false
  result.value = null
  printNotice.value = ''
  printFailed.value = false
  candidates.value = []
  previewAlready.value = false
  previewAccommodation.value = null
  previewChecked.value = false
  accommodationNeeded.value = false
  if (navigator.onLine) {
    stage.value = 'lookup'
    try {
      const preview = await previewCheckIn(query)
      if (preview) {
        previewChecked.value = true
        previewAlready.value = preview.already
        previewAccommodation.value = preview.accommodation_needed
        if (preview.accommodation_needed === true) accommodationNeeded.value = true
        // Repeat scan: the event check-in already exists, so skip the confirm
        // tap and go straight to the session list to record the session.
        // When the kiosk is already locked to a session, use it directly.
        if (preview.already && pickableSessions.value.length > 0) {
          if (lockedSession.value) {
            void confirmCheckIn({ ...query, session_id: lockedSession.value.id })
            return
          }
          stage.value = 'session'
          return
        }
      }
    } catch {
      // Offline / lookup failure: fall back to the explicit accommodation prompt.
    }
  }
  stage.value = 'confirm'
}

/** After identity is confirmed: use the locked session when one is set;
 * otherwise pick a session first when the event runs sessions today, and
 * check straight in when there are none. */
function proceedFromConfirm(): void {
  const query = currentQuery()
  if (!query) return
  if (lockedSession.value) {
    void confirmCheckIn({ ...query, session_id: lockedSession.value.id })
    return
  }
  if (pickableSessions.value.length > 0 && navigator.onLine) {
    stage.value = 'session'
    return
  }
  void confirmCheckIn()
}

function sessionDayLabel(value: string): string {
  if (!value) return ''
  const date = new Date(`${value}T00:00:00`)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
}

async function pickSession(session: KioskSession): Promise<void> {
  const base = currentQuery()
  if (!base) return
  await confirmCheckIn({ ...base, session_id: session.id })
  const outcome = result.value?.kind
  if (outcome === 'success' || outcome === 'already' || outcome === 'queued') {
    lockSession(session)
  }
}

/**
 * Refusal copy: rose panel, glyph + label (never colour alone), and the next
 * human step. Names appear only where the wireframe shows them (consent
 * block names the row; child/void states do not).
 */
function refusalFor(code: string, serverName: string): DoneResult {
  const at = new Date().toLocaleTimeString()
  if (code === 'checkin_needs_guardian') {
    return {
      kind: 'refusal',
      code,
      name: serverName || 'Guest',
      ticketCode: ticketInput.value.trim(),
      at,
    }
  }
  return { kind: 'refusal', code, name: '', ticketCode: '', at }
}

async function postCheckIn(query: CheckInQuery): Promise<{
  data: Record<string, unknown>
  already: boolean
  session?: {
    id: string
    name: string | null
    recorded: boolean
    already?: boolean
    recordedAt?: string | null
    returned?: boolean
    returnedAt?: string | null
    afterCheckout?: boolean
    checkoutAt?: string | null
  } | null
}> {
  // $fetch, not the shared useApi wrapper: the kiosk must branch on the
  // server's terminal code (checkin_child, …), which lives nested at
  // error.data.data.code — the wrapper normalises that away. Same route,
  // same cookies, same gate; only the error shape is richer.
  if (!deviceToken.value) deviceToken.value = readDeviceToken()
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (deviceToken.value) headers['x-afc-device-token'] = deviceToken.value
  const accommodationPayload =
    query.accommodation_needed !== undefined
      ? {}
      : previewAlready.value
        ? {}
        : {
            accommodation_needed: previewAccommodation.value ?? accommodationNeeded.value,
          }
  const response = await fetch(`/api/events/${id}/check-in`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      ...query,
      mode: 'kiosk',
      ...accommodationPayload,
    }),
  })
  const body = (await response.json().catch(() => ({}))) as {
    data?: Record<string, unknown>
    meta?: {
      already?: boolean
      session?: {
        id: string
        name: string | null
        recorded: boolean
        already?: boolean
        recordedAt?: string | null
        returned?: boolean
        returnedAt?: string | null
        afterCheckout?: boolean
        checkoutAt?: string | null
      } | null
    }
    statusMessage?: string
    message?: string
    code?: string
  }
  if (!response.ok) {
    const error = new Error(
      body.statusMessage || body.message || 'Check-in failed',
    ) as Error & {
      code?: string
      statusCode?: number
      data?: unknown
      response?: { status: number; _data?: unknown }
    }
    error.code = body.code
    error.statusCode = response.status
    error.data = body.data ?? body
    error.response = { status: response.status, _data: body }
    throw error
  }
  return {
    data: body.data ?? {},
    already: Boolean(body.meta?.already),
    session: body.meta?.session ?? null,
  }
}

/** HTTP status out of a $fetch failure (0 when there was no response). */
function failureStatus(cause: unknown): number {
  if (!cause || typeof cause !== 'object') return 0
  const holder = cause as {
    statusCode?: unknown
    status?: unknown
    response?: { status?: unknown }
  }
  for (const candidate of [holder.response?.status, holder.statusCode, holder.status]) {
    if (typeof candidate === 'number') return candidate
  }
  return 0
}

async function confirmCheckIn(override?: CheckInQuery): Promise<void> {
  const baseQuery: CheckInQuery | null = override ?? currentQuery()
  if (!baseQuery) return
  const query: CheckInQuery =
    baseQuery.accommodation_needed !== undefined
      ? baseQuery
      : {
          ...baseQuery,
          ...(previewAlready.value
            ? {}
            : {
                accommodation_needed:
                  previewAccommodation.value ?? accommodationNeeded.value,
              }),
        }
  stage.value = 'sending'
  syncMessage.value = ''
  candidates.value = []

  // FIRST: the intent is saved on this device before any network or print.
  // A candidate pick still records the human-readable ticket/name so the
  // offline replay and the print trail stay meaningful.
  const intent = outbox.saveCheckInLocalFirst({
    ticket_code: query.ticket_code,
    name: query.name,
    registration_id: query.registration_id,
    session_id: query.session_id,
    ...(query.accommodation_needed !== undefined
      ? { accommodation_needed: query.accommodation_needed }
      : {}),
  })
  const ticketForPrint = query.ticket_code || ticketInput.value.trim() || intent.key

  if (!navigator.onLine) {
    // Offline: queue the intent AND the print job (jam-proof order), then
    // show the queued state. The name fills in from the replay response.
    const job = outbox.queuePrintAfterCheckIn({
      ticketCode: ticketForPrint,
      name: query.name ?? '',
    })
    void job
    result.value = {
      kind: 'queued',
      name: query.name ?? '',
      ticketCode: ticketForPrint,
      at: new Date(intent.createdAt).toLocaleTimeString(),
    }
    stage.value = 'done'
    return
  }

  try {
    const { data, already, session } = await postCheckIn(query)
    const name = displayNameOf(data)
    const ticket = String(data.ticket_code ?? ticketForPrint)
    const at = new Date().toLocaleTimeString()
    const ageGroup = typeof data.age_group === 'string' ? data.age_group : ''
    lastCategory.value = AGE_LABELS[ageGroup] ?? ageGroup
    outbox.markIntentSettled(intent.key, already ? 'already' : 'synced')
    // SECOND: the print job queues only after the check-in is recorded.
    // A direct online check-in uses the explicit "Print my badge" action, so
    // mark this local print marker settled to keep the sync counter truthful.
    const job = outbox.queuePrintAfterCheckIn({ ticketCode: ticket, name })
    outbox.markPrintRecordDone(job.key)
    const rawRoom = data.room as
      | { name?: unknown; room_code?: unknown; building?: unknown; notes?: unknown }
      | null
      | undefined
    result.value = {
      kind: already ? 'already' : 'success',
      name,
      ticketCode: ticket,
      branchName: typeof data.branch_name === 'string' ? data.branch_name : null,
      teamName: typeof data.team_name === 'string' ? data.team_name : null,
      categoryName:
        typeof data.participant_category === 'string' ? data.participant_category : null,
      at,
      sessionName: session?.name ?? null,
      sessionAlready: session?.already === true,
      sessionTime: session?.recordedAt
        ? new Date(session.recordedAt).toLocaleTimeString()
        : null,
      sessionReturned: session?.returned === true,
      sessionReturnedAt: session?.returnedAt
        ? new Date(session.returnedAt).toLocaleTimeString()
        : null,
      sessionAfterCheckout: session?.afterCheckout === true && session?.returned !== true,
      room:
        rawRoom && typeof rawRoom.name === 'string'
          ? {
              name: rawRoom.name,
              room_code: typeof rawRoom.room_code === 'string' ? rawRoom.room_code : null,
              building: typeof rawRoom.building === 'string' ? rawRoom.building : null,
              notes: typeof rawRoom.notes === 'string' ? rawRoom.notes : null,
            }
          : null,
    }
  } catch (cause) {
    const status = failureStatus(cause)
    if (status === 401 || status === 403) {
      // This tablet holds no check-in grant, or its credential was retired:
      // amber device state, and the intent stays pending for a grant-holding
      // replay — never dropped.
      const code = extractCheckInCode(cause)
      deviceRefusalMessage.value =
        code === 'device_refused'
          ? 'This device is not enrolled for this event. Please go to the welcome desk.'
          : code === 'device_closed'
            ? 'This kiosk needs staff sign-in. Please ask an usher to check you in.'
            : 'This tablet is not signed in. Please go to the welcome desk.'
      deviceRefused.value = true
      stage.value = 'idle'
      return
    }
    const code = extractCheckInCode(cause)
    if (code && isTerminalKioskCode(code)) {
      outbox.markIntentSettled(intent.key, 'needs-desk', code)
      if (code === 'checkin_ambiguous') {
        // Same name, several rows: offer the masked-contact picker instead of
        // a bare count. Best-effort — offline or failed lookup keeps the
        // original count-only refusal.
        await loadCandidates(query.name ?? nameInput.value.trim())
        result.value = {
          kind: 'refusal',
          code,
          name: '',
          ticketCode: '',
          at: new Date().toLocaleTimeString(),
          count: extractCheckInCount(cause),
        }
      } else {
        result.value = refusalFor(code, extractCheckInName(cause))
      }
    } else {
      // Network or server failure: the intent stays pending for replay.
      // (Attempts are bumped by replayQueue; here we just show the state.)
      result.value = {
        kind: 'queued',
        name: query.name ?? '',
        ticketCode: ticketForPrint,
        at: new Date().toLocaleTimeString(),
      }
    }
  } finally {
    stage.value = 'done'
    if (result.value && result.value.kind !== 'queued') scheduleAutoClear()
  }
}

async function syncNow(): Promise<void> {
  syncMessage.value = ''
  if (!navigator.onLine) {
    syncMessage.value =
      'Still offline — queued check-ins will sync when the connection returns.'
    return
  }
  const outcome = await outbox.replayQueue(
    async (intent) => {
      const query =
        intent.ticket_code !== undefined && intent.ticket_code !== ''
          ? { ticket_code: intent.ticket_code }
          : { name: intent.name ?? '' }
      return postCheckIn({
        ...query,
        ...(intent.registration_id ? { registration_id: intent.registration_id } : {}),
        ...(intent.session_id ? { session_id: intent.session_id } : {}),
        ...(intent.accommodation_needed !== undefined
          ? { accommodation_needed: intent.accommodation_needed }
          : {}),
      })
    },
    async (printJob) => {
      await sendBadgePrintJob(printJob.ticketCode, false)
    },
  )
  const waiting = outcome.stillPending + outcome.printsPending
  if (waiting > 0) {
    syncMessage.value = `${waiting} still waiting — the connection dropped again. They stay queued.`
  } else if (
    outcome.synced + outcome.already + outcome.needsDesk + outcome.printsSynced ===
    0
  ) {
    syncMessage.value = 'Nothing queued. The kiosk is up to date.'
  } else {
    const parts: string[] = []
    if (outcome.synced > 0) parts.push(`${outcome.synced} checked in`)
    if (outcome.already > 0) parts.push(`${outcome.already} already checked in`)
    if (outcome.needsDesk > 0) {
      parts.push(`${outcome.needsDesk} need the welcome desk`)
    }
    if (outcome.printsSynced > 0) {
      parts.push(
        `${outcome.printsSynced} badge print${outcome.printsSynced === 1 ? '' : 's'} queued`,
      )
    }
    syncMessage.value = `Synced: ${parts.join(' · ')}.`
  }
}

async function sendBadgePrintJob(
  ticketCode: string,
  reprint = false,
): Promise<{ status?: string; duplicate?: boolean }> {
  if (!deviceToken.value) deviceToken.value = readDeviceToken()
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  if (deviceToken.value) headers['x-afc-device-token'] = deviceToken.value
  const response = await fetch(`/api/events/${id}/print-jobs`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ ticket_code: ticketCode, reprint }),
  })
  const body = (await response.json().catch(() => ({}))) as {
    data?: { status?: string }
    meta?: { duplicate?: boolean }
    statusMessage?: string
    message?: string
  }
  if (!response.ok) {
    throw new Error(
      body.statusMessage || body.message || 'Could not send the badge to the printer',
    )
  }
  return { status: body.data?.status, duplicate: body.meta?.duplicate }
}

async function queueBadgePrint(reprint = false): Promise<void> {
  const row = result.value
  if (!row || !row.ticketCode) return
  printBusy.value = true
  printNotice.value = ''
  printFailed.value = false
  try {
    const outcome = await sendBadgePrintJob(row.ticketCode, reprint)
    if (outcome.duplicate) {
      printNotice.value =
        outcome.status === 'printed'
          ? 'This badge was already printed — use Reprint if you need another copy.'
          : 'This badge is already in the print queue.'
    } else {
      printNotice.value = 'Badge sent to the printer queue — it prints automatically.'
    }
  } catch (cause) {
    printFailed.value = true
    printNotice.value =
      cause instanceof Error ? cause.message : 'Could not send the badge to the printer'
  } finally {
    printBusy.value = false
  }
}

function badgeLink(): string {
  const row = result.value
  if (!row) return ''
  const params = new URLSearchParams({
    ticket: row.ticketCode,
    name: row.name || row.ticketCode,
    event: eventTitle.value,
    category: row.categoryName || lastCategory.value || '',
    branch: row.branchName ?? '',
    team: row.teamName ?? '',
    room_code: row.room?.room_code ?? '',
    room_name: row.room?.name ?? '',
    at: row.at,
  })
  return `/events/${id}/badge?${params.toString()}`
}

const lastCategory = ref<string | null>(null)

onMounted(() => {
  lockedSession.value = readLockedSession()
  loadEventTitle()
  outbox.refresh()
  // Opportunistic replay: a tablet coming back online drains its own queue.
  if (navigator.onLine) void syncNow()
  window.addEventListener('online', handleOnline)
})

onBeforeUnmount(() => {
  window.removeEventListener('online', handleOnline)
  if (clearTimer) clearTimeout(clearTimer)
  stopTicketScan()
  stopPairScan()
})

function handleOnline(): void {
  void syncNow()
}
</script>

<template>
  <div class="kiosk">
    <div class="kiosk__bar">
      <span class="kiosk__event">{{ eventTitle }}</span>
      <span class="kiosk__muted">Self check-in</span>
    </div>

    <!-- Queued/unsynced strip: always visible, even on the idle screen. -->
    <div class="kiosk__queue" role="status" :data-online="online ? 'yes' : 'no'">
      <span v-if="online" class="kiosk__queue-dot" aria-hidden="true">●</span>
      <span v-else class="kiosk__queue-dot" aria-hidden="true">○</span>
      <span v-if="queuedCount === 0">
        {{
          online ? 'Online — nothing waiting to sync.' : 'Offline — nothing queued yet.'
        }}
      </span>
      <span v-else>
        ⧗ {{ queuedCount }} waiting to sync{{ online ? '' : ' (offline)' }}
      </span>
      <button
        v-if="online && queuedCount > 0"
        type="button"
        class="kiosk__sync"
        :disabled="outbox.replaying.value"
        @click="syncNow"
      >
        {{ outbox.replaying.value ? 'Syncing…' : 'Sync now' }}
      </button>
    </div>
    <p v-if="syncMessage" class="kiosk__syncmsg" role="status">
      {{ syncMessage }}
    </p>

    <!-- Session lock: chosen once on the first arrival scan, then reused. -->
    <div
      v-if="pairState === 'ready' && pickableSessions.length > 0"
      class="kiosk__sessionlock"
      role="status"
    >
      <span class="kiosk__sessionlock-text">
        <template v-if="lockedSession">
          <span class="kiosk__sessionlock-label">Session locked</span>
          <strong>{{ lockedSession.name }}</strong>
          <span v-if="lockedSession.time" class="kiosk__muted">
            · {{ lockedSession.time }}</span
          >
        </template>
        <span v-else class="kiosk__muted">
          No session locked yet — choose once on the first scan.
        </span>
      </span>
      <button type="button" class="kiosk__sessionbtn" @click="openSessionLockPicker">
        {{ lockedSession ? 'Change session' : 'Lock a session' }}
      </button>
    </div>

    <!-- Pairing: no credential on this tablet yet. -->
    <section v-if="pairState === 'checking'" class="kiosk__body" aria-live="polite">
      <p class="kiosk__big">Checking this kiosk…</p>
      <p class="kiosk__muted">Looking for a saved device credential.</p>
    </section>

    <section
      v-else-if="pairState === 'needs-pair'"
      class="kiosk__body"
      aria-live="polite"
    >
      <div class="kiosk__prompt">
        <p class="kiosk__big">Pair this kiosk</p>
        <p class="kiosk__muted">
          Scan the one-time QR from Devices → Enroll device, or type the code below.
        </p>
      </div>
      <video
        v-if="pairScanning"
        ref="pairVideo"
        class="kiosk__video"
        playsinline
        muted
      ></video>
      <button
        type="button"
        class="kiosk__btn kiosk__btn--primary"
        :disabled="pairBusy || pairScanning"
        @click="startPairScan"
      >
        Scan pairing QR
      </button>
      <button
        v-if="pairScanning"
        type="button"
        class="kiosk__btn kiosk__btn--ghost"
        @click="stopPairScan"
      >
        Stop camera
      </button>
      <label class="kiosk__label" for="kiosk-pair-code">Or type the pairing code</label>
      <input
        id="kiosk-pair-code"
        v-model="pairCodeInput"
        class="kiosk__input"
        type="text"
        autocomplete="off"
        placeholder="afcpair_…"
        @keyup.enter="exchangePairing(pairCodeInput)"
      />
      <button
        type="button"
        class="kiosk__btn kiosk__btn--primary"
        :disabled="pairBusy || !pairCodeInput.trim()"
        @click="exchangePairing(pairCodeInput)"
      >
        {{ pairBusy ? 'Pairing…' : 'Pair this kiosk' }}
      </button>
      <p v-if="pairError" class="kiosk__error" role="alert">{{ pairError }}</p>
      <p class="kiosk__muted">
        A pairing code is one-time and expires after 15 minutes. This kiosk has no staff
        login.
      </p>
    </section>

    <!-- Amber device state: this tablet holds no check-in grant. -->
    <section v-else-if="deviceRefused" class="kiosk__body" aria-live="polite">
      <div class="kiosk__state kiosk__state--warn">
        <h2>
          <span aria-hidden="true">! </span>This tablet cannot check anyone in today
        </h2>
        <p>
          {{ deviceRefusalMessage }}
          Please go to the <strong>welcome desk</strong>; an usher can check you in by
          name.
        </p>
      </div>
      <button
        type="button"
        class="kiosk__btn kiosk__btn--ghost"
        @click="deviceRefused = false"
      >
        Back
      </button>
    </section>

    <!-- Idle / attract (Kiosk 1). -->
    <section v-else-if="pairState === 'ready' && stage === 'idle'" class="kiosk__body">
      <div class="kiosk__prompt">
        <p class="kiosk__big">Check yourself in</p>
        <p class="kiosk__muted">Scan your ticket, type the code, or search your name</p>
        <p v-if="lockedSession" class="kiosk__muted">
          Checking in to <strong>{{ lockedSession.name }}</strong>
        </p>
      </div>
      <div class="kiosk__tabs" role="tablist" aria-label="Find your registration">
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'scan'"
          class="kiosk__tab"
          :data-on="tab === 'scan'"
          @click="tab = 'scan'"
        >
          Scan
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'ticket'"
          class="kiosk__tab"
          :data-on="tab === 'ticket'"
          @click="tab = 'ticket'"
        >
          Ticket code
        </button>
        <button
          type="button"
          role="tab"
          :aria-selected="tab === 'name'"
          class="kiosk__tab"
          :data-on="tab === 'name'"
          @click="tab = 'name'"
        >
          Name
        </button>
      </div>
      <template v-if="tab === 'scan'">
        <video
          v-if="scanActive"
          ref="scanVideo"
          class="kiosk__video"
          playsinline
          muted
        ></video>
        <button
          v-if="!scanActive"
          type="button"
          class="kiosk__btn kiosk__btn--primary"
          :disabled="scanBusy"
          @click="startTicketScan"
        >
          {{ scanBusy ? 'Opening camera…' : 'Scan ticket QR' }}
        </button>
        <button
          v-else
          type="button"
          class="kiosk__btn kiosk__btn--ghost"
          @click="stopTicketScan"
        >
          Stop camera
        </button>
        <p v-if="scanError" class="kiosk__error" role="alert">{{ scanError }}</p>
        <p v-else class="kiosk__muted">
          Hold your ticket QR up to the camera, or use a tab above to type instead.
        </p>
      </template>
      <template v-else-if="tab === 'ticket'">
        <label class="kiosk__label" for="kiosk-ticket">Ticket code</label>
        <input
          id="kiosk-ticket"
          v-model="ticketInput"
          class="kiosk__input"
          type="text"
          inputmode="text"
          autocomplete="off"
          autocapitalize="characters"
          placeholder="e.g. AFT-26-0417"
          @keyup.enter="goConfirm"
        />
      </template>
      <template v-else>
        <label class="kiosk__label" for="kiosk-name">Your full name</label>
        <input
          id="kiosk-name"
          v-model="nameInput"
          class="kiosk__input"
          type="text"
          autocomplete="off"
          placeholder="e.g. Adaeze Okonkwo"
          @keyup.enter="goConfirm"
        />
        <p class="kiosk__muted">
          Several people share a name? Pick yours on the next screen.
        </p>
      </template>
      <button
        v-if="tab !== 'scan'"
        type="button"
        class="kiosk__btn kiosk__btn--primary"
        :disabled="!currentQuery()"
        @click="goConfirm"
      >
        Continue
      </button>
    </section>

    <section v-else-if="stage === 'lookup'" class="kiosk__body" aria-live="polite">
      <p class="kiosk__big">Looking up your check-in…</p>
      <p class="kiosk__muted">One moment.</p>
    </section>

    <!-- Confirm (Kiosk 2 analog): nothing is sent until confirmed. -->
    <section v-else-if="stage === 'confirm'" class="kiosk__body" aria-live="polite">
      <p class="kiosk__code">{{ ticketInput.trim() || nameInput.trim() }}</p>
      <p class="kiosk__muted">
        {{
          tab === 'ticket'
            ? 'Ticket code for this event'
            : 'Name to look up for this event'
        }}
      </p>
      <label
        v-if="!previewChecked || (!previewAlready && previewAccommodation === null)"
        class="kiosk__confirm-row"
      >
        <input v-model="accommodationNeeded" type="checkbox" />
        I need accommodation tonight (only if you are staying overnight)
      </label>
      <p v-else-if="previewAlready && previewAccommodation === true" class="kiosk__muted">
        Accommodation is already recorded as needed — no need to ask again.
      </p>
      <button
        type="button"
        class="kiosk__btn kiosk__btn--primary"
        @click="proceedFromConfirm"
      >
        ✓ Check me in
      </button>
      <button type="button" class="kiosk__btn kiosk__btn--ghost" @click="stage = 'idle'">
        Clear
      </button>
    </section>

    <!-- Session lock picker (no attendee needed): choose once, reuse. -->
    <section v-else-if="stage === 'lock'" class="kiosk__body" aria-live="polite">
      <p class="kiosk__big">Lock this kiosk to a session</p>
      <p class="kiosk__muted">
        Every scan on this tablet will record attendance in the chosen session. You can
        change or unlock it here at any time.
      </p>
      <ul v-if="pickableSessions.length > 0" class="kiosk__pick">
        <li v-for="session in pickableSessions" :key="session.id">
          <button
            type="button"
            class="kiosk__btn kiosk__btn--ghost kiosk__pick-btn"
            :data-locked="lockedSession?.id === session.id"
            @click="chooseLockedSession(session)"
          >
            <strong>
              {{ session.name }}
              <span v-if="lockedSession?.id === session.id"> ✓ current</span>
            </strong>
            <span v-if="sessionsLookahead" class="kiosk__muted">{{
              sessionDayLabel(session.date)
            }}</span>
            <span v-if="session.time || session.venue" class="kiosk__muted"
              >{{ session.time }}<span v-if="session.time && session.venue"> · </span
              >{{ session.venue }}</span
            >
          </button>
        </li>
      </ul>
      <button
        v-if="lockedSession"
        type="button"
        class="kiosk__btn kiosk__btn--ghost"
        @click="unlockAndBack"
      >
        Unlock session
      </button>
      <button type="button" class="kiosk__btn kiosk__btn--ghost" @click="stage = 'idle'">
        Cancel
      </button>
    </section>

    <!-- Session pick: every self check-in lands on a session. -->
    <section v-else-if="stage === 'session'" class="kiosk__body" aria-live="polite">
      <p class="kiosk__big">Which session are you attending?</p>
      <p v-if="previewAlready" class="kiosk__muted">
        You are already checked in — choose your session and we will add you to it.
      </p>
      <p class="kiosk__muted">
        {{
          sessionsLookahead
            ? 'Nothing runs today — pick an upcoming session.'
            : 'Tap yours — the kiosk will lock to that session for later scans.'
        }}
      </p>
      <ul v-if="pickableSessions.length > 0" class="kiosk__pick">
        <li v-for="session in pickableSessions" :key="session.id">
          <button
            type="button"
            class="kiosk__btn kiosk__btn--ghost kiosk__pick-btn"
            :disabled="!currentQuery()"
            @click="pickSession(session)"
          >
            <strong>{{ session.name }}</strong>
            <span v-if="sessionsLookahead" class="kiosk__muted">{{
              sessionDayLabel(session.date)
            }}</span>
            <span v-if="session.time || session.venue" class="kiosk__muted"
              >{{ session.time }}<span v-if="session.time && session.venue"> · </span
              >{{ session.venue }}</span
            >
          </button>
        </li>
      </ul>
      <button
        type="button"
        class="kiosk__btn kiosk__btn--ghost"
        @click="stage = 'confirm'"
      >
        Back
      </button>
    </section>

    <!-- Sending. -->
    <section v-else-if="stage === 'sending'" class="kiosk__body" aria-live="polite">
      <p class="kiosk__big">Checking you in…</p>
      <p class="kiosk__muted">Your check-in is already saved on this tablet.</p>
    </section>

    <!-- Done: success / already / refusal / queued. -->
    <section v-else class="kiosk__body" aria-live="polite">
      <template v-if="result?.kind === 'success'">
        <div class="kiosk__state kiosk__state--ok">
          <h2><span aria-hidden="true">✓ </span>You are checked in</h2>
          <p>
            <strong>{{ result.name }}</strong>
          </p>
          <p>
            Checked in at <strong>{{ result.at }}</strong> · status
            <strong>attended</strong>
          </p>
          <p v-if="result.sessionName">
            Session <strong>{{ result.sessionName }}</strong>
          </p>
          <p v-if="result.room">
            Room <strong>{{ result.room.name }}</strong>
            <span v-if="result.room.room_code"> ({{ result.room.room_code }})</span>
            <span v-if="result.room.building"> · {{ result.room.building }}</span>
          </p>
        </div>
        <button
          type="button"
          class="kiosk__btn kiosk__btn--primary"
          :disabled="printBusy"
          @click="queueBadgePrint(false)"
        >
          {{ printBusy ? 'Sending to printer…' : '⎙ Print my badge' }}
        </button>
        <p
          v-if="printNotice"
          class="kiosk__muted"
          :style="printFailed ? 'color: var(--afc-status-danger)' : ''"
        >
          {{ printNotice }}
        </p>
        <NuxtLink :to="badgeLink()" class="kiosk__btn kiosk__btn--ghost">
          Open the badge print page instead
        </NuxtLink>
        <p class="kiosk__muted">
          The print desk prints automatically once the badge is queued. If the printer
          jams, tell the welcome desk — your check-in is safe.
        </p>
        <p class="kiosk__muted">
          This screen clears itself in a few seconds. Please keep your badge and take your
          seat.
        </p>
      </template>

      <template v-else-if="result?.kind === 'already'">
        <div class="kiosk__state kiosk__state--ok">
          <h2 v-if="result.sessionReturned">
            <span aria-hidden="true">✓ </span>Welcome back — return recorded
          </h2>
          <h2 v-else-if="result.sessionAlready">
            <span aria-hidden="true">✓ </span>Already in this session
          </h2>
          <h2 v-else><span aria-hidden="true">✓ </span>Already checked in</h2>
          <p>
            <strong>{{ result.name }}</strong>
          </p>
          <p v-if="result.sessionReturned">
            You have checked back in from
            <strong>{{ result.sessionName }}</strong
            ><template v-if="result.sessionReturnedAt">
              at <strong>{{ result.sessionReturnedAt }}</strong></template
            >. Welcome back!
          </p>
          <p v-else-if="result.sessionAlready">
            You are already in <strong>{{ result.sessionName }}</strong
            >. No duplicate attendance was recorded.
          </p>
          <p v-else>You are checked in. You do not need to do anything else.</p>
          <p v-if="!result.sessionAlready && result.sessionName">
            Session <strong>{{ result.sessionName }}</strong> checked in<template
              v-if="result.sessionTime"
            >
              at <strong>{{ result.sessionTime }}</strong></template
            >.
          </p>
          <p v-if="result.sessionAfterCheckout" class="kiosk__muted">
            A return was already recorded for this session; this scan was logged for the
            welcome desk.
          </p>
          <p v-if="result.room">
            Room <strong>{{ result.room.name }}</strong>
            <span v-if="result.room.room_code"> ({{ result.room.room_code }})</span>
            <span v-if="result.room.building"> · {{ result.room.building }}</span>
          </p>
        </div>
        <button
          type="button"
          class="kiosk__btn kiosk__btn--primary"
          :disabled="printBusy"
          @click="queueBadgePrint(true)"
        >
          {{ printBusy ? 'Sending to printer…' : '⎙ Reprint my badge' }}
        </button>
        <p
          v-if="printNotice"
          class="kiosk__muted"
          :style="printFailed ? 'color: var(--afc-status-danger)' : ''"
        >
          {{ printNotice }}
        </p>
        <NuxtLink :to="badgeLink()" class="kiosk__btn kiosk__btn--ghost">
          Open the badge print page instead
        </NuxtLink>
        <p v-if="!result.sessionName" class="kiosk__muted">
          Nothing was changed the second time. This is one check-in, seen twice.
        </p>
      </template>

      <template v-else-if="result?.kind === 'queued'">
        <div class="kiosk__state kiosk__state--warn">
          <h2><span aria-hidden="true">⧗ </span>Saved on this tablet</h2>
          <p>
            The connection is down, so your check-in is <strong>queued</strong> — it is
            not lost.
          </p>
          <p>
            It syncs itself when the connection returns. Your badge print is queued with
            it.
          </p>
        </div>
        <p class="kiosk__muted">
          If the printer jams, tell the welcome desk — your check-in is safe.
        </p>
      </template>

      <template v-else-if="result?.code === 'checkin_needs_guardian'">
        <div class="kiosk__state kiosk__state--stop">
          <h2><span aria-hidden="true">✕ </span>Blocked — consent not recorded</h2>
          <p>
            <strong>{{ result.name }}</strong>
          </p>
          <p>
            Please go to the <strong>welcome desk</strong>. A team member will help you
            there.
          </p>
        </div>
        <p class="kiosk__muted">
          Nothing was recorded, and nothing will be recorded from this screen.
        </p>
      </template>

      <template v-else-if="result?.code === 'checkin_child'">
        <div class="kiosk__state kiosk__state--stop">
          <h2><span aria-hidden="true">✕ </span>This code is for a child</h2>
          <p><strong>Please go to the welcome desk.</strong></p>
          <p>A child's sign-in is completed there, by a person.</p>
        </div>
        <p class="kiosk__muted">
          This kiosk does not record a minor, so it recorded nothing.
        </p>
      </template>

      <template v-else-if="result?.code === 'checkin_cancelled'">
        <div class="kiosk__state kiosk__state--stop">
          <h2><span aria-hidden="true">✕ </span>This badge is no longer valid</h2>
          <p><strong>Please go to the usherer's desk.</strong></p>
          <p>They can find you and check you in by name. Your place is not lost.</p>
        </div>
      </template>

      <template v-else-if="result?.code === 'checkin_not_open_yet'">
        <div class="kiosk__state kiosk__state--stop">
          <h2><span aria-hidden="true">⏳ </span>Check-in is not open yet</h2>
          <p>
            Self check-in opens a few hours before the programme starts. Please come back
            closer to the start time, or ask an usher at the welcome desk.
          </p>
        </div>
      </template>

      <template v-else-if="result?.code === 'session_checkin_closed'">
        <div class="kiosk__state kiosk__state--stop">
          <h2><span aria-hidden="true">✕ </span>Session check-in has closed</h2>
          <p>
            Check-in for this session closed shortly after it started.
            <strong>Please go to the welcome desk.</strong>
          </p>
        </div>
      </template>

      <template v-else-if="result?.code === 'checkin_ambiguous'">
        <div class="kiosk__state kiosk__state--stop">
          <h2>
            <span aria-hidden="true">✕ </span>That name matches
            {{ result.count }} registrations
          </h2>
          <p v-if="!candidatesLoading && candidates.length === 0">
            <strong>Please go to the usherer's desk</strong> with your ticket code.
          </p>
          <p v-else><strong>Is one of these you?</strong> Contacts are masked.</p>
        </div>
        <p v-if="candidatesLoading" class="kiosk__muted">Looking up matching names…</p>
        <p v-if="candidatesError" class="kiosk__error" role="alert">
          {{ candidatesError }}
        </p>
        <ul v-if="candidates.length > 0" class="kiosk__pick">
          <li v-for="candidate in candidates" :key="candidate.id">
            <button
              type="button"
              class="kiosk__btn kiosk__btn--ghost kiosk__pick-btn"
              @click="pickCandidate(candidate)"
            >
              <strong>{{ candidate.name }}</strong>
              <span v-if="candidateContact(candidate)" class="kiosk__muted">{{
                candidateContact(candidate)
              }}</span>
            </button>
          </li>
        </ul>
      </template>

      <template v-else>
        <div class="kiosk__state kiosk__state--stop">
          <h2><span aria-hidden="true">✕ </span>No registration matches that</h2>
          <p>Check the code and try again, or <strong>go to the welcome desk</strong>.</p>
        </div>
      </template>

      <button type="button" class="kiosk__btn kiosk__btn--ghost" @click="startOver">
        Start over
      </button>
    </section>
  </div>
</template>

<style scoped>
.kiosk {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: var(--afc-space-4);
  background: transparent;
  color: var(--afc-ink-900);
}
.kiosk__bar {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--afc-space-2);
  padding-bottom: var(--afc-space-1);
}
.kiosk__event {
  font-size: var(--afc-text-xl);
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.kiosk__queue {
  display: flex;
  align-items: center;
  gap: var(--afc-space-2);
  padding: var(--afc-space-3) var(--afc-space-4);
  font-size: var(--afc-text-sm);
  background: var(--afc-paper-0);
  border: 1px solid var(--afc-ink-50);
  border-radius: var(--afc-radius-md);
  box-shadow: 0 1px 2px rgb(9 11 25 / 0.05);
}
.kiosk__queue-dot {
  font-size: var(--afc-text-xs);
}
.kiosk__sync {
  margin-left: auto;
  border-radius: var(--afc-radius-pill);
  border: 1px solid var(--ui-primary, var(--afc-action-600));
  color: var(--ui-primary, var(--afc-action-600));
  background: transparent;
  min-height: var(--afc-control-min);
  padding: 0 var(--afc-space-4);
  font-weight: 600;
  cursor: pointer;
}
.kiosk__sync:disabled {
  opacity: 0.6;
  cursor: wait;
}
.kiosk__syncmsg {
  margin: 0;
  padding: var(--afc-space-1) var(--afc-space-2);
  font-size: var(--afc-text-xs);
  color: var(--afc-ink-400);
}
.kiosk__body {
  padding: var(--afc-space-5);
  display: flex;
  flex-direction: column;
  gap: var(--afc-space-3);
  flex: 1;
  justify-content: flex-start;
  background: var(--afc-paper-0);
  border: 1px solid var(--afc-ink-50);
  border-radius: var(--afc-radius-lg, 12px);
  box-shadow: 0 1px 3px rgb(9 11 25 / 0.06);
}
.kiosk__prompt {
  text-align: center;
  padding: var(--afc-space-4) var(--afc-space-3);
}
.kiosk__big {
  font-size: var(--afc-text-2xl);
  font-weight: 600;
  margin: 0 0 var(--afc-space-1);
}
.kiosk__muted {
  margin: 0;
  font-size: var(--afc-text-sm);
  color: var(--afc-ink-400);
  text-align: center;
}
.kiosk__tabs {
  display: flex;
  gap: var(--afc-space-2);
}
/* Pills mean interactive; 44px minimum targets (kiosk, standing, one hand). */
.kiosk__tab {
  flex: 1;
  border-radius: var(--afc-radius-pill);
  border: 1px solid var(--afc-ink-50);
  background: transparent;
  color: var(--afc-ink-900);
  min-height: var(--afc-control-min);
  font-weight: 600;
  cursor: pointer;
}
.kiosk__tab[data-on='true'] {
  background: var(--ui-primary, var(--afc-action-600));
  border-color: var(--ui-primary, var(--afc-action-600));
  color: white;
}
.kiosk__label {
  font-size: var(--afc-text-sm);
  font-weight: 600;
}
.kiosk__input {
  border: 1px solid var(--afc-ink-50);
  border-radius: var(--afc-radius-md);
  min-height: var(--afc-control-min);
  padding: 0 var(--afc-space-3);
  font-size: var(--afc-text-lg);
  width: 100%;
}
.kiosk__video {
  width: 100%;
  max-height: 240px;
  object-fit: cover;
  border-radius: var(--afc-radius-md);
  background: rgb(0 0 0);
}
.kiosk__error {
  margin: 0;
  padding: var(--afc-space-2) var(--afc-space-3);
  border-radius: var(--afc-radius-md);
  background: var(--ui-color-error-50, var(--afc-status-danger-bg));
  color: var(--ui-color-error-700, var(--afc-status-danger));
  font-size: var(--afc-text-sm);
}
.kiosk__sessionlock {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--afc-space-2);
  padding: var(--afc-space-3) var(--afc-space-4);
  font-size: var(--afc-text-sm);
  background: var(--afc-paper-0);
  border: 1px solid var(--afc-ink-50);
  border-radius: var(--afc-radius-md);
  box-shadow: 0 1px 2px rgb(9 11 25 / 0.05);
}
.kiosk__sessionlock-text {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px;
  min-width: 0;
  text-align: left;
}
.kiosk__sessionlock-label {
  font-size: var(--afc-text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.04em;
  color: var(--afc-ink-400);
}
.kiosk__sessionbtn {
  flex-shrink: 0;
  border-radius: var(--afc-radius-pill);
  border: 1px solid var(--ui-primary, var(--afc-action-600));
  color: var(--ui-primary, var(--afc-action-600));
  background: transparent;
  min-height: var(--afc-control-min);
  padding: 0 var(--afc-space-4);
  font-weight: 600;
  cursor: pointer;
}
.kiosk__pick {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 8px;
}
.kiosk__pick-btn {
  width: 100%;
  justify-content: flex-start;
  text-align: left;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}
.kiosk__pick-btn[data-locked='true'] {
  border-color: var(--ui-primary, var(--afc-action-600));
  background: color-mix(
    in srgb,
    var(--ui-primary, var(--afc-action-600)) 10%,
    transparent
  );
}
.kiosk__code {
  font-size: 26px;
  font-weight: 700;
  letter-spacing: 2px;
  text-align: center;
  margin: 0;
  overflow-wrap: anywhere;
}
.kiosk__btn {
  border-radius: var(--afc-radius-pill);
  min-height: var(--afc-control-min);
  font-weight: 600;
  font-size: var(--afc-text-base);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  text-decoration: none;
  cursor: pointer;
  width: 100%;
}
.kiosk__btn--primary {
  background: var(--ui-primary, var(--afc-action-600));
  border: 1px solid var(--ui-primary, var(--afc-action-600));
  color: white;
}
.kiosk__btn--primary:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.kiosk__btn--ghost {
  background: transparent;
  border: 1px solid var(--afc-ink-50);
  color: var(--afc-ink-900);
}
/* Status carries label + glyph, never colour alone. */
.kiosk__state {
  border-radius: var(--afc-radius-md);
  padding: var(--afc-space-3);
  border: 1px solid var(--afc-ink-50);
}
.kiosk__state h2 {
  margin: 0 0 var(--afc-space-1);
  font-size: var(--afc-text-lg);
}
.kiosk__state p {
  margin: var(--afc-space-1) 0 0;
  font-size: var(--afc-text-sm);
}
.kiosk__state--ok {
  background: var(--afc-status-success-bg);
  border-color: var(--afc-status-success);
  color: var(--afc-status-success);
}
.kiosk__state--ok p {
  color: var(--afc-status-success);
}
.kiosk__state--warn {
  background: var(--afc-status-warn-bg);
  border-color: var(--afc-status-warn);
  color: var(--afc-status-warn);
}
.kiosk__state--warn p {
  color: var(--afc-status-warn);
}
.kiosk__state--stop {
  background: var(--afc-status-danger-bg);
  border-color: var(--afc-status-danger);
  color: var(--afc-status-danger);
}
.kiosk__state--stop p {
  color: var(--afc-status-danger);
}
.kiosk__btn:focus-visible,
.kiosk__input:focus-visible,
.kiosk__tab:focus-visible,
.kiosk__sync:focus-visible,
.kiosk__sessionbtn:focus-visible {
  outline: 2px solid var(--ui-primary, var(--afc-action-600));
  outline-offset: 2px;
}
@media (prefers-reduced-motion: reduce) {
  .kiosk *,
  .kiosk *::before,
  .kiosk *::after {
    animation-duration: 0.01ms !important;
    transition-duration: 0.01ms !important;
  }
}
</style>
