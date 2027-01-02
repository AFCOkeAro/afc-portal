<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref } from 'vue'
import {
  ATTENDANCE_SERVICE_ROW_DEFS,
  ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS,
  ATTENDANCE_SPECIAL_PROGRAM_LABELS,
  DEFAULT_PRAYER_ROOM_TIMES,
  DROPOFF_OUTCOMES,
  ELEMENTARY_MAX_AGE,
  FOLLOW_UP_CHANNELS,
  FOLLOW_UP_OUTCOMES,
  JOURNEY_PACK_ITEMS,
  formatFriendlyDate,
  formatFriendlyDateTime,
  formatFriendlyMonth,
  lagosTodayKey,
  lastSundayKey,
  lastWednesdayKey,
  outreachWeekStartKey,
  prayerRoomRowDefs,
  resolvePrayerRoomTimes,
  resolveSundaySchoolAgeBand,
  specialProgrammeDateError,
  sundaySchoolAgeBandLabel,
} from '@afc/shared'
import { getPhoneLocation } from '~/utils/geolocation'
/**
 * Telegram mini app MVP: weekly attendance, upcoming events and latest branch
 * reports for the person linked to the Telegram chat. Telegram supplies
 * signed initData; the server verifies it before returning scoped data.
 */
definePageMeta({ layout: false })
useHead({ title: 'AFC Portal mini app' })

interface TelegramBackButton {
  isVisible?: boolean
  show?: () => void
  hide?: () => void
  onClick?: (callback: () => void) => void
  offClick?: (callback: () => void) => void
}

interface TelegramWebApp {
  ready?: () => void
  expand?: () => void
  BackButton?: TelegramBackButton
  initData?: string
  initDataUnsafe?: Record<string, unknown>
  themeParams?: Record<string, string>
  colorScheme?: 'light' | 'dark'
  onEvent?: (event: string, handler: () => void) => void
  offEvent?: (event: string, handler: () => void) => void
  openLink?: (url: string, options?: { try_instant_view?: boolean }) => void
  downloadFile?: (
    params: { url: string; file_name: string },
    callback?: (accepted: boolean) => void,
  ) => void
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
  required?: boolean
  allow_note?: boolean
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
interface MiniProfileUnit {
  kind: 'area' | 'zone' | 'branch'
  id: string
  name: string
  code: string | null
  label: string
}
interface MiniPermissions {
  canSubmitAttendance: boolean
  canSubmitYouthReport: boolean
  canSubmitQuarterlyReport: boolean
  canSubmitAvsWeekly: boolean
  canSubmitFeedback: boolean
  canSubmitSundaySchool: boolean
  canViewCoverage: boolean
  canManageNewcomers: boolean
  canCreateNewcomer: boolean
  canLogNewcomerFollowUp: boolean
  canAdvanceNewcomerJourney: boolean
  canScanBadges: boolean
  canViewProfile?: boolean
  canViewAttendanceOverview?: boolean
  canViewEventsOverview?: boolean
  canViewReportsOverview?: boolean
  canCreateSundaySchoolClass?: boolean
  canEnrolSundaySchool?: boolean
  canViewBscs?: boolean
  canViewConferenceCentres?: boolean
  canViewLeave?: boolean
  canApproveLeave?: boolean
  canViewBranchDepartments?: boolean
  canManageManagementTeam?: boolean
  canSetCoordinates?: boolean
  isPastorLeader?: boolean
  profileUnit?: MiniProfileUnit | null
  profileUnits?: MiniProfileUnit[]
  roles: string[]
  roleLabel: string
}
interface MiniCoverageItem {
  id: string
  name: string
  code: string | null
  zone_name: string | null
  area_name: string | null
  officer_count: number
  roles_covered: number
  roles_total: number
  role_ratio: string
  roles_present: string[]
  roles_missing: string[]
  status: string
  exemption?: { id: string; reason: string } | null
}
interface MiniCoverageSummary {
  total: number
  covered: number
  exempted: number
  missing: number
  full: number
  partial: number
}
interface MiniCoverage {
  branches: MiniCoverageItem[]
  zones: MiniCoverageItem[]
  areas: MiniCoverageItem[]
  summary: {
    branches: MiniCoverageSummary
    zones: MiniCoverageSummary
    areas: MiniCoverageSummary
  }
}
interface MiniJourneyStage {
  id: string
  key: string
  name: string
  sequence: number
  target_days: number | null
  requires_pack: boolean
  requires_visit_outcome: boolean
}
interface MiniNewcomer {
  id: string
  branch: string | null
  branch_name: string | null
  visitor_first_name: string
  visitor_last_name: string
  phone: string | null
  email: string | null
  visit_date: string | null
  age_group: string
  status: string
  next_follow_up_date: string | null
  journey_stage_key: string | null
  journey_stage_name: string | null
  last_contact_at: string | null
  notes: string | null
}
interface MiniNewcomersData {
  rows: MiniNewcomer[]
  branches: Array<{ id: string; name: string }>
  stages: MiniJourneyStage[]
  funnel: {
    totals: { visitors: number; overdue: number; unassignedOver3d: number }
    stages: Array<{ key: string; visitors: number; overdue: number }>
  } | null
}
interface MiniAttendeeEvent {
  id: string
  title: string
  startAt: string | null
  endAt: string | null
  location: string | null
  branchName: string | null
  ticketCode: string | null
  registrationId: string
  registrationStatus: string
  isResidential: boolean
}
interface MiniAttendeeResource {
  id: string
  title: string
  source_type: string
  kind: string
  url: string | null
  file_id: string | null
  download_url?: string | null
  session_id: string | null
  session_name: string | null
}
interface MiniAttendeeAnnouncement {
  id: string
  title: string | null
  body: string
  category: string
  pinned: boolean
  published_at: string | null
  created_at: string | null
}
interface MiniAttendeeSession {
  id: string
  name: string
  date: string | null
  start_time: string | null
  end_time: string | null
  venue: string | null
}
interface MiniAttendeeContact {
  event: string
  event_title: string
  registration_id: string
  ticket_code: string
  name: string
  first_name: string
  last_name: string
  email: string | null
  phone: string | null
  branch_name: string | null
  team_name: string | null
  participant_category: string | null
  is_self: boolean
  vcard_url?: string | null
}
interface MiniData {
  linked: boolean
  chatId: string
  name: string
  scopeLabel: string | null
  feedbackEvents: MiniFeedbackEvent[]
  permissions: MiniPermissions
  branches: Array<{
    id: string
    name: string
    prayerRoomTimes?: string[]
  }>
  attendance: {
    recent: Array<{
      id: string
      date: string
      title: string
      headcount: number
      sessionType: string
      preacherName?: string
      sermonTopic?: string
      lessonNumber?: string
      lessonTitle?: string
    }>
    last7Total: number
    last7Sessions: number
    average28: number | null
    sessions28: number
  } | null
  events: MiniEvent[]
  reports: MiniReport[]
  attendeeEvents?: MiniAttendeeEvent[]
  sections?: MiniSection[]
}

const loading = ref(true)
const errorMessage = ref('')
const data = ref<MiniData | null>(null)
const copied = ref(false)
type MiniTab =
  | 'overview'
  | 'profile'
  | 'attendance'
  | 'sunday_school'
  | 'youth'
  | 'quarterly'
  | 'avs_weekly'
  | 'feedback'
  | 'coverage'
  | 'leave'
  | 'departments'
  | 'newcomers'
  | 'scanner'
  | 'attendee_updates'
  | 'attendee_resources'
  | 'attendee_scan'
  | 'coordinates'
interface MiniTile {
  key: string
  label: string
  description: string
  icon: string
  tab: MiniTab
  to?: string
  scannerEventId?: string
}
interface MiniSection {
  key: string
  label: string
  description: string
  icon: string
  tiles: MiniTile[]
}
const activeTab = ref<MiniTab>('overview')
const submitting = ref(false)
const submitMessage = ref('')
const submitError = ref('')
const miniHeaders = ref<Record<string, string>>({})
const inputClass =
  'min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 dark:border-gray-700 dark:bg-gray-950 dark:text-gray-100'
const sections = computed<MiniSection[]>(() => data.value?.sections ?? [])
const openSections = ref<Record<string, boolean>>({})
const TILE_LABELS: Record<MiniTab, string> = {
  overview: 'Dashboard',
  profile: 'Profile',
  attendance: 'Attendance',
  sunday_school: 'Sunday School',
  youth: 'Youth Report',
  quarterly: 'Quarterly Report',
  avs_weekly: 'AVS Weekly Report',
  feedback: 'Feedback',
  coverage: 'Coverage',
  leave: 'Leave',
  departments: 'Departments & Groups',
  newcomers: 'Newcomers',
  scanner: 'Badge scanner',
  attendee_updates: 'Live updates',
  attendee_resources: 'Event resources',
  attendee_scan: 'Scan contact',
  coordinates: 'Set coordinates',
}
const activeTileLabel = computed(() => TILE_LABELS[activeTab.value] ?? 'Page')

interface SectionTheme {
  card: string
  iconBox: string
  title: string
  desc: string
  count: string
  tile: string
  tileIcon: string
  divider: string
}
const SECTION_THEMES: SectionTheme[] = [
  {
    card: 'border-afc-100 bg-white dark:border-afc-900/70 dark:bg-gray-900',
    iconBox: 'bg-afc-800 text-afc-gold-300',
    title: 'text-afc-950 dark:text-afc-100',
    desc: 'text-gray-600 dark:text-gray-300',
    count: 'bg-afc-50 text-afc-800 dark:bg-afc-950 dark:text-afc-200',
    tile: 'border-gray-200 bg-white hover:border-afc-400 hover:bg-afc-50/60 dark:border-gray-800 dark:bg-gray-950/60 dark:hover:border-afc-600 dark:hover:bg-afc-950/30',
    tileIcon: 'text-afc-700 dark:text-afc-300',
    divider: 'border-afc-100 dark:border-afc-900/60',
  },
  {
    card: 'border-afc-gold-200 bg-white dark:border-afc-gold-900/60 dark:bg-gray-900',
    iconBox: 'bg-afc-gold-500 text-afc-950',
    title: 'text-afc-950 dark:text-afc-gold-100',
    desc: 'text-gray-600 dark:text-gray-300',
    count:
      'bg-afc-gold-50 text-afc-gold-800 dark:bg-afc-gold-950/60 dark:text-afc-gold-200',
    tile: 'border-gray-200 bg-white hover:border-afc-gold-400 hover:bg-afc-gold-50/60 dark:border-gray-800 dark:bg-gray-950/60 dark:hover:border-afc-gold-700 dark:hover:bg-afc-gold-950/30',
    tileIcon: 'text-afc-gold-700 dark:text-afc-gold-300',
    divider: 'border-afc-gold-100 dark:border-afc-gold-900/60',
  },
  {
    card: 'border-emerald-100 bg-white dark:border-emerald-900/50 dark:bg-gray-900',
    iconBox: 'bg-emerald-700 text-white',
    title: 'text-afc-950 dark:text-emerald-100',
    desc: 'text-gray-600 dark:text-gray-300',
    count: 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200',
    tile: 'border-gray-200 bg-white hover:border-emerald-400 hover:bg-emerald-50/50 dark:border-gray-800 dark:bg-gray-950/60 dark:hover:border-emerald-700 dark:hover:bg-emerald-950/30',
    tileIcon: 'text-emerald-700 dark:text-emerald-300',
    divider: 'border-emerald-100 dark:border-emerald-900/60',
  },
  {
    card: 'border-slate-200 bg-white dark:border-slate-700 dark:bg-gray-900',
    iconBox: 'bg-slate-700 text-afc-gold-300',
    title: 'text-slate-900 dark:text-slate-100',
    desc: 'text-gray-600 dark:text-gray-300',
    count: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200',
    tile: 'border-gray-200 bg-white hover:border-slate-400 hover:bg-slate-50 dark:border-gray-800 dark:bg-gray-950/60 dark:hover:border-slate-600 dark:hover:bg-slate-900/60',
    tileIcon: 'text-slate-700 dark:text-slate-300',
    divider: 'border-slate-100 dark:border-slate-800',
  },
]
function sectionTheme(key: string): SectionTheme {
  const fixed: Record<string, number> = {
    profile: 3,
    youth: 1,
    usher: 2,
    office: 1,
    events: 1,
    worship: 0,
    registration: 2,
    attendee: 2,
  }
  if (key in fixed) return SECTION_THEMES[fixed[key] ?? 0] ?? SECTION_THEMES[0]!
  if (key.startsWith('organiser')) return SECTION_THEMES[1]!
  if (key.startsWith('department')) return SECTION_THEMES[1]!
  if (key.startsWith('portal')) return SECTION_THEMES[0]!
  let hash = 0
  for (let i = 0; i < key.length; i += 1)
    hash = (hash * 31 + key.charCodeAt(i)) % SECTION_THEMES.length
  return SECTION_THEMES[Math.abs(hash)] ?? SECTION_THEMES[0]!
}
function syncSectionState(): void {
  const list = sections.value
  const currentOpen = list.find(
    (section) => openSections.value[section.key] === true,
  )?.key
  const activeKey = currentOpen ?? list[0]?.key ?? ''
  const next: Record<string, boolean> = {}
  for (const section of list) next[section.key] = section.key === activeKey
  openSections.value = next
}
function toggleSection(key: string): void {
  const opening = openSections.value[key] !== true
  const next: Record<string, boolean> = {}
  for (const section of sections.value) {
    next[section.key] = opening && section.key === key
  }
  openSections.value = next
}
function openTile(tab: MiniTab, scannerEvent?: string): void {
  if (tab === 'scanner' && scannerEvent) scannerEventId.value = scannerEvent
  const changed = activeTab.value !== tab
  activeTab.value = tab
  if (tab === 'scanner' && !changed) void loadBadgeScanner()
  if (import.meta.client && typeof window !== 'undefined') {
    window.scrollTo(0, 0)
  }
}

/* ---- Badge scanner (Telegram check-in without a kiosk) ---- */
interface MiniScannerEvent {
  id: string
  title: string
  start_at: string | null
  location: string | null
  branch_name: string | null
  is_residential: boolean
}
interface MiniScannerSession {
  id: string
  name: string
  date: string | null
  time: string | null
  venue: string | null
  requires_checkout: boolean
}
interface MiniScannerSessionResult {
  id: string
  name: string
  recorded: boolean
  already: boolean
  recorded_at: string | null
  after_checkout: boolean
  returned: boolean
  returned_at: string | null
}
interface MiniScannerBadgePrint {
  queued?: boolean
  duplicate?: boolean
  status?: string | null
  held_for_room?: boolean
  error?: string
}
interface MiniScannerRoom {
  id: string
  name: string
  room_code?: string | null
  building?: string | null
  capacity?: number | null
  allocated_count?: number | null
  free_beds?: number | null
  gender?: string | null
  age_group?: string | null
}
interface MiniScannerResult {
  registration?: string
  attendee_name: string
  ticket_code: string | null
  result: string
  already: boolean
  scanned_at: string
  scanned_by_name: string
  accommodation_needed?: boolean | null
  room?: {
    id?: string
    name?: string
    room_code?: string | null
    building?: string | null
  } | null
  auto_allocated?: boolean
  room_allocation_message?: string | null
  badge_print?: MiniScannerBadgePrint | null
  session: MiniScannerSessionResult | null
}
interface MiniScannerPreview {
  attendee_name: string
  ticket_code: string | null
  already: boolean
  cancelled?: boolean
  accommodation_needed: boolean | null
  is_residential: boolean
}
interface MiniScannerPending {
  code: string
  attendeeName: string
  storedAccommodation: boolean | null
}
interface MiniScannerScan {
  id: string
  ticket_code: string | null
  attendee_name: string | null
  result: string
  scanned_at: string | null
  scanned_by_name: string | null
}
const scannerLoading = ref(false)
const scannerError = ref('')
const scannerEvents = ref<MiniScannerEvent[]>([])
const scannerEventId = ref('')
const scannerSessions = ref<MiniScannerSession[]>([])
const scannerSessionId = ref('')
const scannerRooms = ref<MiniScannerRoom[]>([])
const scannerRoomId = ref('')
const scannerScans = ref<MiniScannerScan[]>([])
const scannerBusy = ref(false)
const scannerActionBusy = ref(false)
const scannerActionMessage = ref('')
const scannerActionError = ref('')
const scannerResult = ref<MiniScannerResult | null>(null)
const scannerPending = ref<MiniScannerPending | null>(null)
const scannerTicket = ref('')
const scannerCameraActive = ref(false)
const scannerCameraError = ref('')
const scannerVideo = ref<HTMLVideoElement | null>(null)
let scannerStream: MediaStream | null = null
let scannerTimer: ReturnType<typeof setTimeout> | null = null

async function loadBadgeScanner(): Promise<void> {
  scannerLoading.value = true
  scannerError.value = ''
  scannerPending.value = null
  try {
    const fetcher = $fetch as unknown as (
      url: string,
      options: {
        headers: Record<string, string>
        query?: Record<string, string>
      },
    ) => Promise<{
      data: {
        events: MiniScannerEvent[]
        scans: MiniScannerScan[]
        sessions?: MiniScannerSession[]
        rooms?: MiniScannerRoom[]
      }
    }>
    let res = await fetcher('/api/telegram/mini/badge-scanner', {
      headers: miniHeaders.value,
      query: scannerEventId.value ? { event: scannerEventId.value } : {},
    })
    scannerEvents.value = res.data.events ?? []
    if (
      !scannerEventId.value ||
      !scannerEvents.value.some((entry) => entry.id === scannerEventId.value)
    ) {
      scannerEventId.value = scannerEvents.value[0]?.id ?? ''
      if (scannerEventId.value) {
        res = await fetcher('/api/telegram/mini/badge-scanner', {
          headers: miniHeaders.value,
          query: { event: scannerEventId.value },
        })
      }
    }
    scannerScans.value = res.data.scans ?? []
    scannerSessions.value = res.data.sessions ?? []
    scannerRooms.value = res.data.rooms ?? []
    if (
      scannerRoomId.value &&
      !scannerRooms.value.some((room) => room.id === scannerRoomId.value)
    ) {
      scannerRoomId.value = ''
    }
    restoreScannerSessionLock()
  } catch (cause) {
    scannerError.value = submitErrorText(cause)
  } finally {
    scannerLoading.value = false
  }
}

function changeScannerEvent(): void {
  scannerActionMessage.value = ''
  scannerActionError.value = ''
  scannerRoomId.value = ''
  scannerResult.value = null
  void loadBadgeScanner()
}

function scannerRoomLabel(room: MiniScannerRoom): string {
  const code = room.room_code ? ` (${room.room_code})` : ''
  const building = room.building ? ` · ${room.building}` : ''
  const free = typeof room.free_beds === 'number' ? ` — ${room.free_beds} free` : ''
  return `${room.name}${code}${building}${free}`
}

function scannerSessionLockKey(eventId: string): string {
  return `afc.telegram.scanner.session.v1.${eventId}`
}
function restoreScannerSessionLock(): void {
  if (!scannerEventId.value) {
    scannerSessionId.value = ''
    return
  }
  let saved = ''
  if (import.meta.client) {
    try {
      saved =
        window.localStorage.getItem(scannerSessionLockKey(scannerEventId.value)) ?? ''
    } catch {
      saved = ''
    }
  }
  if (saved && scannerSessions.value.some((session) => session.id === saved)) {
    scannerSessionId.value = saved
    return
  }
  if (saved && import.meta.client) {
    try {
      window.localStorage.removeItem(scannerSessionLockKey(scannerEventId.value))
    } catch {
      // Storage unavailable; the in-memory selection still works.
    }
  }
  if (scannerSessions.value.length === 1) {
    scannerSessionId.value = scannerSessions.value[0]?.id ?? ''
    persistScannerSessionLock()
  } else if (
    !scannerSessions.value.some((session) => session.id === scannerSessionId.value)
  ) {
    scannerSessionId.value = ''
  }
}
function persistScannerSessionLock(): void {
  if (!import.meta.client || !scannerEventId.value) return
  try {
    if (scannerSessionId.value) {
      window.localStorage.setItem(
        scannerSessionLockKey(scannerEventId.value),
        scannerSessionId.value,
      )
    } else {
      window.localStorage.removeItem(scannerSessionLockKey(scannerEventId.value))
    }
  } catch {
    // Private mode: the selection still holds for this page load.
  }
}

async function submitBadgeScan(
  rawCode: string,
  answer?: { accommodationNeeded?: boolean },
): Promise<void> {
  const code = rawCode.trim()
  if (!scannerEventId.value) {
    scannerError.value = 'Choose an event first'
    return
  }
  if (!code) {
    scannerError.value = 'Scan a badge or type its ticket code'
    return
  }
  scannerBusy.value = true
  scannerError.value = ''
  scannerResult.value = null
  scannerActionMessage.value = ''
  scannerActionError.value = ''
  scannerRoomId.value = ''
  const postScan = (
    body: Record<string, unknown>,
  ): Promise<{
    data: MiniScannerResult & Partial<MiniScannerPreview>
  }> =>
    (
      $fetch as unknown as (
        url: string,
        options: {
          method: 'POST'
          headers: Record<string, string>
          body: Record<string, unknown>
        },
      ) => Promise<{ data: MiniScannerResult & Partial<MiniScannerPreview> }>
    )('/api/telegram/mini/badge-scanner', {
      method: 'POST',
      headers: miniHeaders.value,
      body: {
        event: scannerEventId.value,
        ticket_code: code,
        ...(scannerSessionId.value ? { session_id: scannerSessionId.value } : {}),
        ...body,
      },
    })
  try {
    const selectedEvent = scannerEvents.value.find(
      (entry) => entry.id === scannerEventId.value,
    )
    if (selectedEvent?.is_residential && answer?.accommodationNeeded === undefined) {
      const previewRes = await postScan({ preview: true })
      const preview = previewRes.data
      if (preview?.cancelled) {
        scannerError.value =
          'That registration was cancelled — re-register instead of checking in'
        return
      }
      if (
        preview &&
        (preview.accommodation_needed === null ||
          preview.accommodation_needed === undefined)
      ) {
        scannerPending.value = {
          code: preview.ticket_code || code,
          attendeeName: preview.attendee_name || code,
          storedAccommodation: preview.accommodation_needed ?? null,
        }
        return
      }
    }
    const res = await postScan(
      answer?.accommodationNeeded === undefined
        ? {}
        : { accommodation_needed: answer.accommodationNeeded },
    )
    scannerPending.value = null
    scannerResult.value = res.data
    scannerTicket.value = ''
    await loadBadgeScanner()
  } catch (cause) {
    const message = submitErrorText(cause)
    await loadBadgeScanner()
    scannerError.value = message
  } finally {
    scannerBusy.value = false
  }
}

async function answerScannerAccommodation(needed: boolean): Promise<void> {
  const pending = scannerPending.value
  if (!pending) return
  scannerPending.value = null
  await submitBadgeScan(pending.code, { accommodationNeeded: needed })
}

function cancelScannerAccommodation(): void {
  scannerPending.value = null
  scannerError.value = ''
}

async function reprintScannerBadge(): Promise<void> {
  const result = scannerResult.value
  if (!result?.registration || scannerActionBusy.value) return
  scannerActionBusy.value = true
  scannerActionMessage.value = ''
  scannerActionError.value = ''
  try {
    const response = await (
      $fetch as unknown as (
        url: string,
        options: {
          method: 'POST'
          headers: Record<string, string>
          body: Record<string, unknown>
        },
      ) => Promise<{
        data: {
          message?: string
          status?: string | null
          duplicate?: boolean
        }
      }>
    )('/api/telegram/mini/badge-scanner/reprint', {
      method: 'POST',
      headers: miniHeaders.value,
      body: {
        event: scannerEventId.value,
        registration_id: result.registration,
      },
    })
    const message =
      response.data?.message ??
      (response.data?.duplicate
        ? `Badge already ${response.data?.status ?? 'queued'} in the print queue.`
        : 'Badge queued for reprint.')
    await loadBadgeScanner()
    scannerActionMessage.value = message
  } catch (cause) {
    scannerActionError.value = submitErrorText(cause)
  } finally {
    scannerActionBusy.value = false
  }
}

async function allocateScannerRoom(): Promise<void> {
  const result = scannerResult.value
  const roomId = scannerRoomId.value
  if (!result?.registration || !roomId || scannerActionBusy.value) return
  scannerActionBusy.value = true
  scannerActionMessage.value = ''
  scannerActionError.value = ''
  try {
    const response = await (
      $fetch as unknown as (
        url: string,
        options: {
          method: 'POST'
          headers: Record<string, string>
          body: Record<string, unknown>
        },
      ) => Promise<{
        data: {
          message?: string
          room?: {
            id: string
            name: string
            room_code?: string | null
            building?: string | null
          }
        }
      }>
    )('/api/telegram/mini/badge-scanner/room', {
      method: 'POST',
      headers: miniHeaders.value,
      body: {
        event: scannerEventId.value,
        registration_id: result.registration,
        room_id: roomId,
      },
    })
    if (response.data?.room && scannerResult.value) {
      scannerResult.value = {
        ...scannerResult.value,
        room: response.data.room,
        auto_allocated: false,
        room_allocation_message: null,
      }
    }
    const message = response.data?.message ?? 'Room allocation updated.'
    await loadBadgeScanner()
    scannerActionMessage.value = message
    scannerRoomId.value = ''
  } catch (cause) {
    scannerActionError.value = submitErrorText(cause)
  } finally {
    scannerActionBusy.value = false
  }
}

function scannerBadgePrintMessage(print: MiniScannerBadgePrint): string {
  if (print.error === 'ticket_missing') {
    return 'Checked in, but the ticket code is missing so no badge was queued.'
  }
  if (print.error) {
    return 'Checked in, but the badge print could not be queued. Use the print desk to retry.'
  }
  if (print.duplicate && print.status === 'printed') {
    return 'Badge already printed — ask the desk for a reprint if needed.'
  }
  if (print.duplicate) {
    return `Badge already ${print.status ?? 'queued'} in the print queue.`
  }
  if (print.queued && print.held_for_room) {
    return 'Badge queued — it will print after a room is allocated.'
  }
  if (print.queued) {
    return 'Badge queued — the print desk will print it automatically.'
  }
  return `Badge print: ${print.status ?? 'pending'}.`
}

function extractBadgeTicket(raw: string): string {
  const text = raw.trim()
  const urlMatch =
    text.match(/\/tickets\/qr\/([^/?#]+)/i) ??
    text.match(/\/api\/tickets\/qr\/([^/?#]+)/i)
  if (urlMatch?.[1]) return decodeURIComponent(urlMatch[1])
  return /^[A-Za-z0-9-]{4,64}$/.test(text) ? text : ''
}

function stopScannerCamera(): void {
  scannerCameraActive.value = false
  if (scannerTimer !== null) {
    clearTimeout(scannerTimer)
    scannerTimer = null
  }
  if (scannerStream) {
    for (const track of scannerStream.getTracks()) track.stop()
    scannerStream = null
  }
  if (scannerVideo.value) scannerVideo.value.srcObject = null
}

type BadgeQrDecoder = (
  data: Uint8ClampedArray,
  width: number,
  height: number,
) => { data: string } | null

async function startScannerCamera(): Promise<void> {
  scannerCameraError.value = ''
  if (!scannerEventId.value) {
    scannerCameraError.value = 'Choose an event first.'
    return
  }
  const Detector = (
    window as unknown as {
      BarcodeDetector?: new (o: { formats: string[] }) => {
        detect: (v: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>
      }
    }
  ).BarcodeDetector
  if (!navigator.mediaDevices?.getUserMedia) {
    scannerCameraError.value =
      'This browser cannot open the camera. Type the ticket code instead.'
    return
  }
  let jsQr: BadgeQrDecoder | null = null
  if (!Detector) {
    try {
      const module = await import('jsqr')
      jsQr = (module.default ?? module) as unknown as BadgeQrDecoder
    } catch {
      scannerCameraError.value =
        'This browser cannot scan QR codes. Type the ticket code instead.'
      return
    }
  }
  try {
    scannerStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
    })
    scannerCameraActive.value = true
    await nextTick()
    const video = scannerVideo.value
    if (!video) {
      stopScannerCamera()
      return
    }
    video.srcObject = scannerStream
    await video.play()
    const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { willReadFrequently: true })
    const tick = async (): Promise<void> => {
      if (!scannerCameraActive.value) return
      const frame = scannerVideo.value
      if (frame && frame.readyState >= 2 && frame.videoWidth > 0) {
        try {
          let raw = ''
          if (detector) {
            const codes = await detector.detect(frame)
            raw = codes.map((entry) => entry.rawValue).find((value) => value !== '') ?? ''
          } else if (jsQr && context) {
            const scale = Math.min(1, 640 / Math.max(frame.videoWidth, frame.videoHeight))
            canvas.width = Math.max(1, Math.round(frame.videoWidth * scale))
            canvas.height = Math.max(1, Math.round(frame.videoHeight * scale))
            context.drawImage(frame, 0, 0, canvas.width, canvas.height)
            const image = context.getImageData(0, 0, canvas.width, canvas.height)
            raw = jsQr(image.data, image.width, image.height)?.data ?? ''
          }
          const code = extractBadgeTicket(raw)
          if (code) {
            stopScannerCamera()
            scannerTicket.value = code
            await submitBadgeScan(code)
            return
          }
        } catch {
          // A frame the decoder cannot read is normal; keep scanning.
        }
      }
      scannerTimer = setTimeout(tick, 250)
    }
    void tick()
  } catch {
    scannerCameraError.value =
      'Camera access was blocked or unavailable. Type the ticket code instead.'
    stopScannerCamera()
  }
}
onBeforeUnmount(stopScannerCamera)

function todayLocal(): string {
  return lagosTodayKey()
}
function defaultServiceDate(serviceKey: string): string {
  if (serviceKey === 'bible_study') return lastWednesdayKey()
  if (serviceKey === 'special') return lagosTodayKey()
  return lastSundayKey()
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
  service_date: defaultServiceDate('prayer_room'),
  service_key: 'prayer_room',
  men: 0,
  women: 0,
  children: 0,
  newcomers: 0,
  central_class: false,
  combined_class: false,
  special_title: '',
  special_program: 'other',
  preacher_name: '',
  sermon_topic: '',
  youth_theme: '',
  youth_anchor: '',
  lesson_number: '',
  lesson_title: '',
  centre_id: '',
  centre_label: '',
  extended_sunday_school: false,
  salvation: 0,
  sanctification: 0,
  baptism_holy_ghost: 0,
  healing: 0,
  reanointing: 0,
  other_count: 0,
})
interface MiniAttendanceRow {
  category: string
  label: string
  male: number
  female: number
}
const attendanceRows = ref<MiniAttendanceRow[]>([])
const attendanceClasses = ref<Array<{ id: string; name: string; level?: string | null }>>(
  [],
)
const attendanceBibleCentres = ref<
  Array<{ id: string; name: string; status?: string | null }>
>([])
const attendanceMembers = ref<Array<{ id: string; name: string }>>([])
const showInactiveAttendanceCentres = ref(false)
const attendanceBibleCentreOptions = computed(() =>
  attendanceBibleCentres.value.filter(
    (centre) =>
      !(centre.status && centre.status !== 'active') ||
      showInactiveAttendanceCentres.value ||
      centre.id === attendanceForm.centre_id,
  ),
)
const attendanceSpecialProgramOptions = ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS.map(
  (value) => ({
    label: ATTENDANCE_SPECIAL_PROGRAM_LABELS[value] ?? value,
    value,
  }),
)
const attendanceSpecialDateError = computed(() =>
  attendanceForm.service_key === 'special'
    ? specialProgrammeDateError(
        attendanceForm.special_program,
        attendanceForm.service_date,
      )
    : null,
)
const hasInactiveAttendanceCentres = computed(() =>
  attendanceBibleCentres.value.some(
    (centre: { status?: string | null }) => centre.status && centre.status !== 'active',
  ),
)
interface MiniFullService {
  service_key: string
  label: string
  held: boolean
  central_class?: boolean
  combined_class?: boolean
  preacher_name?: string
  sermon_topic?: string
  lesson_number?: string
  lesson_title?: string
  youth_theme?: string
  youth_anchor?: string
  rows: MiniAttendanceRow[]
}
const FULL_SUNDAY_SERVICES: Array<{ key: string; label: string }> = [
  { key: 'prayer_room', label: 'Prayer Room' },
  { key: 'sunday_school', label: 'Adult Sunday School' },
  { key: 'elementary', label: 'Elementary Sunday School' },
  { key: 'devotional_children', label: 'Elementary Service' },
  { key: 'devotional_adults', label: 'Adults Devotional Service' },
  { key: 'bible_study', label: 'Bible Study' },
  { key: 'youth', label: 'Young People Service' },
  { key: 'revival', label: 'Evening Revival and Evangelistic Service' },
]
const fullAttendanceServices = ref<MiniFullService[]>([])
function previousWednesdayIso(iso: string): string {
  const date = new Date(`${iso}T12:00:00Z`)
  if (Number.isNaN(date.getTime())) return iso
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 4) % 7))
  return date.toISOString().slice(0, 10)
}
function resetFullAttendanceServices(): void {
  fullAttendanceServices.value = FULL_SUNDAY_SERVICES.map((def) => ({
    service_key: def.key,
    label: def.label,
    held: true,
    central_class: false,
    combined_class: false,
    preacher_name: '',
    sermon_topic: '',
    lesson_number: '',
    lesson_title: '',
    youth_theme: '',
    youth_anchor: '',
    rows: defaultAttendanceRows(def.key, { central_class: false, combined_class: false }),
  }))
}
function fullServiceTotal(service: MiniFullService): number {
  if (!service.held) return 0
  return service.rows.reduce((sum, row) => sum + attendanceRowTotal(row), 0)
}
interface MiniChildDedicationChild {
  name: string
  gender: 'male' | 'female'
}
interface MiniChildDedication {
  date_of_birth: string
  father_not_member: boolean
  father_person: string
  father_name: string
  mother_not_member: boolean
  mother_person: string
  mother_name: string
  children: MiniChildDedicationChild[]
}
const attendanceChildDedications = ref<MiniChildDedication[]>([])
function emptyAttendanceChildDedication(): MiniChildDedication {
  return {
    date_of_birth: '',
    father_not_member: false,
    father_person: '',
    father_name: '',
    mother_not_member: false,
    mother_person: '',
    mother_name: '',
    children: [{ name: '', gender: 'male' }],
  }
}
function addAttendanceChildDedication(): void {
  attendanceChildDedications.value.push(emptyAttendanceChildDedication())
}
function removeAttendanceChildDedication(index: number): void {
  attendanceChildDedications.value.splice(index, 1)
}
function addDedicationChild(entry: MiniChildDedication): void {
  entry.children.push({ name: '', gender: 'male' })
}
function removeDedicationChild(entry: MiniChildDedication, index: number): void {
  if (entry.children.length <= 1) return
  entry.children.splice(index, 1)
}
function setDedicationParent(
  entry: MiniChildDedication,
  side: 'father' | 'mother',
  personId: string,
): void {
  const member = attendanceMembers.value.find((row) => row.id === personId)
  if (side === 'father') {
    entry.father_person = personId
    if (member) entry.father_name = member.name
  } else {
    entry.mother_person = personId
    if (member) entry.mother_name = member.name
  }
}
function childDedicationPayload(): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = []
  for (const entry of attendanceChildDedications.value) {
    const children = entry.children
      .map((child) => ({ name: child.name.trim(), gender: child.gender }))
      .filter((child) => child.name !== '')
    if (children.length === 0 && !entry.date_of_birth) continue
    out.push({
      date_of_birth: entry.date_of_birth,
      father_is_member: !entry.father_not_member,
      father_person: entry.father_not_member ? null : entry.father_person || null,
      father_name: entry.father_not_member
        ? entry.father_name.trim()
        : attendanceMembers.value.find((row) => row.id === entry.father_person)?.name ||
          entry.father_name.trim(),
      mother_is_member: !entry.mother_not_member,
      mother_person: entry.mother_not_member ? null : entry.mother_person || null,
      mother_name: entry.mother_not_member
        ? entry.mother_name.trim()
        : attendanceMembers.value.find((row) => row.id === entry.mother_person)?.name ||
          entry.mother_name.trim(),
      children,
    })
  }
  return out
}
const attendancePrayerTimes = ref<[string, string]>([
  DEFAULT_PRAYER_ROOM_TIMES[0],
  DEFAULT_PRAYER_ROOM_TIMES[1],
])
function selectedAttendanceBranch():
  { id: string; name: string; prayerRoomTimes?: string[] } | undefined {
  return branches.value.find((b) => b.id === attendanceForm.branch) ?? branches.value[0]
}
function applyBranchPrayerTimes(times: unknown): void {
  if (Array.isArray(times) && times.length >= 2) {
    attendancePrayerTimes.value = resolvePrayerRoomTimes(
      String(times[0] ?? ''),
      String(times[1] ?? ''),
    )
  }
}
function defaultAttendanceRows(
  serviceKey: string,
  opts?: { central_class?: boolean; combined_class?: boolean },
): MiniAttendanceRow[] {
  const centralClass =
    opts?.central_class !== undefined
      ? opts.central_class === true
      : attendanceForm.central_class === true
  const combinedClass =
    opts?.combined_class !== undefined
      ? opts.combined_class === true
      : attendanceForm.combined_class === true
  if (serviceKey === 'sunday_school') {
    if (centralClass) {
      return [
        { category: 'adults', label: 'Adults', male: 0, female: 0 },
        { category: 'children', label: 'Children', male: 0, female: 0 },
      ]
    }
    return [
      { category: 'teachers', label: 'Teachers', male: 0, female: 0 },
      ...attendanceClasses.value
        .filter((cls) => cls.level !== 'elementary')
        .map((cls) => ({
          category: `class:${cls.id}`,
          label: cls.name,
          male: 0,
          female: 0,
        })),
    ]
  }
  if (serviceKey === 'elementary') {
    if (combinedClass) {
      return [{ category: 'children', label: 'Combined class', male: 0, female: 0 }]
    }
    const elementaryClasses = attendanceClasses.value.filter(
      (cls) => cls.level === 'elementary',
    )
    if (elementaryClasses.length > 0) {
      return elementaryClasses.map((cls) => ({
        category: `class:${cls.id}`,
        label: cls.name,
        male: 0,
        female: 0,
      }))
    }
    return [
      { category: 'children', label: 'Children', male: 0, female: 0 },
      { category: 'adults', label: 'Adults', male: 0, female: 0 },
    ]
  }
  if (serviceKey === 'prayer_room') {
    return prayerRoomRowDefs(
      attendancePrayerTimes.value[0],
      attendancePrayerTimes.value[1],
    ).map((row) => ({
      category: row.category,
      label: row.label,
      male: 0,
      female: 0,
    }))
  }
  const defs =
    ATTENDANCE_SERVICE_ROW_DEFS[serviceKey] ??
    ATTENDANCE_SERVICE_ROW_DEFS.devotional_adults ??
    []
  return defs.map((row) => ({
    category: row.category,
    label: row.label,
    male: 0,
    female: 0,
  }))
}
function resetAttendanceRows(serviceKey = attendanceForm.service_key): void {
  attendanceRows.value = defaultAttendanceRows(serviceKey)
}
function resetFullServiceRows(svc: MiniFullService): void {
  svc.preacher_name = ''
  svc.sermon_topic = ''
  svc.lesson_number = ''
  svc.lesson_title = ''
  svc.youth_theme = ''
  svc.youth_anchor = ''
  svc.rows = defaultAttendanceRows(svc.service_key, {
    central_class: svc.central_class === true,
    combined_class: svc.combined_class === true,
  })
}
interface MiniExistingAttendance {
  exists: boolean
  held?: boolean
  not_held?: boolean
  sheet_id?: string
  session_id?: string
  service_key?: string
  service_date?: string
  special_program?: string | null
  special_title?: string | null
  preacher_name?: string | null
  sermon_topic?: string | null
  lesson_number?: string | null
  lesson_title?: string | null
  youth_theme?: string | null
  youth_anchor?: string | null
  centre_id?: string | null
  rows?: MiniAttendanceRow[]
  blessings?: {
    salvation?: number
    sanctification?: number
    baptism_holy_ghost?: number
    healing?: number
    reanointing?: number
    other_count?: number
  }
  newcomer_total?: number
  newcomer_entries?: Array<{
    visitor_first_name?: string
    visitor_last_name?: string
    phone?: string
    email?: string
    age_group?: string
    address?: string
    notes?: string
  }>
  child_dedications?: unknown
  central_class?: boolean
  combined_class?: boolean
  extended_sunday_school?: boolean
}

const attendanceExistingNotice = ref('')
const attendanceLoadingExisting = ref(false)
let attendanceExistingSeq = 0
let attendanceExistingTimer: ReturnType<typeof setTimeout> | null = null

function normalizeExistingRows(rows: MiniAttendanceRow[]): MiniAttendanceRow[] {
  return rows.map((row) => ({
    category: String(row.category),
    label: String(row.label),
    male: Number(row.male ?? 0),
    female: Number(row.female ?? 0),
  }))
}

function mapExistingChildDedications(raw: unknown): MiniChildDedication[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item) => {
      const entry = item as Record<string, unknown>
      const childrenRaw = Array.isArray(entry.children) ? entry.children : []
      const children = childrenRaw.length
        ? childrenRaw.map((child) => {
            const row = child as Record<string, unknown>
            return {
              name: String(row.name ?? ''),
              gender: (row.gender === 'female' ? 'female' : 'male') as 'male' | 'female',
            }
          })
        : [{ name: '', gender: 'male' as const }]
      return {
        date_of_birth: String(entry.date_of_birth ?? ''),
        father_not_member: entry.father_is_member === false,
        father_person: String(entry.father_person ?? ''),
        father_name: String(entry.father_name ?? ''),
        mother_not_member: entry.mother_is_member === false,
        mother_person: String(entry.mother_person ?? ''),
        mother_name: String(entry.mother_name ?? ''),
        children,
      }
    })
    .filter(
      (entry) =>
        entry.date_of_birth !== '' ||
        entry.children.some((child: { name: string }) => child.name.trim() !== ''),
    )
}

function applyExistingBlessings(
  blessings: MiniExistingAttendance['blessings'] | undefined,
): void {
  attendanceForm.salvation = Number(blessings?.salvation ?? 0)
  attendanceForm.sanctification = Number(blessings?.sanctification ?? 0)
  attendanceForm.baptism_holy_ghost = Number(blessings?.baptism_holy_ghost ?? 0)
  attendanceForm.healing = Number(blessings?.healing ?? 0)
  attendanceForm.reanointing = Number(blessings?.reanointing ?? 0)
  attendanceForm.other_count = Number(blessings?.other_count ?? 0)
}

function clearAttendanceExtras(serviceKey: string): void {
  applyExistingBlessings(undefined)
  attendanceNewcomers.value = []
  attendanceChildDedications.value = []
  attendanceForm.newcomers = 0
  if (serviceKey === 'devotional_adults') {
    attendanceForm.extended_sunday_school = false
  }
  if (serviceKey === 'full_sunday') {
    attendanceForm.extended_sunday_school = false
  }
}

async function fetchExistingAttendance(
  query: Record<string, string>,
): Promise<MiniExistingAttendance> {
  const fetcher = $fetch as unknown as (
    url: string,
    options: { headers: Record<string, string>; query: Record<string, string> },
  ) => Promise<{ data: MiniExistingAttendance }>
  const res = await fetcher('/api/telegram/mini/attendance/existing', {
    headers: miniHeaders.value,
    query,
  })
  return res.data
}

function scheduleAttendanceExistingLoad(delay = 120): void {
  if (typeof attendanceExistingTimer !== 'undefined' && attendanceExistingTimer) {
    clearTimeout(attendanceExistingTimer)
  }
  attendanceExistingTimer = setTimeout(() => {
    attendanceExistingTimer = null
    void loadExistingAttendance()
  }, delay)
}

async function loadExistingAttendance(): Promise<void> {
  if (!attendanceForm.branch || !attendanceForm.service_date) return
  const seq = ++attendanceExistingSeq
  attendanceLoadingExisting.value = true
  try {
    if (attendanceForm.service_key === 'full_sunday') {
      const results = await Promise.all(
        fullAttendanceServices.value.map(async (svc) => {
          const date =
            svc.service_key === 'bible_study'
              ? previousWednesdayIso(attendanceForm.service_date)
              : attendanceForm.service_date
          const existing = await fetchExistingAttendance({
            branch: attendanceForm.branch,
            service_date: date,
            service_key: svc.service_key,
            ...(svc.service_key === 'bible_study' && attendanceForm.centre_id
              ? { centre_id: attendanceForm.centre_id }
              : {}),
          })
          return { svc, existing }
        }),
      )
      if (seq !== attendanceExistingSeq) return
      let any = false
      let devotional: MiniExistingAttendance | null = null
      for (const { svc, existing } of results) {
        if (existing.exists) {
          any = true
          svc.held = existing.held !== false
          svc.central_class = existing.central_class === true
          svc.combined_class = existing.combined_class === true
          svc.preacher_name = existing.preacher_name ?? ''
          svc.sermon_topic = existing.sermon_topic ?? ''
          svc.lesson_number = existing.lesson_number ?? ''
          svc.lesson_title = existing.lesson_title ?? ''
          svc.youth_theme = existing.youth_theme ?? ''
          svc.youth_anchor = existing.youth_anchor ?? ''
          svc.rows =
            existing.rows && existing.rows.length > 0
              ? normalizeExistingRows(existing.rows)
              : defaultAttendanceRows(svc.service_key, {
                  central_class: svc.central_class,
                  combined_class: svc.combined_class,
                })
          if (svc.service_key === 'devotional_adults') devotional = existing
        } else {
          svc.held = true
          svc.central_class = false
          svc.combined_class = false
          resetFullServiceRows(svc)
        }
      }
      if (any && devotional) {
        applyExistingBlessings(devotional.blessings)
        attendanceNewcomers.value = (devotional.newcomer_entries ?? []).map((entry) => ({
          visitor_first_name: entry.visitor_first_name ?? '',
          visitor_last_name: entry.visitor_last_name ?? '',
          phone: entry.phone ?? '',
          email: entry.email ?? '',
          age_group: entry.age_group ?? 'unknown',
          address: entry.address ?? '',
          notes: entry.notes ?? '',
        }))
        attendanceChildDedications.value = mapExistingChildDedications(
          devotional.child_dedications,
        )
        attendanceForm.extended_sunday_school = devotional.extended_sunday_school === true
      } else if (!any) {
        clearAttendanceExtras('full_sunday')
      }
      attendanceExistingNotice.value = any
        ? `Loaded existing full Sunday attendance for ${formatFriendlyDate(attendanceForm.service_date)} — saving updates it.`
        : ''
      return
    }
    const serviceKey = attendanceForm.service_key
    const existing = await fetchExistingAttendance({
      branch: attendanceForm.branch,
      service_date: attendanceForm.service_date,
      service_key: serviceKey,
      ...(serviceKey === 'bible_study' && attendanceForm.centre_id
        ? { centre_id: attendanceForm.centre_id }
        : {}),
      ...(serviceKey === 'special' && attendanceForm.special_program
        ? { special_program: attendanceForm.special_program }
        : {}),
    })
    if (seq !== attendanceExistingSeq) return
    if (!existing.exists) {
      resetAttendanceRows(serviceKey)
      attendanceForm.central_class = false
      attendanceForm.combined_class = false
      attendanceForm.preacher_name = ''
      attendanceForm.sermon_topic = ''
      attendanceForm.lesson_number = ''
      attendanceForm.lesson_title = ''
      attendanceForm.youth_theme = ''
      attendanceForm.youth_anchor = ''
      clearAttendanceExtras(serviceKey)
      attendanceExistingNotice.value = ''
      return
    }
    if (serviceKey === 'special') {
      if (existing.special_program) {
        attendanceForm.special_program = String(existing.special_program)
      }
      if (existing.special_title) {
        attendanceForm.special_title = String(existing.special_title)
      }
    }
    if (serviceKey === 'bible_study') {
      attendanceForm.centre_id = existing.centre_id ? String(existing.centre_id) : ''
      setAttendanceCentre(attendanceForm.centre_id, false)
    }
    if (serviceKey === 'sunday_school') {
      attendanceForm.central_class = existing.central_class === true
    }
    if (serviceKey === 'elementary') {
      attendanceForm.combined_class = existing.combined_class === true
    }
    if (serviceKey === 'devotional_adults') {
      attendanceForm.extended_sunday_school = existing.extended_sunday_school === true
    }
    attendanceForm.preacher_name = existing.preacher_name ?? ''
    attendanceForm.sermon_topic = existing.sermon_topic ?? ''
    attendanceForm.lesson_number = existing.lesson_number ?? ''
    attendanceForm.lesson_title = existing.lesson_title ?? ''
    attendanceForm.youth_theme = existing.youth_theme ?? ''
    attendanceForm.youth_anchor = existing.youth_anchor ?? ''
    await nextTick()
    attendanceRows.value =
      existing.rows && existing.rows.length > 0
        ? normalizeExistingRows(existing.rows)
        : defaultAttendanceRows(serviceKey)
    applyExistingBlessings(existing.blessings)
    attendanceNewcomers.value = (existing.newcomer_entries ?? []).map((entry) => ({
      visitor_first_name: entry.visitor_first_name ?? '',
      visitor_last_name: entry.visitor_last_name ?? '',
      phone: entry.phone ?? '',
      email: entry.email ?? '',
      age_group: entry.age_group ?? 'unknown',
      address: entry.address ?? '',
      notes: entry.notes ?? '',
    }))
    attendanceChildDedications.value = mapExistingChildDedications(
      existing.child_dedications,
    )
    attendanceExistingNotice.value = existing.not_held
      ? `${formatFriendlyDate(attendanceForm.service_date)} was marked not held — saving will re-open the record.`
      : `Loaded existing attendance for ${formatFriendlyDate(attendanceForm.service_date)} — saving updates it.`
  } catch {
    if (seq === attendanceExistingSeq) attendanceExistingNotice.value = ''
  } finally {
    if (seq === attendanceExistingSeq) attendanceLoadingExisting.value = false
  }
}

async function loadAttendanceClasses(): Promise<void> {
  const branch = attendanceForm.branch || branches.value[0]?.id || ''
  if (!branch) return
  try {
    const fetcher = $fetch as unknown as (
      url: string,
      options: { headers: Record<string, string>; query: Record<string, string> },
    ) => Promise<{
      data: {
        classes?: Array<{ id: string; name: string; level?: string | null }>
        bibleStudyCentres?: Array<{ id: string; name: string }>
        prayerRoomTimes?: string[]
        members?: Array<{ id: string; name: string }>
      }
    }>
    const res = await fetcher('/api/telegram/mini/attendance/options', {
      headers: miniHeaders.value,
      query: { branch },
    })
    attendanceClasses.value = res.data.classes ?? []
    attendanceBibleCentres.value = res.data.bibleStudyCentres ?? []
    attendanceMembers.value = res.data.members ?? []
    applyBranchPrayerTimes(res.data.prayerRoomTimes)
  } catch {
    attendanceClasses.value = []
    attendanceBibleCentres.value = []
    attendanceMembers.value = []
  }
  if (
    attendanceForm.centre_id &&
    !attendanceBibleCentres.value.some((c) => c.id === attendanceForm.centre_id)
  ) {
    attendanceForm.centre_id = ''
    attendanceForm.centre_label = ''
  }
  if (
    attendanceForm.service_key === 'sunday_school' ||
    attendanceForm.service_key === 'elementary' ||
    attendanceForm.service_key === 'prayer_room'
  ) {
    resetAttendanceRows(attendanceForm.service_key)
  }
  if (attendanceForm.service_key === 'full_sunday') {
    resetFullAttendanceServices()
  }
}
function setAttendanceCentre(centreId: string, reload = true): void {
  const centre = attendanceBibleCentres.value.find((c) => c.id === centreId)
  attendanceForm.centre_label = centre?.name ?? 'Church'
  if (reload) scheduleAttendanceExistingLoad()
}
function attendanceRowTotal(row: MiniAttendanceRow): number {
  return Number(row.male || 0) + Number(row.female || 0)
}
const attendanceTotalMale = computed(() =>
  attendanceRows.value.reduce((sum, row) => sum + Number(row.male || 0), 0),
)
const attendanceTotalFemale = computed(() =>
  attendanceRows.value.reduce((sum, row) => sum + Number(row.female || 0), 0),
)
const attendanceGrandTotal = computed(() =>
  attendanceRows.value.reduce((sum, row) => sum + attendanceRowTotal(row), 0),
)
const attendanceShapeHint = computed(() => {
  if (attendanceForm.service_key === 'prayer_room') {
    return `Prayer Room: Male/Female at ${attendancePrayerTimes.value[0]} and ${attendancePrayerTimes.value[1]}.`
  }
  if (attendanceForm.service_key === 'sunday_school') {
    return attendanceForm.central_class
      ? 'Adult Sunday School central class: Adults and Children, male/female.'
      : 'Adult Sunday School: Teachers and each non-elementary class, male/female.'
  }
  if (attendanceForm.service_key === 'youth') {
    return 'Youth Service: Youth, Children and Adult — each male/female.'
  }
  if (attendanceForm.service_key === 'elementary') {
    return attendanceForm.combined_class
      ? 'Elementary Sunday School: one Combined class row, male/female. Newcomers are captured below.'
      : 'Elementary Sunday School: Elementary classes, male/female (or tick Combined class). Newcomers are captured below.'
  }
  if (attendanceForm.service_key === 'bible_study') {
    return 'Bible Study: Adults and Children male/female, with the Bible Study location.'
  }
  if (attendanceForm.service_key === 'special') {
    return 'Special programme: give the programme a name/title, record attendance, blessings and newcomers below.'
  }
  return 'Adult and Children — each male/female.'
})
interface MiniAttendanceNewcomer {
  visitor_first_name: string
  visitor_last_name: string
  phone: string
  email: string
  age_group: string
  address: string
  notes: string
}
const attendanceNewcomers = ref<MiniAttendanceNewcomer[]>([])
function emptyAttendanceNewcomer(): MiniAttendanceNewcomer {
  return {
    visitor_first_name: '',
    visitor_last_name: '',
    phone: '',
    email: '',
    age_group: 'unknown',
    address: '',
    notes: '',
  }
}
function addAttendanceNewcomer(): void {
  attendanceNewcomers.value.push(emptyAttendanceNewcomer())
}
function removeAttendanceNewcomer(index: number): void {
  attendanceNewcomers.value.splice(index, 1)
}
watch(
  () => attendanceForm.service_key,
  (key: string) => {
    attendanceForm.service_date = defaultServiceDate(key)
    attendanceForm.central_class = false
    attendanceForm.combined_class = false
    attendanceForm.special_title = ''
    attendanceForm.special_program = 'other'
    attendanceForm.preacher_name = ''
    attendanceForm.sermon_topic = ''
    attendanceForm.lesson_number = ''
    attendanceForm.lesson_title = ''
    attendanceForm.youth_theme = ''
    attendanceForm.youth_anchor = ''
    attendanceForm.centre_id = ''
    attendanceForm.centre_label = ''
    resetAttendanceRows(key)
    void loadAttendanceClasses().then(() => scheduleAttendanceExistingLoad())
    if (key === 'devotional_adults') return
    attendanceForm.newcomers = 0
    attendanceForm.extended_sunday_school = false
    attendanceNewcomers.value = []
    attendanceChildDedications.value = []
    attendanceForm.salvation = 0
    attendanceForm.sanctification = 0
    attendanceForm.baptism_holy_ghost = 0
    attendanceForm.healing = 0
    attendanceForm.reanointing = 0
    attendanceForm.other_count = 0
    if (key === 'full_sunday') resetFullAttendanceServices()
  },
)
watch(
  () => attendanceForm.branch,
  () => {
    const branch = selectedAttendanceBranch()
    if (branch?.prayerRoomTimes) {
      applyBranchPrayerTimes(branch.prayerRoomTimes)
    }
    void loadAttendanceClasses().then(() => scheduleAttendanceExistingLoad())
  },
)
watch(
  () => attendanceForm.service_date,
  () => {
    scheduleAttendanceExistingLoad()
  },
)
watch(
  () => attendanceForm.central_class,
  () => {
    if (attendanceForm.service_key === 'sunday_school') {
      resetAttendanceRows('sunday_school')
    }
  },
)
watch(
  () => attendanceForm.combined_class,
  () => {
    if (attendanceForm.service_key === 'elementary') {
      resetAttendanceRows('elementary')
    }
  },
)
resetAttendanceRows(attendanceForm.service_key)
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
interface MiniPickedPhoto {
  file: File
  previewUrl: string
}
const MINI_PHOTO_MAX_EDGE = 2000
const MINI_PHOTO_MAX_BYTES = 15 * 1024 * 1024
const quarterlyPhotos = ref<MiniPickedPhoto[]>([])
const quarterlyPhotoInput = ref<HTMLInputElement | null>(null)
const quarterlyPhotoError = ref('')
const quarterlyPickBusy = ref(false)
const MAX_QUARTERLY_PHOTOS = 6

function releasePickedPhotos(rows: MiniPickedPhoto[]): void {
  for (const row of rows) URL.revokeObjectURL(row.previewUrl)
}

function miniPhotoPickError(
  picked: File[],
  currentCount: number,
  existingCount: number,
  maxPhotos: number,
): string {
  const remaining = Math.max(0, maxPhotos - existingCount)
  if (currentCount + picked.length > remaining) {
    return remaining > 0
      ? `Attach at most ${remaining} more photo${remaining === 1 ? '' : 's'}.`
      : 'This report already has 6 photos. Remove one first.'
  }
  if (picked.some((file) => !file.type.startsWith('image/'))) {
    return 'Photos must be image files.'
  }
  if (picked.some((file) => file.size > MINI_PHOTO_MAX_BYTES)) {
    return 'Each photo must be 15 MB or smaller.'
  }
  return ''
}

async function compressMiniPhoto(file: File): Promise<File> {
  if (
    typeof document === 'undefined' ||
    typeof createImageBitmap !== 'function' ||
    file.type === 'image/gif' ||
    file.size <= 350 * 1024
  ) {
    return file
  }
  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(file)
    const scale = Math.min(1, MINI_PHOTO_MAX_EDGE / Math.max(bitmap.width, bitmap.height))
    if (scale === 1 && file.size <= 1.5 * 1024 * 1024) return file
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) return file
    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', 0.82),
    )
    if (!blob || blob.size >= file.size) return file
    const name = file.name.replace(/\.[^.]+$/, '') || 'photo'
    return new File([blob], `${name}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    })
  } catch {
    return file
  } finally {
    bitmap?.close()
  }
}

async function prepareMiniPhotos(picked: File[]): Promise<MiniPickedPhoto[]> {
  const prepared: MiniPickedPhoto[] = []
  for (const file of picked) {
    const compressed = await compressMiniPhoto(file)
    prepared.push({
      file: compressed,
      previewUrl: URL.createObjectURL(compressed),
    })
  }
  return prepared
}

async function acceptMiniPhotoPick(
  input: HTMLInputElement,
  picked: File[],
  existingCount: number,
  current: MiniPickedPhoto[],
  maxPhotos: number,
  setError: (message: string) => void,
  setBusy: (busy: boolean) => void,
): Promise<MiniPickedPhoto[]> {
  const error = miniPhotoPickError(picked, current.length, existingCount, maxPhotos)
  setError(error)
  if (error || picked.length === 0) {
    input.value = ''
    return current
  }
  setBusy(true)
  try {
    const prepared = await prepareMiniPhotos(picked)
    input.value = ''
    return [...current, ...prepared]
  } catch {
    input.value = ''
    setError('Could not prepare one of the photos. Try another image.')
    return current
  } finally {
    setBusy(false)
  }
}

function chooseQuarterlyPhotos(): void {
  quarterlyPhotoInput.value?.click()
}
async function onQuarterlyPhotoPick(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const picked = Array.from(input.files ?? [])
  quarterlyPhotoError.value = ''
  quarterlyPhotos.value = await acceptMiniPhotoPick(
    input,
    picked,
    quarterlyExistingPhotos.value.length,
    quarterlyPhotos.value,
    MAX_QUARTERLY_PHOTOS,
    (message) => {
      quarterlyPhotoError.value = message
    },
    (busy) => {
      quarterlyPickBusy.value = busy
    },
  )
}
function removeQuarterlyPhoto(index: number): void {
  const removed = quarterlyPhotos.value[index]
  if (removed) URL.revokeObjectURL(removed.previewUrl)
  quarterlyPhotos.value = quarterlyPhotos.value.filter(
    (_item: MiniPickedPhoto, position: number) => position !== index,
  )
}
interface MiniReportPhoto {
  id: string
  filename: string | null
  mime_type: string | null
  size_bytes: number | null
  created_at: string | null
  url: string
  previewUrl?: string
}
const MAX_YOUTH_PHOTOS = 6
const youthPhotos = ref<MiniPickedPhoto[]>([])
const youthPhotoInput = ref<HTMLInputElement | null>(null)
const youthPhotoError = ref('')
const youthPickBusy = ref(false)
const youthExistingPhotos = ref<MiniReportPhoto[]>([])
const youthLoading = ref(false)
const youthLoadError = ref('')
const youthEditingId = ref('')
const quarterlyExistingPhotos = ref<MiniReportPhoto[]>([])
const quarterlyLoading = ref(false)
const quarterlyLoadError = ref('')
const quarterlyEditingId = ref('')
const quarterlyPhotoBusy = ref(false)
let quarterlyLoadSeq = 0
let youthLoadSeq = 0

const YOUTH_COUNT_FIELDS = [
  'youth_services_count',
  'youth_attendance_total',
  'prayer_meetings_count',
  'prayer_attendance_total',
  'outreach_count',
  'souls_won',
  'follow_ups',
  'campus_fellowships_count',
  'campus_student_attendance',
  'revivals_count',
] as const
const YOUTH_TEXT_FIELDS = [
  'outreach_types',
  'campuses_covered',
  'major_activities',
  'special_programs',
  'youth_initiatives',
  'challenges',
  'achievements',
  'next_month_plans',
] as const

function releaseMiniPhotoPreviews(rows: MiniReportPhoto[]): void {
  for (const row of rows) {
    if (row.previewUrl) URL.revokeObjectURL(row.previewUrl)
  }
}
async function loadMiniPhotoPreviews(
  rows: MiniReportPhoto[],
): Promise<MiniReportPhoto[]> {
  return Promise.all(
    rows.map(async (row) => {
      try {
        const res = await fetch(row.url, { headers: miniHeaders.value })
        if (!res.ok) return row
        return { ...row, previewUrl: URL.createObjectURL(await res.blob()) }
      } catch {
        return row
      }
    }),
  )
}
async function deleteMiniReportPhoto(photo: MiniReportPhoto): Promise<void> {
  const fetcher = $fetch as unknown as (
    url: string,
    options: { method: 'DELETE'; headers: Record<string, string> },
  ) => Promise<unknown>
  await fetcher(photo.url, { method: 'DELETE', headers: miniHeaders.value })
}
async function loadQuarterlyReport(): Promise<void> {
  if (!miniHeaders.value['x-telegram-init-data']) return
  if (!quarterlyForm.branch || !quarterlyForm.quarter) return
  const seq = ++quarterlyLoadSeq
  quarterlyLoading.value = true
  quarterlyLoadError.value = ''
  quarterlyEditingId.value = ''
  Object.assign(quarterlyForm, {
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
  releaseMiniPhotoPreviews(quarterlyExistingPhotos.value)
  quarterlyExistingPhotos.value = []
  try {
    const payload = await fetchMini<{
      report: Record<string, unknown> | null
      photos: MiniReportPhoto[]
    }>('/api/telegram/mini/quarterly-report', {
      branch: quarterlyForm.branch,
      quarter: quarterlyForm.quarter,
    })
    if (seq !== quarterlyLoadSeq) return
    const report = payload.report
    quarterlyEditingId.value = report?.id ? String(report.id) : ''
    Object.assign(quarterlyForm, {
      worship_activities: String(report?.worship_activities ?? ''),
      special_programs: String(report?.special_programs ?? ''),
      outreach_evangelism: String(report?.outreach_evangelism ?? ''),
      welfare_followup: String(report?.welfare_followup ?? ''),
      member_care: String(report?.member_care ?? ''),
      infrastructure_status: String(report?.infrastructure_status ?? ''),
      ongoing_projects: String(report?.ongoing_projects ?? ''),
      recent_projects: String(report?.recent_projects ?? ''),
      challenges: String(report?.challenges ?? ''),
      next_quarter_plan: String(report?.next_quarter_plan ?? ''),
      testimony: String(report?.testimony ?? ''),
      other_notes: String(report?.other_notes ?? ''),
    })
    releaseMiniPhotoPreviews(quarterlyExistingPhotos.value)
    const loaded = await loadMiniPhotoPreviews(payload.photos ?? [])
    if (seq !== quarterlyLoadSeq) {
      releaseMiniPhotoPreviews(loaded)
      return
    }
    quarterlyExistingPhotos.value = loaded
  } catch (cause) {
    if (seq === quarterlyLoadSeq) quarterlyLoadError.value = submitErrorText(cause)
  } finally {
    if (seq === quarterlyLoadSeq) quarterlyLoading.value = false
  }
}
async function deleteQuarterlyExistingPhoto(photo: MiniReportPhoto): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    !window.confirm(`Remove ${photo.filename ?? 'this photo'}?`)
  ) {
    return
  }
  quarterlyPhotoBusy.value = true
  quarterlyLoadError.value = ''
  try {
    await deleteMiniReportPhoto(photo)
    await loadQuarterlyReport()
  } catch (cause) {
    quarterlyLoadError.value = submitErrorText(cause)
  } finally {
    quarterlyPhotoBusy.value = false
  }
}
async function loadYouthReport(): Promise<void> {
  if (!miniHeaders.value['x-telegram-init-data']) return
  if (!youthForm.branch || !youthForm.report_month) return
  const seq = ++youthLoadSeq
  youthLoading.value = true
  youthLoadError.value = ''
  youthEditingId.value = ''
  youthForm.youth_service_held = true
  youthForm.prayer_meeting_held = true
  youthForm.outreach_held = false
  {
    const record = youthForm as unknown as Record<string, unknown>
    for (const key of YOUTH_COUNT_FIELDS) record[key] = 0
    for (const key of YOUTH_TEXT_FIELDS) record[key] = ''
  }
  releaseMiniPhotoPreviews(youthExistingPhotos.value)
  youthExistingPhotos.value = []
  try {
    const payload = await fetchMini<{
      report: Record<string, unknown> | null
      photos: MiniReportPhoto[]
    }>('/api/telegram/mini/youth-report', {
      branch: youthForm.branch,
      month: youthForm.report_month,
    })
    if (seq !== youthLoadSeq) return
    const report = payload.report
    youthEditingId.value = report?.id ? String(report.id) : ''
    youthForm.youth_service_held = report ? Boolean(report.youth_service_held) : true
    youthForm.prayer_meeting_held = report ? Boolean(report.prayer_meeting_held) : true
    youthForm.outreach_held = report ? Boolean(report.outreach_held) : false
    const record = youthForm as unknown as Record<string, unknown>
    for (const key of YOUTH_COUNT_FIELDS) {
      record[key] = report ? Number(report[key] ?? 0) : 0
    }
    for (const key of YOUTH_TEXT_FIELDS) {
      record[key] = report ? String(report[key] ?? '') : ''
    }
    releaseMiniPhotoPreviews(youthExistingPhotos.value)
    const loaded = await loadMiniPhotoPreviews(payload.photos ?? [])
    if (seq !== youthLoadSeq) {
      releaseMiniPhotoPreviews(loaded)
      return
    }
    youthExistingPhotos.value = loaded
  } catch (cause) {
    if (seq === youthLoadSeq) youthLoadError.value = submitErrorText(cause)
  } finally {
    if (seq === youthLoadSeq) youthLoading.value = false
  }
}
async function deleteYouthExistingPhoto(photo: MiniReportPhoto): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    !window.confirm(`Remove ${photo.filename ?? 'this photo'}?`)
  ) {
    return
  }
  youthLoadError.value = ''
  try {
    await deleteMiniReportPhoto(photo)
    await loadYouthReport()
  } catch (cause) {
    youthLoadError.value = submitErrorText(cause)
  }
}
function chooseYouthPhotos(): void {
  youthPhotoInput.value?.click()
}
async function onYouthPhotoPick(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const picked = Array.from(input.files ?? [])
  youthPhotoError.value = ''
  youthPhotos.value = await acceptMiniPhotoPick(
    input,
    picked,
    youthExistingPhotos.value.length,
    youthPhotos.value,
    MAX_YOUTH_PHOTOS,
    (message) => {
      youthPhotoError.value = message
    },
    (busy) => {
      youthPickBusy.value = busy
    },
  )
}
function removeYouthPhoto(index: number): void {
  const removed = youthPhotos.value[index]
  if (removed) URL.revokeObjectURL(removed.previewUrl)
  youthPhotos.value = youthPhotos.value.filter(
    (_item: MiniPickedPhoto, position: number) => position !== index,
  )
}
const avsLocations = ref<
  Array<{
    id: string
    name: string
    branch_name?: string | null
    has_coordinates?: boolean
  }>
>([])
const avsLocationsLoading = ref(false)
const avsLocationsError = ref('')
const avsLocationsLoaded = ref(false)
const settingSchoolLocation = ref(false)
const schoolLocationMessage = ref('')
const schoolLocationError = ref('')
const avsForm = reactive({
  location: '',
  week_start: outreachWeekStartKey(new Date()),
  visited: true,
  nothing_to_report: false,
  challenges: '',
  victories: '',
  notes: '',
})
const selectedAvsLocation = computed(
  () => avsLocations.value.find((row) => row.id === avsForm.location) ?? null,
)
const feedbackForm = reactive({
  event: '',
  branch: '',
  rating: 5,
  message: '',
  contact: '',
  answers: {} as Record<string, unknown>,
})
const branches = computed<
  Array<{ id: string; name: string; prayerRoomTimes?: string[] }>
>(() => data.value?.branches ?? [])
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
  ensureAttendeeEventDefault()
}

const selectedFeedbackEvent = computed<MiniFeedbackEvent | null>(
  () => feedbackEvents.value.find((e) => e.id === feedbackForm.event) ?? null,
)
watch(
  () => feedbackForm.event,
  () => {
    feedbackForm.answers = {}
  },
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
    options: { headers: Record<string, string>; query?: Record<string, unknown> },
  ) => Promise<{ data: MiniData }>
  const res = await fetcher('/api/telegram/mini', {
    headers: miniHeaders.value,
    query: { _ts: Date.now() },
  })
  data.value = res.data
  ensureFormDefaults()
  syncSectionState()
}
async function refreshFromDashboard(): Promise<void> {
  submitError.value = ''
  try {
    await refreshMini()
    if (activeTab.value === 'profile') {
      await loadProfile()
      await loadManagementTeam()
    }
    if (activeTab.value === 'leave') await loadLeave()
    if (activeTab.value === 'departments') await loadTelegramDepartments()
    if (activeTab.value === 'attendee_updates') await loadAttendeeUpdates()
    if (activeTab.value === 'attendee_resources') await loadAttendeeResources()
  } catch (cause) {
    submitError.value = submitErrorText(cause)
  }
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

function miniNewcomerPayload(): Array<Record<string, unknown>> {
  return attendanceNewcomers.value
    .filter((entry) => entry.visitor_first_name.trim() && entry.visitor_last_name.trim())
    .map((entry) => ({
      visitor_first_name: entry.visitor_first_name.trim(),
      visitor_last_name: entry.visitor_last_name.trim(),
      phone: entry.phone.trim() || undefined,
      email: entry.email.trim() || undefined,
      age_group: entry.age_group,
      address: entry.address.trim() || undefined,
      notes: entry.notes.trim() || undefined,
    }))
}

function miniBlessingsPayload() {
  return {
    salvation: Number(attendanceForm.salvation || 0),
    sanctification: Number(attendanceForm.sanctification || 0),
    baptism_holy_ghost: Number(attendanceForm.baptism_holy_ghost || 0),
    healing: Number(attendanceForm.healing || 0),
    reanointing: Number(attendanceForm.reanointing || 0),
    other_count: Number(attendanceForm.other_count || 0),
  }
}

async function submitFullSundayAttendance(): Promise<void> {
  const prayerCentre = attendanceBibleCentres.value.find(
    (centre) => centre.id === attendanceForm.centre_id,
  )
  const servicePayloads = fullAttendanceServices.value.map((svc) => ({
    ...svc,
    rows: svc.rows.map((row) => ({
      category: row.category,
      label: row.label,
      male: Number(row.male || 0),
      female: Number(row.female || 0),
    })),
  }))
  const blessings = miniBlessingsPayload()
  const blessingsTotal =
    blessings.salvation +
    blessings.sanctification +
    blessings.baptism_holy_ghost +
    blessings.healing +
    blessings.reanointing +
    blessings.other_count
  const newcomerEntries = miniNewcomerPayload()
  const dedications = childDedicationPayload()
  const dedicationCount = dedications.reduce(
    (sum, row) => sum + ((row.children as unknown[])?.length ?? 0),
    0,
  )
  const sermonServiceKeys = ['devotional_children', 'devotional_adults', 'revival']
  const lessonServiceKeys = ['sunday_school', 'elementary']
  const summaryLines = [
    `Date: ${formatFriendlyDate(attendanceForm.service_date)}`,
    ...servicePayloads.map((svc) => {
      const male = svc.rows.reduce((sum, row) => sum + Number(row.male || 0), 0)
      const female = svc.rows.reduce((sum, row) => sum + Number(row.female || 0), 0)
      return `• ${svc.label}: ${svc.held ? male + female : 0} (Male ${svc.held ? male : 0} · Female ${svc.held ? female : 0})`
    }),
    ...servicePayloads
      .filter(
        (svc) =>
          sermonServiceKeys.includes(svc.service_key) &&
          ((svc.preacher_name ?? '').trim() || (svc.sermon_topic ?? '').trim()),
      )
      .map(
        (svc) =>
          `• ${svc.label} Preacher: ${(svc.preacher_name ?? '').trim() || '—'} · Topic: ${(svc.sermon_topic ?? '').trim() || '—'}`,
      ),
    ...servicePayloads
      .filter(
        (svc) =>
          lessonServiceKeys.includes(svc.service_key) &&
          ((svc.lesson_number ?? '').trim() || (svc.lesson_title ?? '').trim()),
      )
      .map((svc) => {
        const number = (svc.lesson_number ?? '').trim()
        const title = (svc.lesson_title ?? '').trim()
        return `• ${svc.label}: ${number ? `Lesson ${number}` : 'Lesson'}${title ? ` — ${title}` : ''}`
      }),
    `Blessings: ${blessingsTotal}`,
    `Newcomers: ${newcomerEntries.length}`,
    `Child dedications: ${dedicationCount}`,
  ]
  for (let index = 0; index < servicePayloads.length; index += 1) {
    const svc = servicePayloads[index]!
    const isBibleStudy = svc.service_key === 'bible_study'
    const isLast = index === servicePayloads.length - 1
    await postMini('/api/telegram/mini/attendance', {
      branch: attendanceForm.branch,
      service_date: isBibleStudy
        ? previousWednesdayIso(attendanceForm.service_date)
        : attendanceForm.service_date,
      service_key: svc.service_key,
      men: 0,
      women: 0,
      children: 0,
      newcomers: newcomerEntries.length,
      total: 0,
      ...(svc.service_key === 'devotional_adults' ? blessings : {}),
      special_title: '',
      special_note: isBibleStudy ? `Bible Study — ${prayerCentre?.name ?? 'Church'}` : '',
      special_program: 'other',
      youth_theme:
        svc.service_key === 'youth'
          ? (svc.youth_theme ?? '').trim() || undefined
          : undefined,
      youth_anchor:
        svc.service_key === 'youth'
          ? (svc.youth_anchor ?? '').trim() || undefined
          : undefined,
      preacher_name: sermonServiceKeys.includes(svc.service_key)
        ? (svc.preacher_name ?? '').trim() || undefined
        : undefined,
      sermon_topic: sermonServiceKeys.includes(svc.service_key)
        ? (svc.sermon_topic ?? '').trim() || undefined
        : undefined,
      lesson_number: lessonServiceKeys.includes(svc.service_key)
        ? (svc.lesson_number ?? '').trim() || undefined
        : undefined,
      lesson_title: lessonServiceKeys.includes(svc.service_key)
        ? (svc.lesson_title ?? '').trim() || undefined
        : undefined,
      centre_id:
        isBibleStudy && attendanceForm.centre_id ? attendanceForm.centre_id : null,
      centre_label: isBibleStudy ? (prayerCentre?.name ?? 'Church') : null,
      central_class: svc.service_key === 'sunday_school' && svc.central_class === true,
      combined_class: svc.service_key === 'elementary' && svc.combined_class === true,
      extended_sunday_school:
        svc.service_key === 'devotional_adults' &&
        attendanceForm.extended_sunday_school === true,
      rows: svc.held ? svc.rows : [],
      newcomer_entries:
        svc.service_key === 'devotional_adults' ? newcomerEntries : undefined,
      child_dedications:
        svc.service_key === 'devotional_adults' ? dedications : undefined,
      notify: isLast,
      full_sunday: isLast,
      summary_lines: isLast ? summaryLines : undefined,
    })
  }
}

async function submitAttendance(): Promise<void> {
  submitMessage.value = ''
  submitError.value = ''
  if (attendanceSpecialDateError.value) {
    submitError.value = attendanceSpecialDateError.value
    return
  }
  submitting.value = true
  try {
    if (attendanceForm.service_key === 'full_sunday') {
      await submitFullSundayAttendance()
      submitMessage.value = 'Full Sunday attendance saved ✓'
      attendanceNewcomers.value = []
      attendanceChildDedications.value = []
      await refreshMini()
      return
    }
    const prayerCentre = attendanceBibleCentres.value.find(
      (centre) => centre.id === attendanceForm.centre_id,
    )
    const specialLabel =
      ATTENDANCE_SPECIAL_PROGRAM_LABELS[attendanceForm.special_program] ??
      attendanceForm.special_program
    await postMini('/api/telegram/mini/attendance', {
      ...attendanceForm,
      service_date: attendanceForm.service_date,
      special_title:
        attendanceForm.service_key === 'special'
          ? attendanceForm.special_title.trim() || specialLabel
          : '',
      special_program:
        attendanceForm.service_key === 'special'
          ? attendanceForm.special_program
          : undefined,
      centre_id:
        attendanceForm.service_key === 'bible_study' && attendanceForm.centre_id
          ? attendanceForm.centre_id
          : null,
      centre_label:
        attendanceForm.service_key === 'bible_study'
          ? (prayerCentre?.name ?? 'Church')
          : null,
      central_class:
        attendanceForm.service_key === 'sunday_school' &&
        attendanceForm.central_class === true,
      combined_class:
        attendanceForm.service_key === 'elementary' &&
        attendanceForm.combined_class === true,
      rows: attendanceRows.value.map((row) => ({
        category: row.category,
        label: row.label,
        male: Number(row.male || 0),
        female: Number(row.female || 0),
      })),
      newcomer_entries: miniNewcomerPayload(),
      child_dedications:
        attendanceForm.service_key === 'devotional_adults'
          ? childDedicationPayload()
          : undefined,
    })
    submitMessage.value = 'Attendance saved ✓'
    attendanceNewcomers.value = []
    if (attendanceForm.service_key === 'devotional_adults') {
      attendanceChildDedications.value = []
    }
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
    const payload = { ...youthForm }
    const photoCount = youthPhotos.value.length
    const wasUpdate = Boolean(youthEditingId.value)
    if (photoCount > 0) {
      const form = new FormData()
      form.append('payload', JSON.stringify(payload))
      for (const item of youthPhotos.value) form.append('photos', item.file)
      const fetcher = $fetch as unknown as (
        url: string,
        options: {
          method: 'POST'
          headers: Record<string, string>
          body: FormData
        },
      ) => Promise<unknown>
      await fetcher('/api/telegram/mini/youth-report', {
        method: 'POST',
        headers: miniHeaders.value,
        body: form,
      })
    } else {
      await postMini('/api/telegram/mini/youth-report', payload)
    }
    releasePickedPhotos(youthPhotos.value)
    youthPhotos.value = []
    youthPhotoError.value = ''
    submitMessage.value =
      photoCount > 0
        ? `Youth monthly report ${wasUpdate ? 'updated' : 'submitted'} with ${photoCount} photo${photoCount === 1 ? '' : 's'} ✓`
        : `Youth monthly report ${wasUpdate ? 'updated' : 'submitted'} ✓`
    await refreshMini()
    await loadYouthReport()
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
    const payload = { ...quarterlyForm }
    const photoCount = quarterlyPhotos.value.length
    const wasUpdate = Boolean(quarterlyEditingId.value)
    if (photoCount > 0) {
      const form = new FormData()
      form.append('payload', JSON.stringify(payload))
      for (const item of quarterlyPhotos.value) form.append('photos', item.file)
      const fetcher = $fetch as unknown as (
        url: string,
        options: {
          method: 'POST'
          headers: Record<string, string>
          body: FormData
        },
      ) => Promise<unknown>
      await fetcher('/api/telegram/mini/quarterly-report', {
        method: 'POST',
        headers: miniHeaders.value,
        body: form,
      })
    } else {
      await postMini('/api/telegram/mini/quarterly-report', payload)
    }
    releasePickedPhotos(quarterlyPhotos.value)
    quarterlyPhotos.value = []
    quarterlyPhotoError.value = ''
    submitMessage.value =
      photoCount > 0
        ? `Church quarterly report ${wasUpdate ? 'updated' : 'submitted'} with ${photoCount} photo${photoCount === 1 ? '' : 's'} ✓`
        : `Church quarterly report ${wasUpdate ? 'updated' : 'submitted'} ✓`
    await refreshMini()
    await loadQuarterlyReport()
  } catch (cause) {
    submitError.value = submitErrorText(cause)
  } finally {
    submitting.value = false
  }
}

async function loadAvsLocations(): Promise<void> {
  if (avsLocationsLoaded.value || avsLocationsLoading.value) return
  avsLocationsLoading.value = true
  avsLocationsError.value = ''
  try {
    const payload = await fetchMini<{
      locations: Array<{
        id: string
        name: string
        branch_name?: string | null
        has_coordinates?: boolean
      }>
      default_week?: string
      secretary_name?: string
    }>('/api/telegram/mini/avs-weekly-report')
    avsLocations.value = payload.locations ?? []
    if (payload.default_week && !avsForm.week_start) {
      avsForm.week_start = payload.default_week
    }
    if (!avsForm.location && avsLocations.value[0]) {
      avsForm.location = avsLocations.value[0].id
    }
    avsLocationsLoaded.value = true
  } catch (cause) {
    avsLocationsError.value = submitErrorText(cause)
  } finally {
    avsLocationsLoading.value = false
  }
}

async function setSelectedSchoolLocation(): Promise<void> {
  const location = selectedAvsLocation.value
  if (!location) return
  settingSchoolLocation.value = true
  schoolLocationMessage.value = ''
  schoolLocationError.value = ''
  try {
    const coords = await getPhoneLocation()
    await postMini('/api/telegram/mini/coordinates', {
      kind: 'school',
      id: location.id,
      latitude: coords.latitude,
      longitude: coords.longitude,
    })
    location.has_coordinates = true
    schoolLocationMessage.value = `${location.name} location saved from your phone.`
  } catch (cause) {
    schoolLocationError.value =
      cause instanceof Error ? cause.message : submitErrorText(cause)
  } finally {
    settingSchoolLocation.value = false
  }
}

async function submitAvsWeeklyReport(): Promise<void> {
  submitting.value = true
  submitMessage.value = ''
  submitError.value = ''
  try {
    if (!avsForm.location) {
      submitError.value = 'Choose the school / outreach location.'
      return
    }
    await postMini('/api/telegram/mini/avs-weekly-report', {
      location: avsForm.location,
      week_start: avsForm.week_start,
      visited: avsForm.visited,
      nothing_to_report: avsForm.nothing_to_report,
      challenges: avsForm.challenges.trim() || null,
      victories: avsForm.victories.trim() || null,
      notes: avsForm.notes.trim() || null,
    })
    submitMessage.value = 'AVS weekly report submitted ✓'
    avsForm.challenges = ''
    avsForm.victories = ''
    avsForm.notes = ''
    avsForm.nothing_to_report = false
  } catch (cause) {
    submitError.value = submitErrorText(cause)
  } finally {
    submitting.value = false
  }
}

function feedbackAnswerFilled(value: unknown): boolean {
  if (Array.isArray(value)) return value.some((entry) => String(entry).trim() !== '')
  if (typeof value === 'boolean') return true
  return value !== undefined && value !== null && String(value).trim() !== ''
}
function setFeedbackAnswer(key: string, value: unknown): void {
  feedbackForm.answers = { ...feedbackForm.answers, [key]: value }
}
function toggleFeedbackMulti(key: string, option: string): void {
  const current = Array.isArray(feedbackForm.answers[key])
    ? [...(feedbackForm.answers[key] as string[])]
    : []
  const index = current.indexOf(option)
  if (index >= 0) current.splice(index, 1)
  else current.push(option)
  setFeedbackAnswer(key, current)
}
function feedbackMultiSelected(key: string, option: string): boolean {
  const value = feedbackForm.answers[key]
  return Array.isArray(value) && value.includes(option)
}
function feedbackEventValue(event: Event): string {
  return (event.target as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement)
    .value
}
async function submitFeedback(): Promise<void> {
  submitting.value = true
  submitMessage.value = ''
  submitError.value = ''
  const questions = selectedFeedbackEvent.value?.feedbackQuestions ?? []
  const missing = questions.filter(
    (question) =>
      question.required === true &&
      !feedbackAnswerFilled(feedbackForm.answers[question.key]),
  )
  if (missing.length > 0) {
    submitError.value = `Please answer: ${missing
      .map((question) => question.label)
      .join(', ')}.`
    submitting.value = false
    return
  }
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
const ssDate = ref(defaultServiceDate('sunday_school'))
const ssClasses = ref<
  Array<{
    id: string
    name: string
    level: string | null
    gender: string | null
    language: string | null
    age_min: number | null
    age_max: number | null
    registerId: string | null
    teacher_person: string | null
    teacher_assistant_person: string | null
    combined_class: boolean
    extended_into_devotional: boolean
    teacher_name: string | null
    assistant_name: string | null
    students: Array<{ id: string; name: string; present: boolean }>
  }>
>([])
const ssTeachers = ref<Array<{ id: string; name: string; worker_roles: string[] }>>([])
const ssClassId = ref('')
const ssTeacherId = ref('')
const ssAssistantId = ref('')
const ssCombinedClass = ref(false)
const ssExtendedDevotional = ref(false)
const ssPresent = ref<Record<string, boolean>>({})
const ssShowNewClass = ref(false)
const ssNewClassSaving = ref(false)
const ssNewClassError = ref('')
const ssNewClass = reactive({
  class_name: '',
  branch: '',
  level: 'elementary',
  age_min: '2',
  age_max: String(ELEMENTARY_MAX_AGE),
  language: 'english',
  gender: 'all',
  combined_class: false,
  extended_into_devotional: false,
})
watch(
  () => ssNewClass.level,
  (level: string, oldLevel: string) => {
    if (level === oldLevel) return
    if (level === 'junior') {
      ssNewClass.age_min = '13'
      ssNewClass.age_max = '17'
    } else if (level === 'senior') {
      ssNewClass.age_min = '18'
      ssNewClass.age_max = ''
    } else {
      ssNewClass.age_min = '2'
      ssNewClass.age_max = String(ELEMENTARY_MAX_AGE)
    }
  },
)
const ssEnrolSearch = ref('')
const ssEnrolPool = ref<
  Array<{
    id: string
    display_name: string
    age: number | null
    gender: string | null
    branch_name: string | null
  }>
>([])
const ssEnrolLoading = ref(false)
const ssEnrolError = ref('')
const ssEnrolMessage = ref('')
const ssEnrolBusy = ref('')
let ssEnrolTimer: ReturnType<typeof setTimeout> | undefined
const ssSelectedClass = computed(
  () => ssClasses.value.find((c) => c.id === ssClassId.value) ?? null,
)
const ssTeacherOptions = computed(() => {
  const options = ssTeachers.value.map((teacher) => ({
    label: teacher.name,
    value: teacher.id,
  }))
  const current = ssSelectedClass.value
  if (
    current?.teacher_person &&
    current.teacher_name &&
    !options.some((option) => option.value === current.teacher_person)
  ) {
    options.unshift({ label: current.teacher_name, value: current.teacher_person })
  }
  return options
})
const ssAssistantOptions = computed(() => {
  const options = ssTeachers.value.map((teacher) => ({
    label: teacher.name,
    value: teacher.id,
  }))
  const current = ssSelectedClass.value
  if (
    current?.teacher_assistant_person &&
    current.assistant_name &&
    !options.some((option) => option.value === current.teacher_assistant_person)
  ) {
    options.unshift({
      label: current.assistant_name,
      value: current.teacher_assistant_person,
    })
  }
  return options
})
async function loadSundaySchool(): Promise<void> {
  ssLoading.value = true
  ssError.value = ''
  try {
    if (!ssBranch.value) ssBranch.value = branches.value[0]?.id ?? ''
    const fetcher = $fetch as unknown as (
      url: string,
      options: { headers: Record<string, string>; query: Record<string, string> },
    ) => Promise<{
      data: {
        classes: typeof ssClasses.value
        teachers?: typeof ssTeachers.value
      }
    }>
    const res = await fetcher('/api/telegram/mini/sunday-school', {
      headers: miniHeaders.value,
      query: { branch: ssBranch.value, date: ssDate.value },
    })
    ssClasses.value = (res.data.classes ?? []).map((cls) => ({
      ...cls,
      gender: cls.gender ?? 'all',
      language: cls.language ?? null,
      age_min: cls.age_min ?? null,
      age_max: cls.age_max ?? null,
      teacher_person: cls.teacher_person ?? null,
      teacher_assistant_person: cls.teacher_assistant_person ?? null,
      combined_class: cls.combined_class === true,
      extended_into_devotional: cls.extended_into_devotional === true,
    }))
    ssTeachers.value = res.data.teachers ?? []
    if (!ssBranch.value) ssBranch.value = branches.value[0]?.id ?? ''
    if (!ssNewClass.branch || !branches.value.some((b) => b.id === ssNewClass.branch)) {
      ssNewClass.branch = ssBranch.value
    }
    if (!ssClasses.value.some((c) => c.id === ssClassId.value))
      ssClassId.value = ssClasses.value[0]?.id ?? ''
    const selected = ssClasses.value.find((c) => c.id === ssClassId.value)
    ssTeacherId.value = selected?.teacher_person ?? ''
    ssAssistantId.value = selected?.teacher_assistant_person ?? ''
    ssCombinedClass.value = selected?.combined_class === true
    ssExtendedDevotional.value = selected?.extended_into_devotional === true
    const map: Record<string, boolean> = {}
    for (const student of selected?.students ?? []) map[student.id] = student.present
    ssPresent.value = map
    await loadEnrolPool()
  } catch (cause) {
    ssError.value = submitErrorText(cause)
  } finally {
    ssLoading.value = false
  }
}
async function loadEnrolPool(): Promise<void> {
  ssEnrolError.value = ''
  if (!ssClassId.value || !data.value?.permissions.canEnrolSundaySchool) {
    ssEnrolPool.value = []
    return
  }
  ssEnrolLoading.value = true
  try {
    const fetcher = $fetch as unknown as (
      url: string,
      options: {
        headers: Record<string, string>
        query: Record<string, string>
      },
    ) => Promise<{
      data: Array<{
        id: string
        display_name: string
        age: number | null
        gender: string | null
        branch_name: string | null
      }>
    }>
    const res = await fetcher('/api/telegram/mini/sunday-school/pool', {
      headers: miniHeaders.value,
      query: {
        class: ssClassId.value,
        search: ssEnrolSearch.value.trim(),
        limit: '25',
      },
    })
    ssEnrolPool.value = res.data ?? []
  } catch (cause) {
    ssEnrolPool.value = []
    ssEnrolError.value = submitErrorText(cause)
  } finally {
    ssEnrolLoading.value = false
  }
}
watch(ssBranch, (branch: string) => {
  if (branch) ssNewClass.branch = branch
})
watch(ssEnrolSearch, () => {
  if (ssEnrolTimer) clearTimeout(ssEnrolTimer)
  ssEnrolTimer = setTimeout(() => {
    void loadEnrolPool()
  }, 300)
})
async function enrolTelegramStudent(personId: string): Promise<void> {
  if (!ssClassId.value || !personId) return
  ssEnrolBusy.value = personId
  ssEnrolError.value = ''
  ssEnrolMessage.value = ''
  try {
    await postMini('/api/telegram/mini/sunday-school/enrol', {
      class: ssClassId.value,
      person: personId,
    })
    ssEnrolMessage.value = 'Student enrolled ✓'
    await loadSundaySchool()
  } catch (cause) {
    ssEnrolError.value = submitErrorText(cause)
  } finally {
    ssEnrolBusy.value = ''
  }
}
function ssGenderLabel(gender: string | null | undefined): string {
  if (gender === 'male') return 'Male class'
  if (gender === 'female') return 'Female class'
  return 'Mixed class'
}
function ssClassAgeLabel(cls: {
  level?: string | null
  age_min: number | null
  age_max: number | null
}): string | null {
  return sundaySchoolAgeBandLabel({
    level: cls.level ?? null,
    age_min: cls.age_min,
    age_max: cls.age_max,
  })
}
function chooseSundayClass(): void {
  const selected = ssSelectedClass.value
  ssTeacherId.value = selected?.teacher_person ?? ''
  ssAssistantId.value = selected?.teacher_assistant_person ?? ''
  ssCombinedClass.value = selected?.combined_class === true
  ssExtendedDevotional.value = selected?.extended_into_devotional === true
  const map: Record<string, boolean> = {}
  for (const student of selected?.students ?? []) map[student.id] = student.present
  ssPresent.value = map
  ssEnrolSearch.value = ''
  ssEnrolMessage.value = ''
  void loadEnrolPool()
}
async function createTelegramSundayClass(): Promise<void> {
  ssNewClassError.value = ''
  if (!ssNewClass.class_name.trim()) {
    ssNewClassError.value = 'Give the class a name.'
    return
  }
  ssNewClassSaving.value = true
  try {
    const num = (value: string) => {
      const trimmed = value.trim()
      if (trimmed === '') return null
      const parsed = Number(trimmed)
      return Number.isFinite(parsed) ? Math.round(parsed) : null
    }
    const band = resolveSundaySchoolAgeBand({
      level: ssNewClass.level || null,
      age_min: num(ssNewClass.age_min),
      age_max: num(ssNewClass.age_max),
    })
    await postMini('/api/telegram/mini/sunday-school/class', {
      class_name: ssNewClass.class_name.trim(),
      branch: ssNewClass.branch || ssBranch.value || null,
      level: ssNewClass.level || null,
      age_min: band.age_min ?? null,
      age_max: band.age_max ?? null,
      language: ssNewClass.language || null,
      gender: ssNewClass.gender,
    })
    submitMessage.value = 'Sunday School class created ✓'
    ssNewClass.class_name = ''
    ssNewClass.age_min =
      ssNewClass.level === 'senior' ? '18' : ssNewClass.level === 'junior' ? '13' : '2'
    ssNewClass.age_max =
      ssNewClass.level === 'senior'
        ? ''
        : ssNewClass.level === 'junior'
          ? '17'
          : String(ELEMENTARY_MAX_AGE)
    ssShowNewClass.value = false
    if (ssNewClass.branch) ssBranch.value = ssNewClass.branch
    await loadSundaySchool()
  } catch (cause) {
    ssNewClassError.value = submitErrorText(cause)
  } finally {
    ssNewClassSaving.value = false
  }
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
      teacher_person: ssTeacherId.value || null,
      teacher_assistant_person: ssAssistantId.value || null,
      combined_class: ssCombinedClass.value,
      extended_into_devotional: ssExtendedDevotional.value,
    })
    submitMessage.value = 'Sunday School attendance saved ✓'
    await loadSundaySchool()
  } catch (cause) {
    ssError.value = submitErrorText(cause)
  } finally {
    ssSaving.value = false
  }
}

const coverageLoading = ref(false)
const coverageError = ref('')
const coverage = ref<MiniCoverage | null>(null)
async function loadCoverage(): Promise<void> {
  coverageLoading.value = true
  coverageError.value = ''
  try {
    const fetcher = $fetch as unknown as (
      url: string,
      options: { headers: Record<string, string> },
    ) => Promise<{ data: MiniCoverage }>
    const res = await fetcher('/api/telegram/mini/coverage', {
      headers: miniHeaders.value,
    })
    coverage.value = res.data
  } catch (cause) {
    coverageError.value = submitErrorText(cause)
  } finally {
    coverageLoading.value = false
  }
}

const newcomersLoading = ref(false)
const newcomersError = ref('')
const newcomers = ref<MiniNewcomersData | null>(null)
const newcomerBranchFilter = ref('')
const newcomerSaving = ref(false)
const newcomerActionBusy = ref('')
const newcomerActionMessage = ref('')
const newcomerActionError = ref('')
const selectedNewcomerId = ref('')
const newcomerForm = reactive({
  branch: '',
  visitor_first_name: '',
  visitor_last_name: '',
  phone: '',
  email: '',
  visit_date: todayLocal(),
  age_group: 'unknown',
  source: '',
  notes: '',
})
const followUpForm = reactive({
  contact_channel: 'whatsapp',
  outcome: 'reached',
  notes: '',
  next_follow_up_at: '',
})
const journeyForm = reactive({
  note: '',
  pack_checklist: [] as string[],
  dropoff_outcome: 'address_confirmed',
})
const newcomerStages = computed<MiniJourneyStage[]>(() => newcomers.value?.stages ?? [])
function nextStageFor(row: MiniNewcomer): MiniJourneyStage | null {
  const stages = newcomerStages.value
  if (!row.journey_stage_key)
    return stages.find((stage) => stage.key === 'identify') ?? null
  const index = stages.findIndex((stage) => stage.key === row.journey_stage_key)
  return index >= 0 ? (stages[index + 1] ?? null) : null
}
async function loadNewcomers(): Promise<void> {
  newcomersLoading.value = true
  newcomersError.value = ''
  try {
    const fetcher = $fetch as unknown as (
      url: string,
      options: {
        headers: Record<string, string>
        query?: Record<string, string>
      },
    ) => Promise<{ data: MiniNewcomersData }>
    const res = await fetcher('/api/telegram/mini/newcomers', {
      headers: miniHeaders.value,
      query: newcomerBranchFilter.value ? { branch: newcomerBranchFilter.value } : {},
    })
    newcomers.value = res.data
    if (
      !newcomerForm.branch ||
      !(res.data.branches ?? []).some((b) => b.id === newcomerForm.branch)
    ) {
      newcomerForm.branch = res.data.branches?.[0]?.id ?? ''
    }
    if (
      selectedNewcomerId.value &&
      !res.data.rows.some((r) => r.id === selectedNewcomerId.value)
    ) {
      selectedNewcomerId.value = ''
    }
  } catch (cause) {
    newcomersError.value = submitErrorText(cause)
  } finally {
    newcomersLoading.value = false
  }
}
function selectNewcomer(row: MiniNewcomer): void {
  selectedNewcomerId.value = selectedNewcomerId.value === row.id ? '' : row.id
  followUpForm.contact_channel = 'whatsapp'
  followUpForm.outcome = 'reached'
  followUpForm.notes = ''
  followUpForm.next_follow_up_at = ''
  journeyForm.note = ''
  journeyForm.pack_checklist = []
  journeyForm.dropoff_outcome = 'address_confirmed'
  newcomerActionMessage.value = ''
  newcomerActionError.value = ''
}
async function addNewcomer(): Promise<void> {
  newcomerSaving.value = true
  newcomerActionMessage.value = ''
  newcomerActionError.value = ''
  try {
    await postMini('/api/telegram/mini/newcomers', {
      branch: newcomerForm.branch,
      visitor_first_name: newcomerForm.visitor_first_name,
      visitor_last_name: newcomerForm.visitor_last_name,
      phone: newcomerForm.phone || undefined,
      email: newcomerForm.email || undefined,
      visit_date: newcomerForm.visit_date,
      age_group: newcomerForm.age_group,
      source: newcomerForm.source || undefined,
      notes: newcomerForm.notes || undefined,
      status: 'new',
    })
    newcomerActionMessage.value = 'Newcomer recorded ✓'
    newcomerForm.visitor_first_name = ''
    newcomerForm.visitor_last_name = ''
    newcomerForm.phone = ''
    newcomerForm.email = ''
    newcomerForm.notes = ''
    newcomerForm.source = ''
    await loadNewcomers()
  } catch (cause) {
    newcomerActionError.value = submitErrorText(cause)
  } finally {
    newcomerSaving.value = false
  }
}
async function logNewcomerFollowUp(row: MiniNewcomer): Promise<void> {
  newcomerActionBusy.value = `follow:${row.id}`
  newcomerActionMessage.value = ''
  newcomerActionError.value = ''
  try {
    await postMini('/api/telegram/mini/newcomers/follow-up', {
      visitor: row.id,
      contact_channel: followUpForm.contact_channel,
      outcome: followUpForm.outcome,
      notes: followUpForm.notes || undefined,
      next_follow_up_at: followUpForm.next_follow_up_at || undefined,
    })
    newcomerActionMessage.value = `Follow-up logged for ${row.visitor_first_name} ${row.visitor_last_name} ✓`
    followUpForm.notes = ''
    await loadNewcomers()
  } catch (cause) {
    newcomerActionError.value = submitErrorText(cause)
  } finally {
    newcomerActionBusy.value = ''
  }
}
async function advanceNewcomer(row: MiniNewcomer): Promise<void> {
  const next = nextStageFor(row)
  if (!next) return
  newcomerActionBusy.value = `journey:${row.id}`
  newcomerActionMessage.value = ''
  newcomerActionError.value = ''
  try {
    await postMini('/api/telegram/mini/newcomers/journey', {
      id: row.id,
      to_stage: next.key,
      note: journeyForm.note || undefined,
      ...(next.requires_pack ? { pack_checklist: [...journeyForm.pack_checklist] } : {}),
      ...(next.requires_visit_outcome
        ? { dropoff_outcome: journeyForm.dropoff_outcome }
        : {}),
    })
    newcomerActionMessage.value = `${row.visitor_first_name} moved to ${next.name} ✓`
    journeyForm.note = ''
    journeyForm.pack_checklist = []
    await loadNewcomers()
  } catch (cause) {
    newcomerActionError.value = submitErrorText(cause)
  } finally {
    newcomerActionBusy.value = ''
  }
}

const TELEGRAM_THEME_VARS: Record<string, string> = {
  bg_color: '--tg-bg',
  secondary_bg_color: '--tg-secondary-bg',
  text_color: '--tg-text',
  hint_color: '--tg-hint',
  link_color: '--tg-link',
  button_color: '--tg-button',
  button_text_color: '--tg-button-text',
  accent_text_color: '--tg-accent',
  destructive_text_color: '--tg-destructive',
  header_bg_color: '--tg-header-bg',
  section_bg_color: '--tg-section-bg',
  section_header_text_color: '--tg-section-header',
  section_separator_color: '--tg-separator',
  subtitle_text_color: '--tg-subtitle',
}
const telegramTheme = ref<Record<string, string>>({})
const telegramThemeStyle = computed<Record<string, string>>(() => {
  const style: Record<string, string> = {}
  for (const [key, cssVar] of Object.entries(TELEGRAM_THEME_VARS)) {
    const value = telegramTheme.value[key]
    if (value) style[cssVar] = value
  }
  return style
})
const telegramThemed = computed(() => Object.keys(telegramThemeStyle.value).length > 0)

function syncTelegramTheme(tg: TelegramWebApp | null): void {
  telegramTheme.value = { ...(tg?.themeParams ?? {}) }
}

function handleTelegramThemeChanged(): void {
  syncTelegramTheme(telegramWindow().Telegram?.WebApp ?? null)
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

const formatLongDate = formatFriendlyDate
const formatMonthYear = formatFriendlyMonth
const formatDateTime = formatFriendlyDateTime

/* ---- Branch / Zone / Area progress profile (board Dec 2026) ---- */
interface MiniProfileBranchRow {
  id: string
  name: string
  zoneId: string | null
  zoneName: string | null
  pastorName: string | null
  typeLabel: string
  quarters: number[]
  compareQuarters: number[] | null
  compareGrowthPct: number | null
  growthPct: number | null
  newcomers: number
  compareNewcomers: number | null
}
interface MiniProfilePayload {
  kind: 'area' | 'zone' | 'branch'
  id: string
  name: string
  year: number
  priorYear: number
  from: string
  to: string
  compare: { from: string; to: string; year: number } | null
  overview: {
    branches: number
    fullyFormed: number
    semiFormed: number
    worshipCentres: number
    bscs: number
    conferenceCentres: number
    newcomers: number
    compareNewcomers: number | null
    people: number
    youth: number
  }
  attendance: {
    avg: number | null
    priorAvg: number | null
    compareAvg: number | null
    compareGrowthPct: number | null
    growthPct: number | null
    devotionalAvg: number | null
    frequency: number
    quarters: number[]
    compareQuarters: number[] | null
  }
  blessings: {
    total: number
    compareTotal: number | null
    perBranch: Array<{
      branch: string
      branchId?: string | null
      zoneId?: string | null
      zoneName?: string | null
      salvation: number
      sanctification: number
      baptismHolyGhost: number
      reanointing: number
      healing: number
      other: number
      total: number
      compareTotal: number | null
    }>
  }
  workers: {
    total: number
    perBranch: Array<{
      branch: string
      branchId?: string | null
      zoneId?: string | null
      zoneName?: string | null
      ministers: number
      teachers: number
      ushers: number
      choristers: number
      altarWorkers: number
      pastors: number
      total: number
    }>
  }
  outreach: {
    primary: number
    secondary: number
    other: number
    compareTotal: number | null
    perBranch: Array<{
      branch: string
      branchId?: string | null
      zoneId?: string | null
      zoneName?: string | null
      primary: number
      secondary: number
      other: number
      total: number
    }>
  }
  finance: {
    visible: boolean
    incomeTotal: number | null
    compareIncomeTotal: number | null
    monthly: Array<{ month: string; income: number }>
    perBranch: Array<{
      branch: string
      branchId?: string | null
      zoneId?: string | null
      zoneName?: string | null
      income: number
      compareIncome: number | null
    }>
  }
  events: {
    visible: boolean
    expensesTotal: number | null
    compareCount: number | null
    upcoming: Array<{ id: string; title: string; startAt: string }>
    recent: Array<{ id: string; title: string; startAt: string }>
    perBranch: Array<{
      branch: string
      branchId?: string | null
      zoneId?: string | null
      zoneName?: string | null
      count: number
      upcoming: number
      recent: number
      expensesTotal: number | null
      compareCount: number | null
    }>
  }
  branchesDetails: MiniProfileBranchRow[]
  conferenceCentres?: Array<{
    id: string
    centre: string
    zoneId?: string | null
    zoneName?: string | null
    mainLocation: string | null
    branches: string[]
    leaderName: string | null
    avsCoordinatorName: string | null
    elementarySuptName: string | null
    yearStarted: number | null
    address: string | null
    location: string | null
    avgAttendance: number | null
  }>
  bibleStudyCentres?: Array<{
    id: string
    name: string
    code: string | null
    branchId?: string | null
    branch: string | null
    zoneId?: string | null
    zoneName: string | null
    leaderName: string | null
    address: string | null
    location: string | null
    status: string | null
  }>
}
interface MiniProfileResponse {
  profile: MiniProfilePayload
  target: MiniProfileUnit
  units: MiniProfileUnit[]
}
const profileLoading = ref(false)
const profileError = ref('')
const profileData = ref<MiniProfileResponse | null>(null)
const profileSelection = ref('')
const profileYear = ref('')
const profileCompareYear = ref('__previous__')
const profileUnits = computed<MiniProfileUnit[]>(
  () => data.value?.permissions.profileUnits ?? [],
)
const profileYearOptions = computed(() => {
  const years = new Set<number>()
  const current = new Date().getFullYear()
  for (let year = current; year >= 2020; year -= 1) years.add(year)
  const profile = profileData.value?.profile
  if (profile?.year) years.add(profile.year)
  if (profile?.priorYear) years.add(profile.priorYear)
  if (profile?.compare?.year) years.add(profile.compare.year)
  return [...years]
    .sort((a, b) => b - a)
    .map((year) => ({ label: String(year), value: String(year) }))
})
const profileCompareOptions = computed(() => {
  const options = [{ label: 'Previous period', value: '__previous__' }]
  const current = new Date().getFullYear()
  for (let year = current; year >= 2020; year -= 1) {
    options.push({ label: `${year} (same dates)`, value: String(year) })
  }
  return options
})
function ensureProfileDefaults(): void {
  if (profileSelection.value) return
  const unit = data.value?.permissions.profileUnit
  if (!unit) return
  profileSelection.value = `${unit.kind}:${unit.id}`
  profileYear.value = ''
}
function onProfileSelectionChange(): void {
  profileYear.value = ''
  void loadProfile()
}
async function loadProfile(): Promise<void> {
  if (!data.value?.permissions.canViewProfile) return
  ensureProfileDefaults()
  if (!profileSelection.value) return
  profileLoading.value = true
  profileError.value = ''
  try {
    const [kind, id] = profileSelection.value.split(':')
    const query = new URLSearchParams()
    if (kind) query.set('kind', kind)
    if (id) query.set('id', id)
    if (profileYear.value) query.set('year', profileYear.value)
    if (profileCompareYear.value !== '__previous__') {
      query.set('compare_year', profileCompareYear.value)
    }
    const fetcher = $fetch as unknown as (
      url: string,
      options: { headers: Record<string, string> },
    ) => Promise<{ data: MiniProfileResponse }>
    const suffix = query.toString() ? `?${query.toString()}` : ''
    const res = await fetcher(`/api/telegram/mini/profile${suffix}`, {
      headers: miniHeaders.value,
    })
    profileData.value = res.data
    if (!profileYear.value && res.data.profile.year) {
      profileYear.value = String(res.data.profile.year)
    }
  } catch (cause) {
    const err = cause as { data?: { message?: string }; message?: string }
    profileError.value = err.data?.message ?? err.message ?? 'Could not load the profile.'
  } finally {
    profileLoading.value = false
  }
}
/* ---- Church management team (Pastor profile) ---- */
interface MiniManagementModule {
  key: string
  label: string
  description: string
  icon: string
}
interface MiniManagementMember {
  id: string
  person: string
  person_name: string
  title: string
  modules: string[]
  module_labels: string[]
}
interface MiniManagementTeamPayload {
  scope: { kind: string; id: string; name: string; label: string }
  can_manage: boolean
  modules: MiniManagementModule[]
  members: MiniManagementMember[]
  candidates: Array<{
    id: string
    name: string
    branch: string | null
    branch_name: string
  }>
}
const managementTeam = ref<MiniManagementTeamPayload | null>(null)
const managementTeamLoading = ref(false)
const managementTeamError = ref('')
const managementSaving = ref(false)
const managementMessage = ref('')
const managementForm = reactive({
  person: '',
  title: 'Management team',
  modules: [] as string[],
})
async function loadManagementTeam(): Promise<void> {
  if (!data.value?.permissions.canManageManagementTeam) return
  managementTeamLoading.value = true
  managementTeamError.value = ''
  try {
    const payload = await fetchMini<MiniManagementTeamPayload>(
      '/api/telegram/mini/management-team',
    )
    managementTeam.value = payload
    if (
      !managementForm.person ||
      !payload.candidates.some((entry) => entry.id === managementForm.person)
    ) {
      managementForm.person = payload.candidates[0]?.id ?? ''
    }
  } catch (cause) {
    managementTeamError.value = submitErrorText(cause)
  } finally {
    managementTeamLoading.value = false
  }
}
function toggleManagementModule(moduleKey: string): void {
  const current = managementForm.modules
  managementForm.modules = current.includes(moduleKey)
    ? current.filter((entry) => entry !== moduleKey)
    : [...current, moduleKey]
  managementMessage.value = ''
}
function editManagementMember(member: MiniManagementMember): void {
  managementForm.person = member.person
  managementForm.title = member.title || 'Management team'
  managementForm.modules = [...member.modules]
  managementMessage.value = ''
}
async function saveManagementMember(): Promise<void> {
  if (!managementForm.person) {
    managementTeamError.value = 'Choose a person to add to the management team.'
    return
  }
  managementSaving.value = true
  managementTeamError.value = ''
  managementMessage.value = ''
  try {
    const result = await postMiniData<{
      member: MiniManagementMember
      members: MiniManagementMember[]
    }>('/api/telegram/mini/management-team', {
      person: managementForm.person,
      title: managementForm.title.trim() || 'Management team',
      modules: managementForm.modules,
    })
    if (managementTeam.value) {
      managementTeam.value = { ...managementTeam.value, members: result.members }
    }
    const name = result.member?.person_name ?? 'Member'
    managementMessage.value = `${name} saved — module access updated.`
    managementForm.modules = []
    managementForm.title = 'Management team'
  } catch (cause) {
    managementTeamError.value = submitErrorText(cause)
  } finally {
    managementSaving.value = false
  }
}
async function removeManagementMember(member: MiniManagementMember): Promise<void> {
  if (
    typeof window !== 'undefined' &&
    !window.confirm(`Remove ${member.person_name} from the management team?`)
  ) {
    return
  }
  managementTeamError.value = ''
  managementMessage.value = ''
  try {
    const fetcher = $fetch as unknown as (
      url: string,
      options: { method: 'DELETE'; headers: Record<string, string> },
    ) => Promise<{ data: { members: MiniManagementMember[] } }>
    const res = await fetcher(`/api/telegram/mini/management-team/${member.id}`, {
      method: 'DELETE',
      headers: miniHeaders.value,
    })
    if (managementTeam.value) {
      managementTeam.value = {
        ...managementTeam.value,
        members: res.data?.members ?? [],
      }
    }
    managementMessage.value = `${member.person_name} removed from the management team.`
  } catch (cause) {
    managementTeamError.value = submitErrorText(cause)
  }
}

/* ---- Pastors' leave management ---- */
interface MiniLeaveRow {
  id: string
  requester_name: string
  leave_type: string
  start_date: string
  end_date: string
  reason: string | null
  status: string
  stage_label: string
  approval_stage: 'zonal' | 'area' | null
  can_decide: boolean
  is_own_pastor: boolean
  branch_name?: string | null
  zone_name?: string | null
  area_name?: string | null
  created_at?: string | null
}
interface MiniLeavePayload {
  requests: MiniLeaveRow[]
  pastors: Array<{
    id: string
    name: string
    branch: string | null
    branch_name: string | null
  }>
  can_create: boolean
  my_person_id: string | null
  my_user_id: string | null
  my_role_label: string
}
const leaveData = ref<MiniLeavePayload | null>(null)
const leaveLoading = ref(false)
const leaveError = ref('')
const leaveSaving = ref(false)
const leaveMessage = ref('')
const leaveDecidingId = ref('')
const leaveSubTab = ref<'approvals' | 'requests' | 'file'>('approvals')
const leaveForm = reactive({
  requester_person: '',
  start_date: '',
  end_date: '',
  leave_type: 'annual',
  reason: '',
})
const leaveApprovals = computed(() =>
  (leaveData.value?.requests ?? []).filter(
    (row) =>
      row.can_decide && (row.status === 'pending' || row.status === 'pending_area'),
  ),
)
const leaveRequests = computed(() => leaveData.value?.requests ?? [])
const leaveTypeOptions = [
  { label: 'Annual', value: 'annual' },
  { label: 'Sick', value: 'sick' },
  { label: 'Other', value: 'other' },
]
async function loadLeave(): Promise<void> {
  if (!data.value?.permissions.canViewLeave) return
  leaveLoading.value = true
  leaveError.value = ''
  try {
    const payload = await fetchMini<MiniLeavePayload>('/api/telegram/mini/leave')
    leaveData.value = payload
    if (
      !leaveForm.requester_person ||
      !payload.pastors.some((entry) => entry.id === leaveForm.requester_person)
    ) {
      const self = payload.pastors.find((entry) => entry.id === payload.my_person_id)
      leaveForm.requester_person = self?.id ?? payload.pastors[0]?.id ?? ''
    }
    if (
      leaveSubTab.value === 'approvals' &&
      payload.requests.every(
        (row) =>
          !(
            row.can_decide &&
            (row.status === 'pending' || row.status === 'pending_area')
          ),
      )
    ) {
      leaveSubTab.value = 'requests'
    }
  } catch (cause) {
    leaveError.value = submitErrorText(cause)
  } finally {
    leaveLoading.value = false
  }
}
async function submitLeaveRequest(): Promise<void> {
  leaveError.value = ''
  leaveMessage.value = ''
  if (!leaveForm.requester_person) {
    leaveError.value = 'Choose the Pastor this leave is for.'
    return
  }
  if (!leaveForm.start_date || !leaveForm.end_date) {
    leaveError.value = 'Choose the start and end dates.'
    return
  }
  if (!leaveForm.reason.trim()) {
    leaveError.value = 'Enter a reason for the leave.'
    return
  }
  leaveSaving.value = true
  try {
    await postMiniData<unknown>('/api/telegram/mini/leave', {
      requester_person: leaveForm.requester_person,
      start_date: leaveForm.start_date,
      end_date: leaveForm.end_date,
      leave_type: leaveForm.leave_type,
      reason: leaveForm.reason.trim(),
    })
    leaveForm.start_date = ''
    leaveForm.end_date = ''
    leaveForm.reason = ''
    leaveMessage.value =
      'Leave request submitted — it now goes to the zonal pastor, then the area.'
    leaveSubTab.value = 'requests'
    await loadLeave()
  } catch (cause) {
    leaveError.value = submitErrorText(cause)
  } finally {
    leaveSaving.value = false
  }
}
async function decideTelegramLeave(
  row: MiniLeaveRow,
  decision: 'approved' | 'rejected',
): Promise<void> {
  leaveError.value = ''
  leaveMessage.value = ''
  leaveDecidingId.value = row.id
  try {
    await postMiniData<unknown>(`/api/telegram/mini/leave/${row.id}/decision`, {
      decision,
    })
    leaveMessage.value =
      decision === 'approved'
        ? row.status === 'pending'
          ? 'Approved — moved to area approval for final sign-off.'
          : 'Approved — final approval recorded.'
        : 'Rejected — the requester has been notified.'
    await loadLeave()
  } catch (cause) {
    leaveError.value = submitErrorText(cause)
  } finally {
    leaveDecidingId.value = ''
  }
}

/* ---- Pastor departments and groups ---- */
interface MiniDepartmentRow {
  id: string
  name: string
  code: string | null
  kind: 'department' | 'group'
  department_type: string
  branch_name: string | null
  leader_name: string | null
  description: string | null
  member_count: number
}
interface MiniDepartmentMember {
  id: string
  name: string
  role: string
  status: string
}
interface MiniDepartmentDetailPayload {
  department: MiniDepartmentRow
  members: MiniDepartmentMember[]
}
const departmentsData = ref<{ departments: MiniDepartmentRow[] } | null>(null)
const departmentsLoading = ref(false)
const departmentsError = ref('')
const departmentOpenId = ref('')
const departmentDetail = ref<MiniDepartmentDetailPayload | null>(null)
const departmentDetailLoading = ref(false)
const departmentDetailError = ref('')

async function loadTelegramDepartments(): Promise<void> {
  if (!data.value?.permissions.canViewBranchDepartments) return
  departmentsLoading.value = true
  departmentsError.value = ''
  try {
    const payload = await fetchMini<{ departments: MiniDepartmentRow[] }>(
      '/api/telegram/mini/departments',
    )
    departmentsData.value = payload
  } catch (cause) {
    departmentsError.value = submitErrorText(cause)
  } finally {
    departmentsLoading.value = false
  }
}

async function toggleTelegramDepartment(id: string): Promise<void> {
  if (departmentOpenId.value === id) {
    departmentOpenId.value = ''
    departmentDetail.value = null
    departmentDetailError.value = ''
    return
  }
  departmentOpenId.value = id
  departmentDetail.value = null
  departmentDetailError.value = ''
  departmentDetailLoading.value = true
  try {
    departmentDetail.value = await fetchMini<MiniDepartmentDetailPayload>(
      '/api/telegram/mini/departments',
      { id },
    )
  } catch (cause) {
    departmentDetailError.value = submitErrorText(cause)
  } finally {
    departmentDetailLoading.value = false
  }
}

function departmentRoleLabel(role: string): string {
  return role.replace(/_/g, ' ')
}

function fmtNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return Number(value).toLocaleString('en-NG')
}
function fmtNaira(value: number | null | undefined): string {
  if (value === null || value === undefined) return '—'
  return `₦${Number(value).toLocaleString('en-NG')}`
}
function profileGrowth(
  row: MiniProfileBranchRow,
  compare: null | { year: number },
): number | null {
  return compare ? row.compareGrowthPct : row.growthPct
}
const profileBranchTotals = computed(() => {
  const quarters = [0, 0, 0, 0]
  const compareQuarters = [0, 0, 0, 0]
  let newcomers = 0
  let compareNewcomers = 0
  for (const row of profileData.value?.profile.branchesDetails ?? []) {
    row.quarters.forEach((value, index) => {
      quarters[index] = (quarters[index] ?? 0) + Number(value ?? 0)
    })
    ;(row.compareQuarters ?? []).forEach((value, index) => {
      compareQuarters[index] = (compareQuarters[index] ?? 0) + Number(value ?? 0)
    })
    newcomers += Number(row.newcomers ?? 0)
    compareNewcomers += Number(row.compareNewcomers ?? 0)
  }
  return { quarters, compareQuarters, newcomers, compareNewcomers }
})
const profileWorkerTotals = computed(() => {
  const totals = {
    ministers: 0,
    teachers: 0,
    ushers: 0,
    choristers: 0,
    altarWorkers: 0,
    pastors: 0,
    total: 0,
  }
  for (const row of profileData.value?.profile.workers.perBranch ?? []) {
    totals.ministers += Number(row.ministers ?? 0)
    totals.teachers += Number(row.teachers ?? 0)
    totals.ushers += Number(row.ushers ?? 0)
    totals.choristers += Number(row.choristers ?? 0)
    totals.altarWorkers += Number(row.altarWorkers ?? 0)
    totals.pastors += Number(row.pastors ?? 0)
    totals.total += Number(row.total ?? 0)
  }
  return totals
})
const profileBlessingTotals = computed(() => {
  const totals = {
    salvation: 0,
    sanctification: 0,
    baptismHolyGhost: 0,
    reanointing: 0,
    healing: 0,
    other: 0,
    total: 0,
    compareTotal: 0,
  }
  for (const row of profileData.value?.profile.blessings.perBranch ?? []) {
    totals.salvation += Number(row.salvation ?? 0)
    totals.sanctification += Number(row.sanctification ?? 0)
    totals.baptismHolyGhost += Number(row.baptismHolyGhost ?? 0)
    totals.reanointing += Number(row.reanointing ?? 0)
    totals.healing += Number(row.healing ?? 0)
    totals.other += Number(row.other ?? 0)
    totals.total += Number(row.total ?? 0)
    totals.compareTotal += Number(row.compareTotal ?? 0)
  }
  return totals
})
const profileOutreachTotals = computed(() => {
  const totals = { primary: 0, secondary: 0, other: 0, total: 0 }
  for (const row of profileData.value?.profile.outreach.perBranch ?? []) {
    totals.primary += Number(row.primary ?? 0)
    totals.secondary += Number(row.secondary ?? 0)
    totals.other += Number(row.other ?? 0)
    totals.total += Number(row.total ?? 0)
  }
  return totals
})
const profileEventTotals = computed(() => {
  const totals = {
    count: 0,
    upcoming: 0,
    recent: 0,
    expensesTotal: 0,
    compareCount: 0,
  }
  for (const row of profileData.value?.profile.events.perBranch ?? []) {
    totals.count += Number(row.count ?? 0)
    totals.upcoming += Number(row.upcoming ?? 0)
    totals.recent += Number(row.recent ?? 0)
    totals.expensesTotal += Number(row.expensesTotal ?? 0)
    totals.compareCount += Number(row.compareCount ?? 0)
  }
  return totals
})
const profileFinanceTotals = computed(() => {
  let income = 0
  let compareIncome = 0
  for (const row of profileData.value?.profile.finance.perBranch ?? []) {
    income += Number(row.income ?? 0)
    compareIncome += Number(row.compareIncome ?? 0)
  }
  return { income, compareIncome }
})

/* ---- Zone/branch grouping + collapsible subtotals (board Dec 2026) ---- */
interface MiniProfileGroupRow {
  id?: string
  name?: string
  branchId?: string | null
  zoneId?: string | null
  zoneName?: string | null
  branch?: string | null
  centre?: string
}
interface MiniProfileRowGroup<T> {
  key: string
  label: string
  rows: T[]
}
const collapsedProfileGroups = ref<Record<string, boolean>>({})
function isProfileGroupCollapsed(section: string, groupKey: string): boolean {
  return collapsedProfileGroups.value[`${section}:${groupKey}`] === true
}
function toggleProfileGroup(section: string, groupKey: string): void {
  const key = `${section}:${groupKey}`
  collapsedProfileGroups.value = {
    ...collapsedProfileGroups.value,
    [key]: !collapsedProfileGroups.value[key],
  }
}
const showProfileGroups = computed(
  () =>
    profileData.value?.profile.kind === 'area' ||
    profileData.value?.profile.kind === 'zone',
)
function groupProfileRows<T extends MiniProfileGroupRow>(
  rows: T[],
): MiniProfileRowGroup<T>[] {
  const profile = profileData.value?.profile
  if (!profile || profile.kind === 'branch') {
    return [{ key: 'all', label: profile?.name ?? 'Branch', rows }]
  }
  const groups = new Map<string, MiniProfileRowGroup<T>>()
  for (const row of rows) {
    let groupKey: string
    let groupLabel: string
    if (profile.kind === 'area') {
      groupKey = row.zoneId ?? row.zoneName ?? 'unassigned'
      groupLabel = row.zoneName ?? row.zoneId ?? 'Unassigned zone'
    } else {
      groupKey = row.branchId ?? row.branch ?? row.id ?? 'all'
      groupLabel = row.branch ?? row.name ?? profile.name ?? 'Zone'
    }
    const current = groups.get(groupKey) ?? { key: groupKey, label: groupLabel, rows: [] }
    current.rows.push(row)
    groups.set(groupKey, current)
  }
  return [...groups.values()].sort((a, b) => a.label.localeCompare(b.label))
}
function sumGroupField(rows: ReadonlyArray<object>, field: string): number {
  return rows.reduce<number>(
    (sum, row) => sum + Number((row as Record<string, unknown>)[field] ?? 0),
    0,
  )
}
function averageGroupField(rows: ReadonlyArray<object>, field: string): number | null {
  const values = rows
    .map((row) => (row as Record<string, unknown>)[field])
    .map((value) => (value == null ? NaN : Number(value)))
    .filter((value) => Number.isFinite(value))
  if (values.length === 0) return null
  return Math.round(values.reduce((sum, value) => sum + value, 0) / values.length)
}
function sumGroupQuarters(
  rows: ReadonlyArray<{ quarters?: number[]; compareQuarters?: number[] | null }>,
  field: 'quarters' | 'compareQuarters',
): number[] {
  const totals = [0, 0, 0, 0]
  for (const row of rows) {
    const list = field === 'quarters' ? row.quarters : row.compareQuarters
    ;(list ?? []).forEach((value, index) => {
      if (index < totals.length) totals[index] = (totals[index] ?? 0) + Number(value ?? 0)
    })
  }
  return totals
}
const branchGroups = computed(() =>
  groupProfileRows(profileData.value?.profile.branchesDetails ?? []),
)
const centreGroups = computed(() =>
  groupProfileRows(profileData.value?.profile.conferenceCentres ?? []),
)
const bscGroups = computed(() =>
  groupProfileRows(profileData.value?.profile.bibleStudyCentres ?? []),
)
const workerGroups = computed(() =>
  groupProfileRows(profileData.value?.profile.workers.perBranch ?? []),
)
const blessingGroups = computed(() =>
  groupProfileRows(profileData.value?.profile.blessings.perBranch ?? []),
)
const outreachGroups = computed(() =>
  groupProfileRows(profileData.value?.profile.outreach.perBranch ?? []),
)
const eventGroups = computed(() =>
  groupProfileRows(profileData.value?.profile.events.perBranch ?? []),
)
const financeGroups = computed(() =>
  groupProfileRows(profileData.value?.profile.finance.perBranch ?? []),
)

const embeddedModule = ref<{ path: string; title: string } | null>(null)
const embeddedReady = ref(false)
const embeddedLoading = ref(false)
const embeddedError = ref('')
const embeddedFrameKey = ref(0)
const embeddedUrl = computed(() => {
  if (!embeddedModule.value) return ''
  const path = embeddedModule.value.path
  if (path.startsWith('http')) return path
  const normalized = path.startsWith('/') ? path : `/${path}`
  return `${normalized}${normalized.includes('?') ? '&' : '?'}embed=telegram`
})
async function openPortal(path: string, title = 'Module'): Promise<void> {
  embeddedModule.value = { path, title }
  embeddedReady.value = false
  embeddedError.value = ''
  embeddedLoading.value = true
  try {
    await postMini('/api/telegram/mini/portal-session', {})
    embeddedFrameKey.value += 1
    embeddedReady.value = true
  } catch (cause) {
    embeddedError.value = submitErrorText(cause)
  } finally {
    embeddedLoading.value = false
  }
}
function closeEmbeddedModule(): void {
  embeddedModule.value = null
  embeddedReady.value = false
  embeddedError.value = ''
  embeddedLoading.value = false
}
async function retryEmbeddedModule(): Promise<void> {
  if (!embeddedModule.value) return
  await openPortal(embeddedModule.value.path, embeddedModule.value.title)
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

/* ---- Attendee features (Dec 2026): event updates, resources, contact scan ---- */
const attendeeEvents = computed<MiniAttendeeEvent[]>(
  () => data.value?.attendeeEvents ?? [],
)
const attendeeEventId = ref('')
function ensureAttendeeEventDefault(): void {
  if (!attendeeEvents.value.some((entry) => entry.id === attendeeEventId.value)) {
    attendeeEventId.value = attendeeEvents.value[0]?.id ?? ''
  }
}

async function fetchMini<T>(
  path: string,
  query: Record<string, unknown> = {},
): Promise<T> {
  const fetcher = $fetch as unknown as (
    url: string,
    options: {
      headers: Record<string, string>
      query?: Record<string, unknown>
    },
  ) => Promise<{ data: T }>
  const res = await fetcher(path, { headers: miniHeaders.value, query })
  return res.data
}

async function postMiniData<T>(path: string, body: Record<string, unknown>): Promise<T> {
  const fetcher = $fetch as unknown as (
    url: string,
    options: {
      method: 'POST'
      headers: Record<string, string>
      body: Record<string, unknown>
    },
  ) => Promise<{ data: T }>
  const res = await fetcher(path, {
    method: 'POST',
    headers: miniHeaders.value,
    body,
  })
  return res.data
}

/* ---- Attendee live updates ---- */
const attendeeUpdatesLoading = ref(false)
const attendeeUpdatesError = ref('')
const attendeeAnnouncements = ref<MiniAttendeeAnnouncement[]>([])
const attendeeSessions = ref<MiniAttendeeSession[]>([])
let attendeeUpdatesTimer: ReturnType<typeof setInterval> | null = null

async function loadAttendeeUpdates(silent = false): Promise<void> {
  if (!attendeeEventId.value) return
  if (!silent) attendeeUpdatesLoading.value = true
  attendeeUpdatesError.value = ''
  try {
    const payload = await fetchMini<{
      announcements: MiniAttendeeAnnouncement[]
      sessions: MiniAttendeeSession[]
    }>('/api/telegram/mini/attendee/updates', { event: attendeeEventId.value })
    attendeeAnnouncements.value = payload.announcements ?? []
    attendeeSessions.value = payload.sessions ?? []
  } catch (cause) {
    if (!silent) attendeeUpdatesError.value = submitErrorText(cause)
  } finally {
    if (!silent) attendeeUpdatesLoading.value = false
  }
}
function stopAttendeeUpdatesPolling(): void {
  if (attendeeUpdatesTimer !== null) {
    clearInterval(attendeeUpdatesTimer)
    attendeeUpdatesTimer = null
  }
}
function startAttendeeUpdatesPolling(): void {
  stopAttendeeUpdatesPolling()
  void loadAttendeeUpdates()
  attendeeUpdatesTimer = setInterval(() => {
    if (activeTab.value === 'attendee_updates' && attendeeEventId.value) {
      void loadAttendeeUpdates(true)
    }
  }, 15000)
}
function attendeeCategoryLabel(value: string): string {
  const labels: Record<string, string> = {
    update: 'Update',
    session: 'Session',
    meal: 'Meal',
    urgent: 'Urgent',
    general: 'General',
  }
  return labels[value] ?? value
}

/* ---- Attendee public resources ---- */
const attendeeResources = ref<MiniAttendeeResource[]>([])
const attendeeResourcesLoading = ref(false)
const attendeeResourcesError = ref('')
const attendeeResourceBusy = ref<string | null>(null)

async function loadAttendeeResources(): Promise<void> {
  if (!attendeeEventId.value) return
  attendeeResourcesLoading.value = true
  attendeeResourcesError.value = ''
  try {
    const payload = await fetchMini<{ resources: MiniAttendeeResource[] }>(
      '/api/telegram/mini/attendee/resources',
      { event: attendeeEventId.value },
    )
    attendeeResources.value = payload.resources ?? []
  } catch (cause) {
    attendeeResourcesError.value = submitErrorText(cause)
  } finally {
    attendeeResourcesLoading.value = false
  }
}
function openTelegramDownload(url: string, filename: string): boolean {
  const tg = telegramWindow().Telegram?.WebApp
  if (tg?.downloadFile) {
    try {
      tg.downloadFile({ url, file_name: filename }, (accepted) => {
        if (!accepted) tg.openLink?.(url)
      })
      return true
    } catch {
      // Fall through to openLink/browser.
    }
  }
  if (tg?.openLink) {
    try {
      tg.openLink(url)
      return true
    } catch {
      // Fall through to browser window.
    }
  }
  if (import.meta.client) {
    window.open(url, '_blank', 'noopener,noreferrer')
    return true
  }
  return false
}

function attendeeResourceFilename(resource: MiniAttendeeResource): string {
  const title = resource.title.trim() || 'resource'
  if (/\.[a-z0-9]{2,5}$/i.test(title)) return title
  const kindExtensions: Record<string, string> = {
    pdf: '.pdf',
    document: '.doc',
    spreadsheet: '.xlsx',
    image: '.jpg',
    video: '.mp4',
    archive: '.zip',
  }
  return `${title}${kindExtensions[resource.kind] ?? ''}`
}

async function openAttendeeResource(resource: MiniAttendeeResource): Promise<void> {
  attendeeResourcesError.value = ''
  if (resource.source_type === 'link' && resource.url) {
    const tg = telegramWindow().Telegram?.WebApp
    if (tg?.openLink) {
      tg.openLink(resource.url)
    } else {
      window.open(resource.url, '_blank', 'noopener,noreferrer')
    }
    return
  }
  if (!resource.file_id || !attendeeEventId.value) return
  attendeeResourceBusy.value = resource.id
  try {
    if (resource.download_url) {
      const filename = attendeeResourceFilename(resource)
      if (!openTelegramDownload(resource.download_url, filename)) {
        throw new Error('Could not open the download on this device')
      }
      return
    }
    const response = await fetch(
      `/api/telegram/mini/attendee/resources/file?event=${encodeURIComponent(attendeeEventId.value)}&file=${encodeURIComponent(resource.file_id)}`,
      { headers: miniHeaders.value },
    )
    if (!response.ok) throw new Error('Could not download that resource')
    const blob = await response.blob()
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = attendeeResourceFilename(resource)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (cause) {
    attendeeResourcesError.value = submitErrorText(cause)
  } finally {
    attendeeResourceBusy.value = null
  }
}

/* ---- Attendee badge contact scanner ---- */
const attendeeTicket = ref('')
const attendeeScanLoading = ref(false)
const attendeeScanError = ref('')
const attendeeScanMessage = ref('')
const attendeeContact = ref<MiniAttendeeContact | null>(null)
const attendeeCameraActive = ref(false)
const attendeeCameraError = ref('')
const attendeeVideo = ref<HTMLVideoElement | null>(null)
let attendeeStream: MediaStream | null = null
let attendeeCameraTimer: ReturnType<typeof setTimeout> | null = null

function stopAttendeeCamera(): void {
  attendeeCameraActive.value = false
  if (attendeeCameraTimer !== null) {
    clearTimeout(attendeeCameraTimer)
    attendeeCameraTimer = null
  }
  if (attendeeStream) {
    for (const track of attendeeStream.getTracks()) track.stop()
    attendeeStream = null
  }
  if (attendeeVideo.value) attendeeVideo.value.srcObject = null
}

async function submitAttendeeContact(rawCode?: string): Promise<void> {
  if (!attendeeEventId.value) {
    attendeeScanError.value = 'Choose an event first.'
    return
  }
  const raw = (rawCode ?? attendeeTicket.value).trim()
  const code = extractBadgeTicket(raw)
  if (!code) {
    attendeeScanError.value = 'Scan a badge or type its ticket code.'
    return
  }
  attendeeScanLoading.value = true
  attendeeScanError.value = ''
  attendeeScanMessage.value = ''
  attendeeContact.value = null
  try {
    const contact = await postMiniData<MiniAttendeeContact>(
      '/api/telegram/mini/attendee/contact',
      { event: attendeeEventId.value, ticket_code: code },
    )
    attendeeContact.value = contact
    attendeeTicket.value = code
  } catch (cause) {
    attendeeScanError.value = submitErrorText(cause)
  } finally {
    attendeeScanLoading.value = false
  }
}

async function startAttendeeCamera(): Promise<void> {
  attendeeCameraError.value = ''
  if (!attendeeEventId.value) {
    attendeeCameraError.value = 'Choose an event first.'
    return
  }
  const Detector = (
    window as unknown as {
      BarcodeDetector?: new (o: { formats: string[] }) => {
        detect: (v: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>
      }
    }
  ).BarcodeDetector
  if (!navigator.mediaDevices?.getUserMedia) {
    attendeeCameraError.value =
      'This browser cannot open the camera. Type the ticket code instead.'
    return
  }
  let jsQr: BadgeQrDecoder | null = null
  if (!Detector) {
    try {
      const module = await import('jsqr')
      jsQr = (module.default ?? module) as unknown as BadgeQrDecoder
    } catch {
      attendeeCameraError.value =
        'This browser cannot scan QR codes. Type the ticket code instead.'
      return
    }
  }
  try {
    attendeeStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
    })
    attendeeCameraActive.value = true
    await nextTick()
    const video = attendeeVideo.value
    if (!video) {
      stopAttendeeCamera()
      return
    }
    video.srcObject = attendeeStream
    await video.play()
    const detector = Detector ? new Detector({ formats: ['qr_code'] }) : null
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { willReadFrequently: true })
    const tick = async (): Promise<void> => {
      if (!attendeeCameraActive.value) return
      const frame = attendeeVideo.value
      if (frame && frame.readyState >= 2 && frame.videoWidth > 0) {
        try {
          let raw = ''
          if (detector) {
            const codes = await detector.detect(frame)
            raw = codes.map((entry) => entry.rawValue).find((value) => value !== '') ?? ''
          } else if (jsQr && context) {
            const scale = Math.min(1, 640 / Math.max(frame.videoWidth, frame.videoHeight))
            canvas.width = Math.max(1, Math.round(frame.videoWidth * scale))
            canvas.height = Math.max(1, Math.round(frame.videoHeight * scale))
            context.drawImage(frame, 0, 0, canvas.width, canvas.height)
            const image = context.getImageData(0, 0, canvas.width, canvas.height)
            raw = jsQr(image.data, image.width, image.height)?.data ?? ''
          }
          const code = extractBadgeTicket(raw)
          if (code) {
            stopAttendeeCamera()
            attendeeTicket.value = code
            await submitAttendeeContact(code)
            return
          }
        } catch {
          // A frame the decoder cannot read is normal; keep scanning.
        }
      }
      attendeeCameraTimer = setTimeout(tick, 250)
    }
    void tick()
  } catch {
    attendeeCameraError.value =
      'Camera access was blocked or unavailable. Type the ticket code instead.'
    stopAttendeeCamera()
  }
}

function vcardEscape(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n')
}
function buildAttendeeVcard(contact: MiniAttendeeContact): string {
  const lines = [
    'BEGIN:VCARD',
    'VERSION:3.0',
    `N:${vcardEscape(contact.last_name)};${vcardEscape(contact.first_name)};;;`,
    `FN:${vcardEscape(contact.name)}`,
    'ORG:Apostolic Faith Church',
  ]
  if (contact.phone) lines.push(`TEL;TYPE=CELL:${vcardEscape(contact.phone)}`)
  if (contact.email) lines.push(`EMAIL;TYPE=INTERNET:${vcardEscape(contact.email)}`)
  const meta = [
    contact.branch_name,
    contact.team_name,
    contact.event_title,
    contact.ticket_code ? `Ticket ${contact.ticket_code}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
  if (meta) lines.push(`NOTE:${vcardEscape(meta)}`)
  lines.push('END:VCARD')
  return lines.join('\r\n')
}
function contactFilename(contact: MiniAttendeeContact): string {
  const base = contact.name
    .trim()
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
  return `${base || 'contact'}.vcf`
}
async function saveAttendeeContact(): Promise<void> {
  const contact = attendeeContact.value
  if (!contact) return
  attendeeScanError.value = ''
  attendeeScanMessage.value = ''
  const filename = contactFilename(contact)
  if (contact.vcard_url) {
    if (!openTelegramDownload(contact.vcard_url, filename)) {
      attendeeScanError.value = 'Could not open the contact card on this device.'
      return
    }
    attendeeScanMessage.value =
      'Opening contact card… Save the downloaded .vcf to add them to your phone.'
    return
  }
  const vcard = buildAttendeeVcard(contact)
  try {
    const file = new File([vcard], filename, { type: 'text/vcard' })
    const nav = navigator as Navigator & {
      canShare?: (data?: { files?: File[] }) => boolean
    }
    if (typeof navigator.share === 'function' && nav.canShare?.({ files: [file] })) {
      await navigator.share({ title: contact.name, files: [file] })
      attendeeScanMessage.value = 'Contact card shared.'
      return
    }
  } catch (cause) {
    if ((cause as { name?: string })?.name === 'AbortError') return
  }
  try {
    const blob = new Blob([vcard], { type: 'text/vcard;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    attendeeScanMessage.value = `Contact card downloaded (${filename}). Open it to add to your phone.`
  } catch {
    attendeeScanError.value = 'Could not save the contact card on this browser.'
  }
}

watch(attendeeEventId, () => {
  attendeeContact.value = null
  attendeeScanError.value = ''
  attendeeScanMessage.value = ''
  stopAttendeeCamera()
  if (activeTab.value === 'attendee_updates') startAttendeeUpdatesPolling()
  if (activeTab.value === 'attendee_resources') void loadAttendeeResources()
})

onBeforeUnmount(() => {
  stopAttendeeCamera()
  stopAttendeeUpdatesPolling()
})

function syncTelegramBackButton(): void {
  const back = telegramWindow().Telegram?.WebApp?.BackButton
  if (!back) return
  if (activeTab.value !== 'overview' || embeddedModule.value) back.show?.()
  else back.hide?.()
}
function handleTelegramBack(): void {
  if (embeddedModule.value) {
    closeEmbeddedModule()
    return
  }
  if (activeTab.value !== 'overview') activeTab.value = 'overview'
}
watch(embeddedModule, () => syncTelegramBackButton())

watch(activeTab, (tab: MiniTab) => {
  syncTelegramBackButton()
  if (tab !== 'scanner') stopScannerCamera()
  if (tab !== 'attendee_scan') stopAttendeeCamera()
  if (tab !== 'attendee_updates') stopAttendeeUpdatesPolling()
  if (!miniHeaders.value['x-telegram-init-data']) return
  if (tab === 'profile') {
    void loadProfile()
    void loadManagementTeam()
  }
  if (tab === 'youth') void loadYouthReport()
  if (tab === 'quarterly') void loadQuarterlyReport()
  if (tab === 'leave') void loadLeave()
  if (tab === 'departments') void loadTelegramDepartments()
  if (tab === 'attendance') scheduleAttendanceExistingLoad()
  if (tab === 'sunday_school') void loadSundaySchool()
  if (tab === 'coverage') void loadCoverage()
  if (tab === 'newcomers') void loadNewcomers()
  if (tab === 'avs_weekly') void loadAvsLocations()
  if (tab === 'scanner') void loadBadgeScanner()
  if (tab === 'attendee_updates') startAttendeeUpdatesPolling()
  if (tab === 'attendee_resources') void loadAttendeeResources()
})

watch(
  () => [quarterlyForm.branch, quarterlyForm.quarter],
  () => {
    if (activeTab.value === 'quarterly') void loadQuarterlyReport()
  },
)
watch(
  () => [youthForm.branch, youthForm.report_month],
  () => {
    if (activeTab.value === 'youth') void loadYouthReport()
  },
)
onBeforeUnmount(() => {
  if (attendanceExistingTimer) {
    clearTimeout(attendanceExistingTimer)
    attendanceExistingTimer = null
  }
  if (ssEnrolTimer) {
    clearTimeout(ssEnrolTimer)
    ssEnrolTimer = undefined
  }
  releaseMiniPhotoPreviews(quarterlyExistingPhotos.value)
  releaseMiniPhotoPreviews(youthExistingPhotos.value)
  releasePickedPhotos(quarterlyPhotos.value)
  releasePickedPhotos(youthPhotos.value)
  const webApp = telegramWindow().Telegram?.WebApp
  webApp?.offEvent?.('themeChanged', handleTelegramThemeChanged)
  webApp?.BackButton?.offClick?.(handleTelegramBack)
  webApp?.BackButton?.hide?.()
})

onMounted(async () => {
  try {
    const tg = await loadTelegramSdk()
    syncTelegramTheme(tg)
    tg?.onEvent?.('themeChanged', handleTelegramThemeChanged)
    tg?.ready?.()
    tg?.expand?.()
    tg?.BackButton?.onClick?.(handleTelegramBack)
    syncTelegramBackButton()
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
    syncSectionState()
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
    class="afc-telegram-shell min-h-screen overflow-x-hidden bg-slate-50 p-3 text-gray-900 sm:p-4 dark:bg-gray-950 dark:text-gray-100"
    :class="{ 'afc-telegram-themed': telegramThemed }"
    :style="telegramThemeStyle"
  >
    <div class="mx-auto max-w-xl space-y-4">
      <div
        class="flex items-center gap-3 rounded-2xl border border-afc-700 border-b-2 border-b-afc-gold-400 bg-gradient-to-r from-afc-950 via-afc-900 to-afc-800 p-3 text-white shadow-lg shadow-afc-900/15 sm:p-4"
      >
        <div
          class="flex size-11 items-center justify-center rounded-2xl bg-white/10 text-afc-gold-300 ring-1 ring-white/15"
        >
          <UIcon name="i-lucide-church" class="size-6" />
        </div>
        <div class="min-w-0">
          <h1 class="truncate text-base font-bold sm:text-lg">AFC Portal</h1>
          <p class="truncate text-xs text-afc-100">Attendance, events &amp; reports</p>
        </div>
        <button
          v-if="data"
          type="button"
          class="ms-auto min-h-9 shrink-0 rounded-lg border border-white/40 bg-white/15 px-3 text-xs font-semibold text-white active:scale-[0.98]"
          @click="refreshFromDashboard()"
        >
          ↻ Refresh
        </button>
      </div>

      <div
        v-if="loading"
        role="status"
        aria-live="polite"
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
            class="break-all font-mono text-xl font-bold text-primary-700 sm:text-2xl dark:text-primary-200"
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
      <template v-else-if="data && (data.attendance || attendeeEvents.length > 0)">
        <div
          v-if="!embeddedModule"
          class="rounded-2xl border border-afc-100 bg-white p-4 shadow-sm dark:border-afc-900/60 dark:bg-gray-900"
        >
          <p class="text-sm font-bold text-afc-950 dark:text-afc-100">
            {{ data.name }}
          </p>
          <p class="text-xs text-gray-600 dark:text-gray-300">
            Role: <span class="font-semibold">{{ data.permissions.roleLabel }}</span> ·
            {{ data.scopeLabel }}
          </p>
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

        <template v-if="embeddedModule">
          <div class="space-y-2">
            <div class="flex items-center gap-2">
              <button
                type="button"
                class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                @click="closeEmbeddedModule()"
              >
                ← Dashboard
              </button>
              <span class="min-w-0 flex-1 truncate text-sm font-semibold">
                {{ embeddedModule.title }}
              </span>
              <button
                type="button"
                class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                aria-label="Reload module"
                @click="retryEmbeddedModule()"
              >
                ↻
              </button>
            </div>
            <p
              v-if="embeddedLoading"
              class="rounded-xl bg-white p-4 text-sm text-gray-500 dark:bg-gray-900"
            >
              Opening {{ embeddedModule.title }}…
            </p>
            <div
              v-else-if="embeddedError"
              class="space-y-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
            >
              <p>{{ embeddedError }}</p>
              <button
                type="button"
                class="min-h-11 rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white"
                @click="retryEmbeddedModule()"
              >
                Try again
              </button>
            </div>
            <iframe
              v-else-if="embeddedReady"
              :key="embeddedFrameKey"
              :src="embeddedUrl"
              :title="embeddedModule.title"
              class="afc-telegram-iframe h-[calc(100dvh-190px)] min-h-[420px] w-full rounded-xl border border-gray-200 bg-white sm:min-h-[520px] dark:border-gray-800 dark:bg-gray-950"
              allow="clipboard-write; camera; geolocation"
            />
          </div>
        </template>
        <template v-else>
          <div v-if="activeTab === 'overview'" class="space-y-3">
            <div
              v-if="sections.length === 0"
              class="rounded-2xl border border-amber-200 bg-gradient-to-r from-amber-50 to-orange-50 p-4 text-sm text-amber-900 shadow-sm dark:border-amber-900/60 dark:from-amber-950/40 dark:to-orange-950/30 dark:text-amber-100"
            >
              No actions are available for your role yet. Your overview data below is
              scoped to your branch.
            </div>
            <section
              v-for="section in sections"
              :key="section.key"
              class="overflow-hidden rounded-2xl border shadow-sm transition-shadow hover:shadow-md"
              :class="sectionTheme(section.key).card"
            >
              <button
                type="button"
                class="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left"
                :aria-expanded="openSections[section.key] === true"
                @click="toggleSection(section.key)"
              >
                <span
                  class="flex size-10 shrink-0 items-center justify-center rounded-xl"
                  :class="sectionTheme(section.key).iconBox"
                >
                  <UIcon :name="section.icon" class="size-5 shrink-0" />
                </span>
                <span class="min-w-0 flex-1">
                  <span
                    class="block text-sm font-bold"
                    :class="sectionTheme(section.key).title"
                    >{{ section.label }}</span
                  >
                  <span class="block text-xs" :class="sectionTheme(section.key).desc">{{
                    section.description
                  }}</span>
                </span>
                <span
                  class="rounded-full px-2.5 py-0.5 text-[11px] font-bold"
                  :class="sectionTheme(section.key).count"
                >
                  {{ section.tiles.length }}
                </span>
                <UIcon
                  :name="
                    openSections[section.key] === true
                      ? 'i-lucide-chevron-up'
                      : 'i-lucide-chevron-down'
                  "
                  class="size-4 shrink-0 opacity-70"
                  :class="sectionTheme(section.key).title"
                />
              </button>
              <div
                v-if="openSections[section.key] === true"
                class="grid grid-cols-1 gap-2 border-t p-3 min-[340px]:grid-cols-2"
                :class="sectionTheme(section.key).divider"
              >
                <button
                  v-for="tile in section.tiles"
                  :key="tile.key"
                  type="button"
                  class="flex min-h-20 min-w-0 flex-col items-start gap-1 rounded-xl border p-3 text-left shadow-sm transition active:scale-[0.98]"
                  :class="sectionTheme(section.key).tile"
                  @click="
                    tile.to
                      ? openPortal(tile.to, tile.label)
                      : openTile(tile.tab, tile.scannerEventId)
                  "
                >
                  <span class="flex w-full items-start justify-between gap-1">
                    <UIcon
                      :name="tile.icon"
                      class="size-5"
                      :class="sectionTheme(section.key).tileIcon"
                    />
                    <UIcon
                      v-if="tile.to"
                      name="i-lucide-app-window"
                      class="size-3.5 text-gray-400"
                    />
                  </span>
                  <span class="max-w-full break-words text-sm font-semibold">{{
                    tile.label
                  }}</span>
                  <span class="max-w-full break-words text-[11px] text-gray-500">{{
                    tile.description
                  }}</span>
                </button>
              </div>
            </section>
          </div>
          <div v-else class="flex items-center justify-between gap-2">
            <button
              type="button"
              class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
              @click="activeTab = 'overview'"
            >
              ← Dashboard
            </button>
            <span class="text-xs font-semibold text-gray-500">{{ activeTileLabel }}</span>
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
            <div
              v-if="data.permissions.canViewAttendanceOverview"
              class="grid grid-cols-2 gap-3"
            >
              <div
                class="rounded-2xl border border-afc-100 bg-white p-4 shadow-sm dark:border-afc-900/60 dark:bg-gray-900"
              >
                <p class="text-xs font-semibold text-afc-700 dark:text-afc-200">
                  Last 7 days attendance
                </p>
                <p
                  class="mt-1 text-2xl font-bold tabular-nums text-afc-950 dark:text-white"
                >
                  {{ data.attendance.last7Total }}
                </p>
                <p class="text-xs text-gray-500 dark:text-gray-400">
                  {{ data.attendance.last7Sessions }} session(s)
                </p>
              </div>
              <div
                class="rounded-2xl border border-afc-gold-200 bg-afc-gold-50/60 p-4 shadow-sm dark:border-afc-gold-900/50 dark:bg-afc-gold-950/20"
              >
                <p class="text-xs font-semibold text-afc-gold-800 dark:text-afc-gold-200">
                  4-week average
                </p>
                <p
                  class="mt-1 text-2xl font-bold tabular-nums text-afc-950 dark:text-white"
                >
                  {{
                    data.attendance.average28 === null ? '—' : data.attendance.average28
                  }}
                </p>
                <p class="text-xs text-afc-gold-800/80 dark:text-afc-gold-200/80">
                  {{ data.attendance.sessions28 }} session(s)
                </p>
              </div>
            </div>

            <div
              v-if="data.permissions.canViewEventsOverview"
              class="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-900"
            >
              <h2 class="text-sm font-bold text-afc-950 dark:text-afc-100">
                Upcoming events
              </h2>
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

            <div
              v-if="data.permissions.canViewAttendanceOverview"
              class="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-900"
            >
              <h2 class="text-sm font-bold text-afc-950 dark:text-afc-100">
                Recent attendance
              </h2>
              <ul v-if="data.attendance.recent.length > 0" class="mt-3 space-y-1 text-sm">
                <li
                  v-for="row in data.attendance.recent"
                  :key="row.id"
                  class="border-b border-gray-100 pb-1.5 last:border-0 dark:border-gray-800"
                >
                  <div class="flex justify-between gap-3">
                    <span class="truncate"
                      >{{ formatLongDate(row.date) }} · {{ row.title }}</span
                    >
                    <span class="font-semibold tabular-nums">{{ row.headcount }}</span>
                  </div>
                  <p
                    v-if="
                      row.preacherName ||
                      row.sermonTopic ||
                      row.lessonNumber ||
                      row.lessonTitle
                    "
                    class="mt-0.5 text-xs text-gray-500"
                  >
                    <template v-if="row.preacherName || row.sermonTopic">
                      Preacher: {{ row.preacherName || '—' }} · Topic:
                      {{ row.sermonTopic || '—' }}
                    </template>
                    <template v-if="row.lessonNumber || row.lessonTitle">
                      {{ row.lessonNumber ? `Lesson ${row.lessonNumber}` : 'Lesson' }}
                      <template v-if="row.lessonTitle"> — {{ row.lessonTitle }}</template>
                    </template>
                  </p>
                </li>
              </ul>
              <p v-else class="mt-2 text-sm text-gray-500">
                No attendance sessions recorded recently.
              </p>
            </div>

            <div
              v-if="data.permissions.canViewReportsOverview"
              class="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-900"
            >
              <h2 class="text-sm font-bold text-afc-950 dark:text-afc-100">
                Recent branch reports
              </h2>
              <ul v-if="data.reports.length > 0" class="mt-3 space-y-2 text-sm">
                <li
                  v-for="report in data.reports"
                  :key="report.id"
                  class="border-b border-gray-100 pb-2 last:border-0 dark:border-gray-800"
                >
                  <div class="flex items-center justify-between gap-2">
                    <span class="font-medium"
                      >{{ formatMonthYear(report.month) }} · {{ report.branchName }}</span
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
              <p v-if="attendanceLoadingExisting" class="text-xs text-gray-500">
                Checking existing attendance…
              </p>
              <p
                v-else-if="attendanceExistingNotice"
                class="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                {{ attendanceExistingNotice }}
              </p>
              <div class="grid gap-3 sm:grid-cols-2">
                <label class="text-xs text-gray-500">
                  Branch
                  <select
                    v-model="attendanceForm.branch"
                    :class="inputClass"
                    class="mt-1"
                  >
                    <option
                      v-for="branch in branches"
                      :key="branch.id"
                      :value="branch.id"
                    >
                      {{ branch.name }}
                    </option>
                  </select>
                </label>
                <label class="text-xs text-gray-500">
                  Date (day / month / year)
                  <span class="mt-1 block">
                    <TelegramDateSelect
                      v-model="attendanceForm.service_date"
                      aria-label="Attendance date"
                    />
                  </span>
                  <span
                    v-if="attendanceSpecialDateError"
                    class="mt-1 block text-xs font-medium text-red-600"
                    role="alert"
                  >
                    {{ attendanceSpecialDateError }}
                  </span>
                </label>
                <label class="text-xs text-gray-500 sm:col-span-2">
                  Service
                  <select
                    v-model="attendanceForm.service_key"
                    :class="inputClass"
                    class="mt-1"
                  >
                    <option value="full_sunday">
                      Full Sunday attendance — all services at once
                    </option>
                    <option value="prayer_room">Prayer Room</option>
                    <option value="sunday_school">Adult Sunday School</option>
                    <option value="elementary">Elementary Sunday School</option>
                    <option value="devotional_children">Elementary Service</option>
                    <option value="devotional_adults">Adults Devotional Service</option>
                    <option value="youth">Young People Service</option>
                    <option value="revival">
                      Evening Revival & Evangelistic Service
                    </option>
                    <option value="bible_study">Bible Study</option>
                    <option value="special">Special program</option>
                  </select>
                </label>
                <label
                  v-if="attendanceForm.service_key === 'special'"
                  class="text-xs text-gray-500 sm:col-span-2"
                >
                  Special programme
                  <select
                    v-model="attendanceForm.special_program"
                    :class="inputClass"
                    class="mt-1"
                    aria-label="Special programme type"
                    @change="scheduleAttendanceExistingLoad()"
                  >
                    <option
                      v-for="option in attendanceSpecialProgramOptions"
                      :key="option.value"
                      :value="option.value"
                    >
                      {{ option.label }}
                    </option>
                  </select>
                </label>
                <label
                  v-if="attendanceForm.service_key === 'special'"
                  class="text-xs text-gray-500 sm:col-span-2"
                >
                  Programme name / title
                  <input
                    v-model="attendanceForm.special_title"
                    :class="inputClass"
                    class="mt-1"
                    placeholder="e.g. Thanksgiving Service (optional if type selected)"
                  />
                </label>
                <label
                  v-if="
                    attendanceForm.service_key === 'bible_study' ||
                    attendanceForm.service_key === 'full_sunday'
                  "
                  class="text-xs text-gray-500 sm:col-span-2"
                >
                  Bible Study location
                  <select
                    v-model="attendanceForm.centre_id"
                    :class="inputClass"
                    class="mt-1"
                    @change="setAttendanceCentre(attendanceForm.centre_id)"
                  >
                    <option value="">Church (main)</option>
                    <option
                      v-for="centre in attendanceBibleCentreOptions"
                      :key="centre.id"
                      :value="centre.id"
                    >
                      {{ centre.name
                      }}{{
                        centre.status && centre.status !== 'active' ? ' (inactive)' : ''
                      }}
                    </option>
                  </select>
                </label>
                <label
                  v-if="
                    hasInactiveAttendanceCentres &&
                    (attendanceForm.service_key === 'bible_study' ||
                      attendanceForm.service_key === 'full_sunday')
                  "
                  class="flex min-h-11 items-center gap-2 text-xs text-gray-600 sm:col-span-2 dark:text-gray-300"
                >
                  <input
                    v-model="showInactiveAttendanceCentres"
                    type="checkbox"
                    class="size-4"
                  />
                  Show inactive Bible Study centres
                </label>
                <template
                  v-if="
                    attendanceForm.service_key === 'devotional_adults' ||
                    attendanceForm.service_key === 'devotional_children' ||
                    attendanceForm.service_key === 'revival'
                  "
                >
                  <label class="text-xs text-gray-500">
                    Preacher's name
                    <input
                      v-model="attendanceForm.preacher_name"
                      :class="inputClass"
                      class="mt-1"
                      placeholder="Who preached?"
                    />
                  </label>
                  <label class="text-xs text-gray-500">
                    Topic
                    <input
                      v-model="attendanceForm.sermon_topic"
                      :class="inputClass"
                      class="mt-1"
                      placeholder="Topic / theme"
                    />
                  </label>
                </template>
                <template v-if="attendanceForm.service_key === 'youth'">
                  <label class="text-xs text-gray-500">
                    Theme
                    <input
                      v-model="attendanceForm.youth_theme"
                      :class="inputClass"
                      class="mt-1"
                      placeholder="Youth service theme"
                    />
                  </label>
                  <label class="text-xs text-gray-500">
                    Anchor
                    <input
                      v-model="attendanceForm.youth_anchor"
                      :class="inputClass"
                      class="mt-1"
                      placeholder="Anchor scripture / text"
                    />
                  </label>
                </template>
                <template
                  v-if="
                    attendanceForm.service_key === 'sunday_school' ||
                    attendanceForm.service_key === 'elementary'
                  "
                >
                  <label class="text-xs text-gray-500">
                    Lesson number
                    <input
                      v-model="attendanceForm.lesson_number"
                      :class="inputClass"
                      class="mt-1"
                      placeholder="e.g. Lesson 12"
                    />
                  </label>
                  <label class="text-xs text-gray-500">
                    Lesson title
                    <input
                      v-model="attendanceForm.lesson_title"
                      :class="inputClass"
                      class="mt-1"
                      placeholder="Lesson title / theme"
                    />
                  </label>
                </template>
              </div>
              <p
                v-if="attendanceForm.service_key !== 'full_sunday'"
                class="text-xs text-gray-500"
              >
                {{ attendanceShapeHint }}
              </p>
              <label
                v-if="attendanceForm.service_key === 'sunday_school'"
                class="flex min-h-11 items-center gap-2 rounded-lg bg-gray-50 px-2 text-xs dark:bg-gray-950"
              >
                <input
                  v-model="attendanceForm.central_class"
                  type="checkbox"
                  class="size-5"
                />
                Central / combined class (record only Adults and Children male/female)
              </label>
              <label
                v-if="attendanceForm.service_key === 'elementary'"
                class="flex min-h-11 items-center gap-2 rounded-lg bg-gray-50 px-2 text-xs dark:bg-gray-950"
              >
                <input
                  v-model="attendanceForm.combined_class"
                  type="checkbox"
                  class="size-5"
                />
                Combined class (record one Combined Elementary class row)
              </label>
              <div
                v-if="attendanceForm.service_key !== 'full_sunday'"
                class="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-800"
              >
                <table v-table-standard class="min-w-full text-left text-xs">
                  <thead class="bg-gray-50 text-gray-500 dark:bg-gray-950">
                    <tr>
                      <th class="px-2 py-2 font-medium">
                        {{
                          attendanceForm.service_key === 'prayer_room' ? 'Time' : 'Group'
                        }}
                      </th>
                      <th class="px-2 py-2 font-medium">Male</th>
                      <th class="px-2 py-2 font-medium">Female</th>
                      <th class="px-2 py-2 text-right font-medium">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="row in attendanceRows"
                      :key="row.category"
                      class="border-t border-gray-100 dark:border-gray-800"
                    >
                      <td class="px-2 py-2 font-medium">{{ row.label }}</td>
                      <td class="px-2 py-2">
                        <input
                          v-model.number="row.male"
                          type="number"
                          min="0"
                          :class="inputClass"
                          class="w-20"
                          :aria-label="`${row.label} male`"
                        />
                      </td>
                      <td class="px-2 py-2">
                        <input
                          v-model.number="row.female"
                          type="number"
                          min="0"
                          :class="inputClass"
                          class="w-20"
                          :aria-label="`${row.label} female`"
                        />
                      </td>
                      <td class="px-2 py-2 text-right font-semibold tabular-nums">
                        {{ attendanceRowTotal(row) }}
                      </td>
                    </tr>
                  </tbody>
                  <tfoot
                    class="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-950"
                  >
                    <tr>
                      <th class="px-2 py-2 text-left font-semibold">Total</th>
                      <th class="px-2 py-2 text-left tabular-nums">
                        {{ attendanceTotalMale }}
                      </th>
                      <th class="px-2 py-2 text-left tabular-nums">
                        {{ attendanceTotalFemale }}
                      </th>
                      <th class="px-2 py-2 text-right font-bold tabular-nums">
                        {{ attendanceGrandTotal }}
                      </th>
                    </tr>
                  </tfoot>
                </table>
              </div>
              <div v-if="attendanceForm.service_key === 'full_sunday'" class="space-y-3">
                <p
                  class="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500 dark:bg-gray-950"
                >
                  Full Sunday attendance for
                  {{ selectedAttendanceBranch()?.name || 'branch' }} —
                  {{ formatFriendlyDate(attendanceForm.service_date) }}. All services,
                  Bible Study, blessings, newcomers and child dedications save together.
                </p>
                <label
                  class="flex min-h-11 items-center gap-2 rounded-lg bg-gray-50 px-2 text-xs dark:bg-gray-950"
                >
                  <input
                    v-model="attendanceForm.extended_sunday_school"
                    type="checkbox"
                    class="size-5"
                  />
                  Extended Sunday School (Sunday School continued into Adults Devotional
                  Service)
                </label>
                <div
                  v-for="svc in fullAttendanceServices"
                  :key="svc.service_key"
                  class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
                >
                  <div class="flex items-center justify-between gap-2">
                    <p class="text-xs font-semibold">{{ svc.label }}</p>
                    <label class="flex items-center gap-1 text-xs">
                      <input v-model="svc.held" type="checkbox" class="size-4" />
                      Held
                    </label>
                  </div>
                  <label
                    v-if="svc.service_key === 'sunday_school'"
                    class="mt-2 flex min-h-9 items-center gap-2 text-xs text-gray-600 dark:text-gray-300"
                  >
                    <input
                      v-model="svc.central_class"
                      type="checkbox"
                      class="size-4"
                      @change="resetFullServiceRows(svc)"
                    />
                    Central / combined class (Adults and Children male/female)
                  </label>
                  <label
                    v-if="svc.service_key === 'elementary'"
                    class="mt-2 flex min-h-9 items-center gap-2 text-xs text-gray-600 dark:text-gray-300"
                  >
                    <input
                      v-model="svc.combined_class"
                      type="checkbox"
                      class="size-4"
                      @change="resetFullServiceRows(svc)"
                    />
                    Combined class (one Combined Elementary class row)
                  </label>
                  <div
                    v-if="
                      svc.held &&
                      (svc.service_key === 'devotional_adults' ||
                        svc.service_key === 'devotional_children' ||
                        svc.service_key === 'revival')
                    "
                    class="mt-2 grid gap-2 sm:grid-cols-2"
                  >
                    <label class="text-xs text-gray-500">
                      Preacher's name
                      <input
                        v-model="svc.preacher_name"
                        :class="inputClass"
                        class="mt-1"
                        placeholder="Who preached?"
                      />
                    </label>
                    <label class="text-xs text-gray-500">
                      Topic
                      <input
                        v-model="svc.sermon_topic"
                        :class="inputClass"
                        class="mt-1"
                        placeholder="Topic / theme"
                      />
                    </label>
                  </div>
                  <div
                    v-if="
                      svc.held &&
                      (svc.service_key === 'sunday_school' ||
                        svc.service_key === 'elementary')
                    "
                    class="mt-2 grid gap-2 sm:grid-cols-2"
                  >
                    <label class="text-xs text-gray-500">
                      Lesson number
                      <input
                        v-model="svc.lesson_number"
                        :class="inputClass"
                        class="mt-1"
                        placeholder="e.g. Lesson 12"
                      />
                    </label>
                    <label class="text-xs text-gray-500">
                      Lesson title
                      <input
                        v-model="svc.lesson_title"
                        :class="inputClass"
                        class="mt-1"
                        placeholder="Lesson title / theme"
                      />
                    </label>
                  </div>
                  <div
                    v-if="svc.held && svc.service_key === 'youth'"
                    class="mt-2 grid gap-2 sm:grid-cols-2"
                  >
                    <label class="text-xs text-gray-500">
                      Theme
                      <input
                        v-model="svc.youth_theme"
                        :class="inputClass"
                        class="mt-1"
                        placeholder="Youth service theme"
                      />
                    </label>
                    <label class="text-xs text-gray-500">
                      Anchor
                      <input
                        v-model="svc.youth_anchor"
                        :class="inputClass"
                        class="mt-1"
                        placeholder="Anchor scripture / text"
                      />
                    </label>
                  </div>
                  <p
                    v-if="svc.service_key === 'bible_study'"
                    class="mt-1 text-[11px] text-gray-500"
                  >
                    Wednesday
                    {{
                      formatFriendlyDate(
                        previousWednesdayIso(attendanceForm.service_date),
                      )
                    }}
                  </p>
                  <div v-if="svc.held" class="mt-2 overflow-x-auto">
                    <table v-table-standard class="min-w-full text-left text-xs">
                      <thead class="text-gray-500">
                        <tr>
                          <th class="px-1 py-1 font-medium">
                            {{ svc.service_key === 'prayer_room' ? 'Time' : 'Group' }}
                          </th>
                          <th class="px-1 py-1 font-medium">Male</th>
                          <th class="px-1 py-1 font-medium">Female</th>
                          <th class="px-1 py-1 text-right font-medium">Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr
                          v-for="row in svc.rows"
                          :key="`${svc.service_key}:${row.category}`"
                          class="border-t border-gray-100 dark:border-gray-800"
                        >
                          <td class="px-1 py-1 font-medium">{{ row.label }}</td>
                          <td class="px-1 py-1">
                            <input
                              v-model.number="row.male"
                              type="number"
                              min="0"
                              :class="inputClass"
                              class="w-20"
                              :aria-label="`${svc.label} ${row.label} male`"
                            />
                          </td>
                          <td class="px-1 py-1">
                            <input
                              v-model.number="row.female"
                              type="number"
                              min="0"
                              :class="inputClass"
                              class="w-20"
                              :aria-label="`${svc.label} ${row.label} female`"
                            />
                          </td>
                          <td class="px-1 py-1 text-right font-semibold tabular-nums">
                            {{ attendanceRowTotal(row) }}
                          </td>
                        </tr>
                      </tbody>
                      <tfoot class="border-t border-gray-200 dark:border-gray-700">
                        <tr>
                          <th class="px-1 py-1 text-left font-semibold">Total</th>
                          <th class="px-1 py-1 text-left tabular-nums">
                            {{
                              svc.rows.reduce(
                                (sum: number, row: MiniAttendanceRow) =>
                                  sum + Number(row.male || 0),
                                0,
                              )
                            }}
                          </th>
                          <th class="px-1 py-1 text-left tabular-nums">
                            {{
                              svc.rows.reduce(
                                (sum: number, row: MiniAttendanceRow) =>
                                  sum + Number(row.female || 0),
                                0,
                              )
                            }}
                          </th>
                          <th class="px-1 py-1 text-right font-bold tabular-nums">
                            {{ fullServiceTotal(svc) }}
                          </th>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              </div>
              <div
                v-if="
                  attendanceForm.service_key === 'devotional_adults' ||
                  attendanceForm.service_key === 'devotional_children' ||
                  attendanceForm.service_key === 'special' ||
                  attendanceForm.service_key === 'elementary' ||
                  attendanceForm.service_key === 'full_sunday'
                "
                class="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
              >
                <div class="flex items-center justify-between gap-2">
                  <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Newcomers — bio details
                  </p>
                  <button
                    type="button"
                    class="min-h-9 rounded-md border border-gray-300 px-2.5 text-xs font-medium dark:border-gray-700"
                    @click="addAttendanceNewcomer()"
                  >
                    + Add newcomer
                  </button>
                </div>
                <p class="text-[11px] text-gray-500">
                  Capture each newcomer’s name and contact for follow-up (saved to the
                  visitors register).
                </p>
                <div
                  v-for="(entry, index) in attendanceNewcomers"
                  :key="index"
                  class="space-y-2 rounded-lg bg-gray-50 p-2 dark:bg-gray-950"
                >
                  <div class="grid gap-2 sm:grid-cols-2">
                    <input
                      v-model="entry.visitor_first_name"
                      :class="inputClass"
                      placeholder="First name"
                      :aria-label="`Newcomer ${index + 1} first name`"
                    />
                    <input
                      v-model="entry.visitor_last_name"
                      :class="inputClass"
                      placeholder="Last name"
                      :aria-label="`Newcomer ${index + 1} last name`"
                    />
                    <input
                      v-model="entry.phone"
                      :class="inputClass"
                      placeholder="Phone"
                      :aria-label="`Newcomer ${index + 1} phone`"
                    />
                    <input
                      v-model="entry.email"
                      :class="inputClass"
                      placeholder="Email"
                      :aria-label="`Newcomer ${index + 1} email`"
                    />
                    <select
                      v-model="entry.age_group"
                      :class="inputClass"
                      :aria-label="`Newcomer ${index + 1} age group`"
                    >
                      <option value="adult">Adult</option>
                      <option value="youth">Youth</option>
                      <option value="teen">Teen</option>
                      <option value="child">Child</option>
                      <option value="unknown">Unknown</option>
                    </select>
                    <input
                      v-model="entry.address"
                      :class="inputClass"
                      placeholder="Address / area"
                      :aria-label="`Newcomer ${index + 1} address`"
                    />
                  </div>
                  <input
                    v-model="entry.notes"
                    :class="inputClass"
                    placeholder="Notes for follow-up"
                    :aria-label="`Newcomer ${index + 1} notes`"
                  />
                  <button
                    type="button"
                    class="text-xs font-medium text-red-600"
                    @click="removeAttendanceNewcomer(index)"
                  >
                    Remove
                  </button>
                </div>
                <label
                  v-if="attendanceForm.service_key === 'devotional_adults'"
                  class="flex min-h-11 items-center gap-2 rounded-lg bg-gray-50 px-2 text-xs dark:bg-gray-950"
                >
                  <input
                    v-model="attendanceForm.extended_sunday_school"
                    type="checkbox"
                    class="size-5"
                  />
                  Extended Sunday School (Sunday School continued into this Devotional
                  Service)
                </label>
              </div>
              <p
                v-if="
                  attendanceForm.service_key !== 'devotional_adults' &&
                  attendanceForm.service_key !== 'devotional_children' &&
                  attendanceForm.service_key !== 'special' &&
                  attendanceForm.service_key !== 'elementary' &&
                  attendanceForm.service_key !== 'full_sunday'
                "
                class="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-500 dark:bg-gray-800 dark:text-gray-400"
              >
                Newcomers are recorded with the Adults Devotional Service and Elementary
                Sunday School Sunday services; blessings and child dedications are
                recorded with the Adults Devotional Service. Choose “Full Sunday
                attendance” to capture all services together.
              </p>
              <div
                v-if="
                  attendanceForm.service_key === 'devotional_adults' ||
                  attendanceForm.service_key === 'full_sunday'
                "
                class="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
              >
                <div class="flex items-center justify-between gap-2">
                  <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Child dedications — Devotional Service
                  </p>
                  <button
                    type="button"
                    class="min-h-9 rounded-md border border-gray-300 px-2.5 text-xs font-medium dark:border-gray-700"
                    @click="addAttendanceChildDedication()"
                  >
                    + Add dedication
                  </button>
                </div>
                <p
                  v-if="attendanceChildDedications.length === 0"
                  class="text-[11px] text-gray-500"
                >
                  Add each child or multiple birth (twins/triplets) with date of birth,
                  gender and parents. Select parents from People or tick “Not a member” to
                  type a name.
                </p>
                <div
                  v-for="(dedication, dedIndex) in attendanceChildDedications"
                  :key="`ded-${dedIndex}`"
                  class="space-y-2 rounded-lg bg-gray-50 p-2 dark:bg-gray-950"
                >
                  <label class="text-xs text-gray-500">
                    Date of birth
                    <span class="mt-1 block">
                      <TelegramDateSelect
                        v-model="dedication.date_of_birth"
                        :aria-label="`Dedication ${dedIndex + 1} date of birth`"
                      />
                    </span>
                  </label>
                  <div class="grid gap-2 sm:grid-cols-2">
                    <div class="space-y-1">
                      <label
                        class="flex items-center justify-between gap-2 text-xs text-gray-500"
                      >
                        Father
                        <span class="flex items-center gap-1">
                          <input
                            v-model="dedication.father_not_member"
                            type="checkbox"
                            class="size-4"
                          />
                          Not a member
                        </span>
                      </label>
                      <select
                        v-if="!dedication.father_not_member"
                        v-model="dedication.father_person"
                        :class="inputClass"
                        :aria-label="`Dedication ${dedIndex + 1} father`"
                        @change="
                          setDedicationParent(
                            dedication,
                            'father',
                            dedication.father_person,
                          )
                        "
                      >
                        <option value="">Select father from People</option>
                        <option
                          v-for="member in attendanceMembers"
                          :key="member.id"
                          :value="member.id"
                        >
                          {{ member.name }}
                        </option>
                      </select>
                      <input
                        v-else
                        v-model="dedication.father_name"
                        :class="inputClass"
                        placeholder="Father’s full name"
                        :aria-label="`Dedication ${dedIndex + 1} father name`"
                      />
                    </div>
                    <div class="space-y-1">
                      <label
                        class="flex items-center justify-between gap-2 text-xs text-gray-500"
                      >
                        Mother
                        <span class="flex items-center gap-1">
                          <input
                            v-model="dedication.mother_not_member"
                            type="checkbox"
                            class="size-4"
                          />
                          Not a member
                        </span>
                      </label>
                      <select
                        v-if="!dedication.mother_not_member"
                        v-model="dedication.mother_person"
                        :class="inputClass"
                        :aria-label="`Dedication ${dedIndex + 1} mother`"
                        @change="
                          setDedicationParent(
                            dedication,
                            'mother',
                            dedication.mother_person,
                          )
                        "
                      >
                        <option value="">Select mother from People</option>
                        <option
                          v-for="member in attendanceMembers"
                          :key="member.id"
                          :value="member.id"
                        >
                          {{ member.name }}
                        </option>
                      </select>
                      <input
                        v-else
                        v-model="dedication.mother_name"
                        :class="inputClass"
                        placeholder="Mother’s full name"
                        :aria-label="`Dedication ${dedIndex + 1} mother name`"
                      />
                    </div>
                  </div>
                  <div class="space-y-2">
                    <div
                      v-for="(child, childIndex) in dedication.children"
                      :key="childIndex"
                      class="grid gap-2 sm:grid-cols-[1fr_8rem_auto] sm:items-end"
                    >
                      <label class="text-xs text-gray-500">
                        Child {{ childIndex + 1 }} name{{
                          dedication.children.length > 1 ? ' (multiple birth)' : ''
                        }}
                        <input
                          v-model="child.name"
                          :class="inputClass"
                          class="mt-1"
                          :aria-label="`Dedication ${dedIndex + 1} child ${childIndex + 1} name`"
                        />
                      </label>
                      <label class="text-xs text-gray-500">
                        Gender
                        <select
                          v-model="child.gender"
                          :class="inputClass"
                          class="mt-1"
                          :aria-label="`Dedication ${dedIndex + 1} child ${childIndex + 1} gender`"
                        >
                          <option value="male">Male</option>
                          <option value="female">Female</option>
                        </select>
                      </label>
                      <button
                        v-if="dedication.children.length > 1"
                        type="button"
                        class="min-h-9 text-xs font-medium text-red-600"
                        @click="removeDedicationChild(dedication, childIndex)"
                      >
                        Remove
                      </button>
                    </div>
                    <button
                      type="button"
                      class="min-h-9 rounded-md border border-gray-300 px-2.5 text-xs font-medium dark:border-gray-700"
                      @click="addDedicationChild(dedication)"
                    >
                      + Add twin / triplet
                    </button>
                  </div>
                  <button
                    type="button"
                    class="text-xs font-medium text-red-600"
                    @click="removeAttendanceChildDedication(dedIndex)"
                  >
                    Remove dedication
                  </button>
                </div>
              </div>
              <div
                v-if="
                  attendanceForm.service_key === 'devotional_adults' ||
                  attendanceForm.service_key === 'special' ||
                  attendanceForm.service_key === 'full_sunday'
                "
              >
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
            <div
              v-if="data.permissions.canCreateSundaySchoolClass"
              class="rounded-xl bg-white p-4 dark:bg-gray-900"
            >
              <div class="flex items-center justify-between gap-2">
                <div>
                  <h2 class="text-sm font-semibold">Sunday School classes</h2>
                  <p class="text-xs text-gray-500">
                    Pastors, branch/zone leaders and class admins can create a class.
                  </p>
                </div>
                <button
                  type="button"
                  class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                  @click="ssShowNewClass = !ssShowNewClass"
                >
                  {{ ssShowNewClass ? 'Close' : '+ New class' }}
                </button>
              </div>
              <div v-if="ssShowNewClass" class="mt-3 space-y-3">
                <p v-if="ssNewClassError" class="text-xs text-red-600 dark:text-red-400">
                  {{ ssNewClassError }}
                </p>
                <div class="grid gap-3 sm:grid-cols-2">
                  <label class="text-xs text-gray-500 sm:col-span-2">
                    Class name
                    <input
                      v-model="ssNewClass.class_name"
                      :class="inputClass"
                      class="mt-1"
                      placeholder="e.g. Junior English"
                    />
                  </label>
                  <label class="text-xs text-gray-500">
                    Branch
                    <select v-model="ssNewClass.branch" :class="inputClass" class="mt-1">
                      <option
                        v-for="branch in branches"
                        :key="branch.id"
                        :value="branch.id"
                      >
                        {{ branch.name }}
                      </option>
                    </select>
                  </label>
                  <label class="text-xs text-gray-500">
                    Section
                    <select v-model="ssNewClass.level" :class="inputClass" class="mt-1">
                      <option value="elementary">Elementary</option>
                      <option value="junior">Junior</option>
                      <option value="senior">Senior</option>
                    </select>
                  </label>
                  <template v-if="ssNewClass.level === 'elementary'">
                    <label class="text-xs text-gray-500">
                      Age from
                      <input
                        v-model="ssNewClass.age_min"
                        type="number"
                        min="0"
                        :max="ELEMENTARY_MAX_AGE"
                        :class="inputClass"
                        class="mt-1"
                      />
                    </label>
                    <label class="text-xs text-gray-500">
                      Age to (max 13)
                      <input
                        v-model="ssNewClass.age_max"
                        type="number"
                        min="0"
                        :max="ELEMENTARY_MAX_AGE"
                        :class="inputClass"
                        class="mt-1"
                      />
                    </label>
                  </template>
                  <p
                    v-else
                    class="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600 sm:col-span-2 dark:bg-gray-800 dark:text-gray-300"
                  >
                    {{
                      ssNewClass.level === 'junior'
                        ? 'Junior classes are fixed at ages 13–17.'
                        : 'Senior classes are fixed at ages 18 and above.'
                    }}
                  </p>
                  <label class="text-xs text-gray-500">
                    Language
                    <select
                      v-model="ssNewClass.language"
                      :class="inputClass"
                      class="mt-1"
                    >
                      <option value="english">English</option>
                      <option value="yoruba">Yoruba</option>
                      <option value="igbo">Igbo</option>
                      <option value="sign_language">Sign Language</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                  <label class="text-xs text-gray-500">
                    Audience
                    <select v-model="ssNewClass.gender" :class="inputClass" class="mt-1">
                      <option value="all">All</option>
                      <option value="male">Male only</option>
                      <option value="female">Female only</option>
                    </select>
                  </label>
                </div>
                <button
                  type="button"
                  :disabled="ssNewClassSaving"
                  class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                  @click="createTelegramSundayClass()"
                >
                  {{ ssNewClassSaving ? 'Creating…' : 'Create Sunday School class' }}
                </button>
              </div>
            </div>
            <form
              v-if="data.permissions.canSubmitSundaySchool"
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
                    <option
                      v-for="branch in branches"
                      :key="branch.id"
                      :value="branch.id"
                    >
                      {{ branch.name }}
                    </option>
                  </select>
                </label>
                <label class="text-xs text-gray-500">
                  Sunday date (day / month / year)
                  <span class="mt-1 block">
                    <TelegramDateSelect
                      v-model="ssDate"
                      aria-label="Sunday date"
                      @change="loadSundaySchool()"
                    />
                  </span>
                </label>
              </div>
              <div
                v-if="ssLoading"
                role="status"
                aria-live="polite"
                class="text-sm text-gray-500"
              >
                Loading classes…
              </div>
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
                      {{ cls.name }} · {{ ssGenderLabel(cls.gender) }} ·
                      {{ cls.students.length }}
                      enrolled
                    </option>
                  </select>
                </label>
                <p
                  v-if="ssSelectedClass"
                  class="rounded-lg bg-primary-50 px-3 py-2 text-xs text-primary-900 dark:bg-primary-950/40 dark:text-primary-100"
                >
                  <strong>{{ ssSelectedClass.name }}</strong>
                  <span v-if="ssSelectedClass.level"> · {{ ssSelectedClass.level }}</span>
                  · {{ ssGenderLabel(ssSelectedClass.gender) }}
                  <span v-if="ssSelectedClass.language">
                    · {{ ssSelectedClass.language.replace('_', ' ') }}</span
                  >
                  <span v-if="ssClassAgeLabel(ssSelectedClass)">
                    · {{ ssClassAgeLabel(ssSelectedClass) }}</span
                  >
                </p>
                <div
                  v-if="ssSelectedClass && data.permissions.canEnrolSundaySchool"
                  class="space-y-2 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
                >
                  <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Enrol students
                  </p>
                  <input
                    v-model="ssEnrolSearch"
                    :class="inputClass"
                    placeholder="Search eligible students"
                    aria-label="Search eligible students"
                  />
                  <p v-if="ssEnrolError" class="text-xs text-red-600 dark:text-red-400">
                    {{ ssEnrolError }}
                  </p>
                  <p
                    v-if="ssEnrolMessage"
                    class="text-xs text-green-700 dark:text-green-300"
                  >
                    {{ ssEnrolMessage }}
                  </p>
                  <p
                    v-if="ssEnrolLoading"
                    role="status"
                    aria-live="polite"
                    class="text-xs text-gray-500"
                  >
                    Loading eligible students…
                  </p>
                  <p v-else-if="ssEnrolPool.length === 0" class="text-xs text-gray-500">
                    No eligible students in this class band/gender are waiting to enrol.
                  </p>
                  <div v-else class="space-y-1">
                    <div
                      v-for="person in ssEnrolPool"
                      :key="person.id"
                      class="flex min-h-11 items-center justify-between gap-2 rounded-lg bg-gray-50 px-2 text-xs dark:bg-gray-950"
                    >
                      <span>
                        {{ person.display_name }}
                        <span v-if="person.age != null"> · age {{ person.age }}</span>
                        <span v-if="person.gender"> · {{ person.gender }}</span>
                      </span>
                      <button
                        type="button"
                        :disabled="ssEnrolBusy === person.id"
                        class="min-h-9 rounded-md bg-primary-600 px-3 text-xs font-semibold text-white disabled:opacity-60"
                        @click="enrolTelegramStudent(person.id)"
                      >
                        {{ ssEnrolBusy === person.id ? 'Enrolling…' : 'Enrol' }}
                      </button>
                    </div>
                  </div>
                </div>
                <div v-if="ssSelectedClass" class="grid gap-3 sm:grid-cols-2">
                  <label class="text-xs text-gray-500">
                    Teacher for this Sunday
                    <select v-model="ssTeacherId" :class="inputClass" class="mt-1">
                      <option value="">Not assigned</option>
                      <option
                        v-for="teacher in ssTeacherOptions"
                        :key="teacher.value"
                        :value="teacher.value"
                      >
                        {{ teacher.label }}
                      </option>
                    </select>
                  </label>
                  <label class="text-xs text-gray-500">
                    Assistant teacher
                    <select v-model="ssAssistantId" :class="inputClass" class="mt-1">
                      <option value="">Not assigned</option>
                      <option
                        v-for="teacher in ssAssistantOptions"
                        :key="teacher.value"
                        :value="teacher.value"
                      >
                        {{ teacher.label }}
                      </option>
                    </select>
                  </label>
                  <label
                    class="flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 px-3 text-xs sm:col-span-2 dark:border-gray-800"
                  >
                    <input v-model="ssCombinedClass" type="checkbox" class="size-5" />
                    Combined class (one teacher for combined classes; each class still
                    marks its own attendance)
                  </label>
                  <label
                    class="flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 px-3 text-xs sm:col-span-2 dark:border-gray-800"
                  >
                    <input
                      v-model="ssExtendedDevotional"
                      type="checkbox"
                      class="size-5"
                    />
                    Sunday School extended into Devotional Service (Devotional marked as
                    Extended Sunday School)
                  </label>
                </div>
                <p
                  v-if="ssSelectedClass"
                  class="rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:bg-gray-800 dark:text-gray-300"
                >
                  Teacher for this Sunday:
                  <strong>{{ ssSelectedClass.teacher_name || 'Not mapped yet' }}</strong>
                  <span v-if="ssSelectedClass.assistant_name">
                    · Assistant: <strong>{{ ssSelectedClass.assistant_name }}</strong>
                  </span>
                </p>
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
                    <input
                      v-model="ssPresent[student.id]"
                      type="checkbox"
                      class="size-5"
                    />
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
              <h2 class="text-sm font-semibold">
                {{
                  youthEditingId
                    ? 'Edit youth monthly report'
                    : 'Submit youth monthly report'
                }}
              </h2>
              <div class="grid gap-3 sm:grid-cols-2">
                <label class="text-xs text-gray-500">
                  Branch
                  <select v-model="youthForm.branch" :class="inputClass" class="mt-1">
                    <option
                      v-for="branch in branches"
                      :key="branch.id"
                      :value="branch.id"
                    >
                      {{ branch.name }}
                    </option>
                  </select>
                </label>
                <label class="text-xs text-gray-500">
                  Month
                  <span class="mt-1 block">
                    <TelegramDateSelect
                      v-model="youthForm.report_month"
                      mode="month"
                      aria-label="Report month"
                    />
                  </span>
                </label>
                <div class="grid gap-2 sm:col-span-2 sm:grid-cols-3">
                  <label
                    class="flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
                  >
                    <input
                      v-model="youthForm.youth_service_held"
                      type="checkbox"
                      class="size-5"
                    />
                    Youth services held
                  </label>
                  <label
                    class="flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
                  >
                    <input
                      v-model="youthForm.prayer_meeting_held"
                      type="checkbox"
                      class="size-5"
                    />
                    Prayer meeting held
                  </label>
                  <label
                    class="flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
                  >
                    <input
                      v-model="youthForm.outreach_held"
                      type="checkbox"
                      class="size-5"
                    />
                    Outreach held
                  </label>
                </div>
                <label v-if="youthForm.youth_service_held" class="text-xs text-gray-500">
                  Number of youth services
                  <input
                    v-model.number="youthForm.youth_services_count"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <label v-if="youthForm.youth_service_held" class="text-xs text-gray-500">
                  Youth attendance total
                  <input
                    v-model.number="youthForm.youth_attendance_total"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <label v-if="youthForm.prayer_meeting_held" class="text-xs text-gray-500">
                  Number of prayer meetings
                  <input
                    v-model.number="youthForm.prayer_meetings_count"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <label v-if="youthForm.prayer_meeting_held" class="text-xs text-gray-500">
                  Prayer attendance total
                  <input
                    v-model.number="youthForm.prayer_attendance_total"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <label v-if="youthForm.outreach_held" class="text-xs text-gray-500">
                  Outreach count
                  <input
                    v-model.number="youthForm.outreach_count"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <label v-if="youthForm.outreach_held" class="text-xs text-gray-500">
                  Souls won
                  <input
                    v-model.number="youthForm.souls_won"
                    type="number"
                    min="0"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <label v-if="youthForm.outreach_held" class="text-xs text-gray-500">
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
              <p v-if="youthLoading" class="text-xs text-gray-500" role="status">
                Loading saved report…
              </p>
              <div v-if="youthLoadError" class="space-y-2" role="alert">
                <p class="text-xs text-red-600">{{ youthLoadError }}</p>
                <button
                  type="button"
                  class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-semibold dark:border-gray-700"
                  @click="loadYouthReport()"
                >
                  Retry loading report
                </button>
              </div>
              <p
                v-if="youthEditingId"
                class="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                Editing the saved report for {{ youthForm.report_month }}. Saving updates
                it.
              </p>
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
              <div
                v-if="youthExistingPhotos.length > 0"
                class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
              >
                <p class="text-xs font-semibold text-gray-600 dark:text-gray-300">
                  Photos already on this report
                </p>
                <div class="mt-2 grid grid-cols-3 gap-2">
                  <div
                    v-for="photo in youthExistingPhotos"
                    :key="photo.id"
                    class="overflow-hidden rounded-lg border border-gray-200 dark:border-gray-800"
                  >
                    <img
                      v-if="photo.previewUrl"
                      :src="photo.previewUrl"
                      :alt="photo.filename ?? 'Youth report photo'"
                      class="h-24 w-full object-cover"
                    />
                    <p class="truncate px-2 py-1 text-[11px] text-gray-500">
                      {{ photo.filename ?? 'photo' }}
                    </p>
                    <button
                      type="button"
                      class="min-h-9 w-full bg-red-50 px-2 text-xs font-semibold text-red-700 dark:bg-red-950/40 dark:text-red-300"
                      @click="deleteYouthExistingPhoto(photo)"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
              <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                <p class="text-xs text-gray-500">
                  Attach up to 6 photos of the month's activities.
                </p>
                <input
                  ref="youthPhotoInput"
                  type="file"
                  accept="image/*"
                  multiple
                  class="hidden"
                  @change="onYouthPhotoPick"
                />
                <button
                  type="button"
                  class="mt-2 min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-semibold disabled:opacity-60 dark:border-gray-700"
                  :disabled="youthPickBusy"
                  @click="chooseYouthPhotos"
                >
                  {{ youthPickBusy ? 'Preparing photos…' : 'Add photos' }}
                </button>
                <p v-if="youthPhotoError" class="mt-2 text-xs text-red-600" role="alert">
                  {{ youthPhotoError }}
                </p>
                <ul v-if="youthPhotos.length > 0" class="mt-2 space-y-1">
                  <li
                    v-for="(item, index) in youthPhotos"
                    :key="`${item.file.name}-${index}`"
                    class="flex items-center gap-2 rounded-lg bg-gray-50 px-2 py-1.5 text-xs dark:bg-gray-950"
                  >
                    <img
                      :src="item.previewUrl"
                      :alt="item.file.name"
                      class="size-10 shrink-0 rounded object-cover"
                    />
                    <span class="min-w-0 flex-1 truncate">{{ item.file.name }}</span>
                    <span class="text-gray-500">
                      {{ Math.max(1, Math.round(item.file.size / 1024)) }} KB
                    </span>
                    <button
                      type="button"
                      class="px-2 py-1 text-red-600"
                      :aria-label="`Remove ${item.file.name}`"
                      @click="removeYouthPhoto(index)"
                    >
                      Remove
                    </button>
                  </li>
                </ul>
              </div>
              <p
                v-if="submitMessage"
                role="status"
                class="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200"
              >
                {{ submitMessage }}
              </p>
              <p
                v-if="submitError"
                role="alert"
                class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
              >
                {{ submitError }}
              </p>
              <button
                type="submit"
                :disabled="
                  submitting ||
                  !youthForm.branch ||
                  youthLoading ||
                  Boolean(youthLoadError)
                "
                class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {{
                  submitting
                    ? 'Saving…'
                    : youthEditingId
                      ? 'Update youth report'
                      : 'Submit youth report'
                }}
              </button>
            </form>
          </template>

          <template v-else-if="activeTab === 'quarterly'">
            <form
              class="space-y-4 rounded-xl bg-white p-4 dark:bg-gray-900"
              @submit.prevent="submitQuarterlyReport"
            >
              <h2 class="text-sm font-semibold">
                {{
                  quarterlyEditingId
                    ? 'Edit church quarterly report'
                    : 'Submit church quarterly report'
                }}
              </h2>
              <div class="grid gap-3 sm:grid-cols-2">
                <label class="text-xs text-gray-500">
                  Branch
                  <select v-model="quarterlyForm.branch" :class="inputClass" class="mt-1">
                    <option
                      v-for="branch in branches"
                      :key="branch.id"
                      :value="branch.id"
                    >
                      {{ branch.name }}
                    </option>
                  </select>
                </label>
                <label class="text-xs text-gray-500">
                  Quarter
                  <select
                    v-model="quarterlyForm.quarter"
                    :class="inputClass"
                    class="mt-1"
                  >
                    <option v-for="q in quarterOptions()" :key="q" :value="q">
                      {{ q }}
                    </option>
                  </select>
                </label>
              </div>
              <p v-if="quarterlyLoading" class="text-xs text-gray-500" role="status">
                Loading saved report…
              </p>
              <div v-if="quarterlyLoadError" class="space-y-2" role="alert">
                <p class="text-xs text-red-600">{{ quarterlyLoadError }}</p>
                <button
                  type="button"
                  class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-semibold dark:border-gray-700"
                  @click="loadQuarterlyReport()"
                >
                  Retry loading report
                </button>
              </div>
              <p
                v-if="quarterlyEditingId"
                class="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"
              >
                Editing the saved report for {{ quarterlyForm.quarter }}. Saving updates
                it.
              </p>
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
                Welfare — follow-up of new converts, visitors and members
                <textarea
                  v-model="quarterlyForm.welfare_followup"
                  rows="2"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="block text-xs text-gray-500">
                Member care / welfare support
                <textarea
                  v-model="quarterlyForm.member_care"
                  rows="2"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="block text-xs text-gray-500">
                Infrastructure status
                <textarea
                  v-model="quarterlyForm.infrastructure_status"
                  rows="2"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="block text-xs text-gray-500">
                Ongoing projects
                <textarea
                  v-model="quarterlyForm.ongoing_projects"
                  rows="2"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <label class="block text-xs text-gray-500">
                Recent projects completed
                <textarea
                  v-model="quarterlyForm.recent_projects"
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
              <label class="block text-xs text-gray-500">
                Other notes
                <textarea
                  v-model="quarterlyForm.other_notes"
                  rows="2"
                  :class="inputClass"
                  class="mt-1"
                />
              </label>
              <div
                v-if="quarterlyExistingPhotos.length > 0"
                class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
              >
                <p class="text-xs font-semibold text-gray-600 dark:text-gray-300">
                  Photos already on this report
                </p>
                <div class="mt-2 grid grid-cols-3 gap-2">
                  <div
                    v-for="photo in quarterlyExistingPhotos"
                    :key="photo.id"
                    class="overflow-hidden rounded-lg border border-gray-200 dark:border-gray-800"
                  >
                    <img
                      v-if="photo.previewUrl"
                      :src="photo.previewUrl"
                      :alt="photo.filename ?? 'Quarterly report photo'"
                      class="h-24 w-full object-cover"
                    />
                    <p class="truncate px-2 py-1 text-[11px] text-gray-500">
                      {{ photo.filename ?? 'photo' }}
                    </p>
                    <button
                      type="button"
                      :disabled="quarterlyPhotoBusy"
                      class="min-h-9 w-full bg-red-50 px-2 text-xs font-semibold text-red-700 disabled:opacity-60 dark:bg-red-950/40 dark:text-red-300"
                      @click="deleteQuarterlyExistingPhoto(photo)"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              </div>
              <div class="rounded-lg border border-gray-200 p-3 dark:border-gray-800">
                <p class="text-xs text-gray-500">
                  Attach up to 6 photos of the quarter's activities.
                </p>
                <input
                  ref="quarterlyPhotoInput"
                  type="file"
                  accept="image/*"
                  multiple
                  class="hidden"
                  @change="onQuarterlyPhotoPick"
                />
                <button
                  type="button"
                  class="mt-2 min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-semibold disabled:opacity-60 dark:border-gray-700"
                  :disabled="quarterlyPickBusy"
                  @click="chooseQuarterlyPhotos"
                >
                  {{ quarterlyPickBusy ? 'Preparing photos…' : 'Add photos' }}
                </button>
                <p
                  v-if="quarterlyPhotoError"
                  class="mt-2 text-xs text-red-600"
                  role="alert"
                >
                  {{ quarterlyPhotoError }}
                </p>
                <ul v-if="quarterlyPhotos.length > 0" class="mt-2 space-y-1">
                  <li
                    v-for="(item, index) in quarterlyPhotos"
                    :key="`${item.file.name}-${index}`"
                    class="flex items-center gap-2 rounded-lg bg-gray-50 px-2 py-1.5 text-xs dark:bg-gray-950"
                  >
                    <img
                      :src="item.previewUrl"
                      :alt="item.file.name"
                      class="size-10 shrink-0 rounded object-cover"
                    />
                    <span class="min-w-0 flex-1 truncate">{{ item.file.name }}</span>
                    <span class="text-gray-500">
                      {{ Math.max(1, Math.round(item.file.size / 1024)) }} KB
                    </span>
                    <button
                      type="button"
                      class="px-2 py-1 text-red-600"
                      :aria-label="`Remove ${item.file.name}`"
                      @click="removeQuarterlyPhoto(index)"
                    >
                      Remove
                    </button>
                  </li>
                </ul>
              </div>
              <p
                v-if="submitMessage"
                role="status"
                class="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200"
              >
                {{ submitMessage }}
              </p>
              <p
                v-if="submitError"
                role="alert"
                class="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
              >
                {{ submitError }}
              </p>
              <button
                type="submit"
                :disabled="
                  submitting ||
                  !quarterlyForm.branch ||
                  quarterlyLoading ||
                  Boolean(quarterlyLoadError)
                "
                class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
              >
                {{
                  submitting
                    ? 'Saving…'
                    : quarterlyEditingId
                      ? 'Update quarterly report'
                      : 'Submit quarterly report'
                }}
              </button>
            </form>
          </template>

          <template v-else-if="activeTab === 'avs_weekly'">
            <form
              class="space-y-4 rounded-xl bg-white p-4 dark:bg-gray-900"
              @submit.prevent="submitAvsWeeklyReport"
            >
              <h2 class="text-sm font-semibold">AVS weekly school report</h2>
              <p class="text-xs text-gray-500">
                Log the weekly school visitation report for your assigned school.
              </p>
              <p v-if="avsLocationsError" class="text-xs text-red-600">
                {{ avsLocationsError }}
              </p>
              <p v-else-if="avsLocationsLoading" class="text-xs text-gray-500">
                Loading schools…
              </p>
              <template v-else>
                <label class="block text-xs text-gray-500">
                  School / outreach location
                  <select v-model="avsForm.location" :class="inputClass" class="mt-1">
                    <option value="">Choose a school</option>
                    <option
                      v-for="location in avsLocations"
                      :key="location.id"
                      :value="location.id"
                    >
                      {{ location.name
                      }}{{ location.branch_name ? ` — ${location.branch_name}` : '' }}
                    </option>
                  </select>
                </label>
                <div
                  v-if="selectedAvsLocation && !selectedAvsLocation.has_coordinates"
                  class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
                >
                  <p class="text-xs text-gray-500">
                    This school has no coordinates yet. Set them while visiting with phone
                    location on.
                  </p>
                  <button
                    type="button"
                    class="mt-2 min-h-11 w-full rounded-lg border border-primary-300 px-3 text-xs font-semibold text-primary-700 disabled:opacity-60 dark:border-primary-800 dark:text-primary-200"
                    :disabled="settingSchoolLocation"
                    @click="setSelectedSchoolLocation()"
                  >
                    {{
                      settingSchoolLocation
                        ? 'Getting phone location…'
                        : 'Set this school location from my phone'
                    }}
                  </button>
                  <p
                    v-if="schoolLocationMessage"
                    class="mt-2 text-xs text-emerald-700 dark:text-emerald-300"
                  >
                    {{ schoolLocationMessage }}
                  </p>
                  <p
                    v-if="schoolLocationError"
                    class="mt-2 text-xs text-red-600 dark:text-red-300"
                  >
                    {{ schoolLocationError }}
                  </p>
                </div>
                <label class="block text-xs text-gray-500">
                  Week starting (Monday)
                  <span class="mt-1 block">
                    <TelegramDateSelect
                      v-model="avsForm.week_start"
                      mode="date"
                      aria-label="Week starting"
                    />
                  </span>
                </label>
                <div class="grid gap-2 sm:grid-cols-2">
                  <label class="flex items-center gap-2 text-sm">
                    <input v-model="avsForm.visited" type="checkbox" class="size-4" />
                    School visited
                  </label>
                  <label class="flex items-center gap-2 text-sm">
                    <input
                      v-model="avsForm.nothing_to_report"
                      type="checkbox"
                      class="size-4"
                      :disabled="!avsForm.visited"
                    />
                    Visited — nothing to report
                  </label>
                </div>
                <label class="block text-xs text-gray-500">
                  Challenges
                  <textarea
                    v-model="avsForm.challenges"
                    rows="2"
                    :class="inputClass"
                    class="mt-1"
                    :disabled="avsForm.nothing_to_report || !avsForm.visited"
                  />
                </label>
                <label class="block text-xs text-gray-500">
                  Victories / testimonies
                  <textarea
                    v-model="avsForm.victories"
                    rows="2"
                    :class="inputClass"
                    class="mt-1"
                    :disabled="avsForm.nothing_to_report || !avsForm.visited"
                  />
                </label>
                <label class="block text-xs text-gray-500">
                  Additional notes
                  <input v-model="avsForm.notes" :class="inputClass" class="mt-1" />
                </label>
                <button
                  type="submit"
                  :disabled="submitting || !avsForm.location"
                  class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {{ submitting ? 'Submitting…' : 'Submit AVS weekly report' }}
                </button>
              </template>
            </form>
          </template>

          <template v-else-if="activeTab === 'coordinates'">
            <TelegramCoordinateTool :headers="miniHeaders" />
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
                    <option
                      v-for="item in feedbackEvents"
                      :key="item.id"
                      :value="item.id"
                    >
                      {{ item.title
                      }}{{ item.startAt ? ` · ${formatDateTime(item.startAt)}` : '' }}
                    </option>
                  </select>
                </label>
                <div>
                  <p class="text-xs text-gray-500">Overall rating</p>
                  <div class="mt-1 flex items-center gap-1.5">
                    <button
                      v-for="star in [1, 2, 3, 4, 5]"
                      :key="star"
                      type="button"
                      class="rounded-md p-1 text-2xl leading-none"
                      :class="
                        star <= feedbackForm.rating ? 'text-amber-500' : 'text-gray-400'
                      "
                      :aria-label="`Rate ${star} out of 5`"
                      @click="feedbackForm.rating = star"
                    >
                      ★
                    </button>
                    <span class="text-xs text-gray-500">
                      {{
                        feedbackForm.rating ? `${feedbackForm.rating}/5` : 'Tap a star'
                      }}
                    </span>
                  </div>
                </div>
                <div
                  v-if="selectedFeedbackEvent?.feedbackQuestions.length"
                  class="space-y-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
                >
                  <div
                    v-for="question in selectedFeedbackEvent.feedbackQuestions"
                    :key="question.key"
                    class="space-y-2"
                  >
                    <p class="text-xs font-medium text-gray-700 dark:text-gray-200">
                      {{ question.label }}
                      <span v-if="question.required" class="text-red-500">*</span>
                    </p>
                    <input
                      v-if="question.type === 'text'"
                      :value="String(feedbackForm.answers[question.key] ?? '')"
                      :class="inputClass"
                      @input="setFeedbackAnswer(question.key, feedbackEventValue($event))"
                    />
                    <textarea
                      v-else-if="question.type === 'textarea'"
                      :value="String(feedbackForm.answers[question.key] ?? '')"
                      rows="3"
                      :class="inputClass"
                      @input="setFeedbackAnswer(question.key, feedbackEventValue($event))"
                    />
                    <input
                      v-else-if="question.type === 'number'"
                      type="number"
                      :value="String(feedbackForm.answers[question.key] ?? '')"
                      :class="inputClass"
                      @input="setFeedbackAnswer(question.key, feedbackEventValue($event))"
                    />
                    <TelegramDateSelect
                      v-else-if="question.type === 'date'"
                      :model-value="String(feedbackForm.answers[question.key] ?? '')"
                      mode="date"
                      :aria-label="question.label"
                      @change="setFeedbackAnswer(question.key, $event)"
                    />
                    <input
                      v-else-if="question.type === 'email'"
                      type="email"
                      :value="String(feedbackForm.answers[question.key] ?? '')"
                      :class="inputClass"
                      placeholder="name@example.com"
                      @input="setFeedbackAnswer(question.key, feedbackEventValue($event))"
                    />
                    <input
                      v-else-if="question.type === 'phone'"
                      type="tel"
                      :value="String(feedbackForm.answers[question.key] ?? '')"
                      :class="inputClass"
                      placeholder="Phone number"
                      @input="setFeedbackAnswer(question.key, feedbackEventValue($event))"
                    />
                    <input
                      v-else-if="question.type === 'url'"
                      type="url"
                      :value="String(feedbackForm.answers[question.key] ?? '')"
                      :class="inputClass"
                      placeholder="https://"
                      @input="setFeedbackAnswer(question.key, feedbackEventValue($event))"
                    />
                    <select
                      v-else-if="question.type === 'select'"
                      :value="String(feedbackForm.answers[question.key] ?? '')"
                      :class="inputClass"
                      :aria-label="question.label"
                      @change="
                        setFeedbackAnswer(question.key, feedbackEventValue($event))
                      "
                    >
                      <option value="">Choose an option</option>
                      <option
                        v-for="option in question.options"
                        :key="option"
                        :value="option"
                      >
                        {{ option }}
                      </option>
                    </select>
                    <div
                      v-else-if="question.type === 'stars'"
                      class="flex items-center gap-1.5"
                    >
                      <button
                        v-for="star in [1, 2, 3, 4, 5]"
                        :key="star"
                        type="button"
                        class="rounded-md p-1 text-2xl leading-none"
                        :class="
                          star <= Number(feedbackForm.answers[question.key] ?? 0)
                            ? 'text-amber-500'
                            : 'text-gray-400'
                        "
                        :aria-label="`${question.label}: ${star} of 5`"
                        @click="setFeedbackAnswer(question.key, star)"
                      >
                        ★
                      </button>
                    </div>
                    <div v-else-if="question.type === 'branch'" class="branch-answer">
                      <select
                        :value="String(feedbackForm.answers[question.key] ?? '')"
                        :class="inputClass"
                        :aria-label="question.label"
                        @change="
                          setFeedbackAnswer(question.key, feedbackEventValue($event))
                        "
                      >
                        <option value="">Choose your branch</option>
                        <option
                          v-for="branch in branches"
                          :key="branch.id"
                          :value="branch.id"
                        >
                          {{ branch.name }}
                        </option>
                      </select>
                    </div>
                    <div
                      v-else-if="question.type === 'radio'"
                      class="grid gap-2 sm:grid-cols-2"
                    >
                      <button
                        v-for="option in question.options"
                        :key="option"
                        type="button"
                        class="min-h-10 rounded-lg border px-3 py-2 text-left text-xs"
                        :class="
                          feedbackForm.answers[question.key] === option
                            ? 'border-primary-600 bg-primary-50 font-medium text-primary-900 dark:bg-primary-950/50 dark:text-primary-100'
                            : 'border-gray-200 dark:border-gray-700'
                        "
                        :aria-pressed="feedbackForm.answers[question.key] === option"
                        @click="setFeedbackAnswer(question.key, option)"
                      >
                        {{ option }}
                      </button>
                    </div>
                    <div
                      v-else-if="question.type === 'checkbox'"
                      class="grid gap-2 sm:grid-cols-2"
                    >
                      <button
                        v-for="option in question.options"
                        :key="option"
                        type="button"
                        class="min-h-10 rounded-lg border px-3 py-2 text-left text-xs"
                        :class="
                          feedbackMultiSelected(question.key, option)
                            ? 'border-primary-600 bg-primary-50 font-medium text-primary-900 dark:bg-primary-950/50 dark:text-primary-100'
                            : 'border-gray-200 dark:border-gray-700'
                        "
                        :aria-pressed="feedbackMultiSelected(question.key, option)"
                        @click="toggleFeedbackMulti(question.key, option)"
                      >
                        {{ option }}
                      </button>
                    </div>
                    <label v-if="question.allow_note" class="block text-xs text-gray-500">
                      Add a note about your answer (optional)
                      <textarea
                        :value="
                          String(feedbackForm.answers[`${question.key}__note`] ?? '')
                        "
                        rows="2"
                        :class="inputClass"
                        class="mt-1"
                        @input="
                          setFeedbackAnswer(
                            `${question.key}__note`,
                            feedbackEventValue($event),
                          )
                        "
                      />
                    </label>
                  </div>
                </div>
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
                  <input
                    v-model="feedbackForm.contact"
                    :class="inputClass"
                    class="mt-1"
                  />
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

          <template v-else-if="activeTab === 'attendee_updates'">
            <div class="space-y-4">
              <div
                class="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-900"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-sm font-semibold text-afc-950 dark:text-afc-100">
                      Live event updates
                    </h2>
                    <p class="text-xs text-gray-500">
                      Announcements from your event team refresh automatically.
                    </p>
                  </div>
                  <button
                    type="button"
                    class="min-h-10 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                    @click="loadAttendeeUpdates()"
                  >
                    ↻ Refresh
                  </button>
                </div>
                <label class="mt-3 block text-xs text-gray-500">
                  Event
                  <select v-model="attendeeEventId" :class="inputClass" class="mt-1">
                    <option
                      v-for="event in attendeeEvents"
                      :key="event.id"
                      :value="event.id"
                    >
                      {{ event.title
                      }}{{ event.startAt ? ` · ${formatDateTime(event.startAt)}` : '' }}
                    </option>
                  </select>
                </label>
                <p
                  v-if="attendeeUpdatesLoading"
                  role="status"
                  aria-live="polite"
                  class="mt-3 text-sm text-gray-500"
                >
                  Loading updates…
                </p>
                <p v-else-if="attendeeUpdatesError" class="mt-3 text-sm text-red-700">
                  {{ attendeeUpdatesError }}
                </p>
                <p
                  v-else-if="attendeeAnnouncements.length === 0"
                  class="mt-3 text-sm text-gray-500"
                >
                  No announcements yet. Pull refresh to check again.
                </p>
                <ul v-else class="mt-3 space-y-2">
                  <li
                    v-for="announcement in attendeeAnnouncements"
                    :key="announcement.id"
                    class="rounded-lg border p-3"
                    :class="
                      announcement.category === 'urgent'
                        ? 'border-red-300 bg-red-50 dark:border-red-900 dark:bg-red-950/30'
                        : announcement.category === 'meal'
                          ? 'border-amber-300 bg-amber-50 dark:border-amber-900 dark:bg-amber-950/30'
                          : 'border-gray-200 dark:border-gray-800'
                    "
                  >
                    <div class="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        class="rounded-full bg-primary-100 px-2 py-0.5 font-semibold text-primary-800 dark:bg-primary-950 dark:text-primary-100"
                      >
                        {{ announcement.pinned ? '📌 Pinned · ' : ''
                        }}{{ attendeeCategoryLabel(announcement.category) }}
                      </span>
                      <span class="text-gray-500">
                        {{
                          formatDateTime(
                            announcement.published_at ?? announcement.created_at,
                          )
                        }}
                      </span>
                    </div>
                    <p v-if="announcement.title" class="mt-2 text-sm font-semibold">
                      {{ announcement.title }}
                    </p>
                    <p class="mt-1 whitespace-pre-line text-sm">
                      {{ announcement.body }}
                    </p>
                  </li>
                </ul>
              </div>
              <div
                v-if="attendeeSessions.length > 0"
                class="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-900"
              >
                <h2 class="text-sm font-bold text-afc-950 dark:text-afc-100">Schedule</h2>
                <ul class="mt-3 space-y-1 text-sm">
                  <li
                    v-for="session in attendeeSessions"
                    :key="session.id"
                    class="flex justify-between gap-3 border-b border-gray-100 pb-1 last:border-0 dark:border-gray-800"
                  >
                    <span>
                      {{ session.name }}
                      <span v-if="session.venue" class="text-xs text-gray-500">
                        · {{ session.venue }}
                      </span>
                    </span>
                    <span class="shrink-0 text-xs text-gray-500">
                      <template v-if="session.date">{{
                        formatFriendlyDate(session.date)
                      }}</template>
                      <template v-if="session.start_time">
                        · {{ session.start_time }}
                        <template v-if="session.end_time">
                          –{{ session.end_time }}</template
                        ></template
                      >
                    </span>
                  </li>
                </ul>
              </div>
            </div>
          </template>

          <template v-else-if="activeTab === 'attendee_resources'">
            <div
              class="space-y-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-900"
            >
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 class="text-sm font-semibold text-afc-950 dark:text-afc-100">
                    Event resources
                  </h2>
                  <p class="text-xs text-gray-500">
                    Public materials shared by your event team.
                  </p>
                </div>
                <button
                  type="button"
                  class="min-h-10 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                  @click="loadAttendeeResources()"
                >
                  ↻ Refresh
                </button>
              </div>
              <label class="block text-xs text-gray-500">
                Event
                <select v-model="attendeeEventId" :class="inputClass" class="mt-1">
                  <option
                    v-for="event in attendeeEvents"
                    :key="event.id"
                    :value="event.id"
                  >
                    {{ event.title }}
                  </option>
                </select>
              </label>
              <p
                v-if="attendeeResourcesLoading"
                role="status"
                aria-live="polite"
                class="text-sm text-gray-500"
              >
                Loading resources…
              </p>
              <p v-else-if="attendeeResourcesError" class="text-sm text-red-700">
                {{ attendeeResourcesError }}
              </p>
              <p v-else-if="attendeeResources.length === 0" class="text-sm text-gray-500">
                No public resources have been shared for this event yet.
              </p>
              <ul v-else class="space-y-2">
                <li
                  v-for="resource in attendeeResources"
                  :key="resource.id"
                  class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
                >
                  <span class="min-w-0">
                    <span class="block break-words text-sm font-medium">
                      {{ resource.title }}
                    </span>
                    <span class="block text-xs capitalize text-gray-500">
                      {{ resource.kind }} · {{ resource.source_type }}
                      <span v-if="resource.session_name">
                        · {{ resource.session_name }}
                      </span>
                    </span>
                  </span>
                  <button
                    type="button"
                    class="min-h-10 shrink-0 rounded-lg bg-primary-600 px-3 text-xs font-semibold text-white disabled:opacity-60"
                    :disabled="attendeeResourceBusy === resource.id"
                    @click="openAttendeeResource(resource)"
                  >
                    {{
                      attendeeResourceBusy === resource.id
                        ? 'Opening…'
                        : resource.source_type === 'upload'
                          ? 'Download'
                          : 'Open link'
                    }}
                  </button>
                </li>
              </ul>
            </div>
          </template>

          <template v-else-if="activeTab === 'attendee_scan'">
            <div
              class="space-y-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm dark:border-gray-800 dark:bg-gray-900"
            >
              <div>
                <h2 class="text-sm font-semibold text-afc-950 dark:text-afc-100">
                  Scan participant badge
                </h2>
                <p class="text-xs text-gray-500">
                  Scan another participant's badge to view their contact details and save
                  them to your phone.
                </p>
              </div>
              <label class="block text-xs text-gray-500">
                Event
                <select v-model="attendeeEventId" :class="inputClass" class="mt-1">
                  <option
                    v-for="event in attendeeEvents"
                    :key="event.id"
                    :value="event.id"
                  >
                    {{ event.title }}
                  </option>
                </select>
              </label>
              <div
                class="overflow-hidden rounded-xl border border-gray-200 bg-black dark:border-gray-800"
              >
                <video
                  v-show="attendeeCameraActive"
                  ref="attendeeVideo"
                  class="aspect-square w-full object-cover"
                  muted
                  playsinline
                />
                <div
                  v-if="!attendeeCameraActive"
                  class="flex aspect-square w-full items-center justify-center p-4 text-center text-xs text-gray-400"
                >
                  Tap “Open camera” to scan a participant badge QR.
                </div>
              </div>
              <div class="flex flex-wrap gap-2">
                <button
                  v-if="!attendeeCameraActive"
                  type="button"
                  class="min-h-11 flex-1 rounded-lg bg-primary-600 px-3 text-sm font-semibold text-white"
                  @click="startAttendeeCamera()"
                >
                  Open camera
                </button>
                <button
                  v-else
                  type="button"
                  class="min-h-11 flex-1 rounded-lg border border-gray-300 px-3 text-sm font-semibold dark:border-gray-700"
                  @click="stopAttendeeCamera()"
                >
                  Stop camera
                </button>
              </div>
              <p
                v-if="attendeeCameraError"
                class="text-xs text-amber-700 dark:text-amber-300"
              >
                {{ attendeeCameraError }}
              </p>
              <form class="flex gap-2" @submit.prevent="submitAttendeeContact()">
                <input
                  v-model="attendeeTicket"
                  :class="inputClass"
                  placeholder="Or type ticket code"
                  aria-label="Participant ticket code"
                />
                <button
                  type="submit"
                  :disabled="attendeeScanLoading"
                  class="min-h-11 shrink-0 rounded-lg bg-primary-600 px-3 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {{ attendeeScanLoading ? 'Looking…' : 'Find' }}
                </button>
              </form>
              <p v-if="attendeeScanError" class="text-sm text-red-700">
                {{ attendeeScanError }}
              </p>
              <p v-if="attendeeScanMessage" class="text-sm text-green-700">
                {{ attendeeScanMessage }}
              </p>
              <div
                v-if="attendeeContact"
                class="rounded-xl border border-green-200 bg-green-50 p-4 text-sm dark:border-green-900 dark:bg-green-950/30"
              >
                <p class="text-base font-semibold">{{ attendeeContact.name }}</p>
                <p
                  v-if="
                    attendeeContact.branch_name ||
                    attendeeContact.team_name ||
                    attendeeContact.participant_category
                  "
                  class="mt-0.5 text-xs text-gray-600 dark:text-gray-300"
                >
                  {{
                    [
                      attendeeContact.branch_name,
                      attendeeContact.team_name,
                      attendeeContact.participant_category,
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  }}
                </p>
                <div class="mt-2 space-y-1">
                  <p v-if="attendeeContact.phone">
                    Phone:
                    <a
                      :href="`tel:${attendeeContact.phone}`"
                      class="font-medium text-primary-700 underline dark:text-primary-300"
                      >{{ attendeeContact.phone }}</a
                    >
                  </p>
                  <p v-if="attendeeContact.email">
                    Email:
                    <a
                      :href="`mailto:${attendeeContact.email}`"
                      class="break-all font-medium text-primary-700 underline dark:text-primary-300"
                      >{{ attendeeContact.email }}</a
                    >
                  </p>
                  <p
                    v-if="!attendeeContact.phone && !attendeeContact.email"
                    class="text-xs text-gray-500"
                  >
                    No phone or email is recorded for this participant.
                  </p>
                </div>
                <button
                  type="button"
                  class="mt-3 min-h-11 w-full rounded-lg bg-primary-600 px-3 text-sm font-semibold text-white"
                  @click="saveAttendeeContact()"
                >
                  Save contact to phone
                </button>
              </div>
            </div>
          </template>

          <template v-else-if="activeTab === 'coverage'">
            <div class="space-y-4 rounded-xl bg-white p-4 dark:bg-gray-900">
              <div class="flex items-center justify-between gap-2">
                <div>
                  <h2 class="text-sm font-semibold">Program coverage</h2>
                  <p class="text-xs text-gray-500">
                    Youth officer coverage across your branches, zones and areas.
                  </p>
                </div>
                <button
                  type="button"
                  class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                  @click="loadCoverage()"
                >
                  Refresh
                </button>
              </div>
              <p
                v-if="coverageLoading"
                role="status"
                aria-live="polite"
                class="text-sm text-gray-500"
              >
                Loading coverage…
              </p>
              <p v-else-if="coverageError" class="text-sm text-red-700 dark:text-red-300">
                {{ coverageError }}
              </p>
              <template v-else-if="coverage">
                <div class="grid grid-cols-3 gap-2 text-center">
                  <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-950">
                    <p class="text-xs text-gray-500">Branches</p>
                    <p class="text-xl font-bold tabular-nums">
                      {{ coverage.summary.branches.covered }}/{{
                        coverage.summary.branches.total
                      }}
                    </p>
                    <p class="text-[11px] text-gray-500">covered</p>
                  </div>
                  <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-950">
                    <p class="text-xs text-gray-500">Full teams</p>
                    <p class="text-xl font-bold tabular-nums">
                      {{ coverage.summary.branches.full }}
                    </p>
                    <p class="text-[11px] text-gray-500">all roles</p>
                  </div>
                  <div class="rounded-lg bg-gray-50 p-3 dark:bg-gray-950">
                    <p class="text-xs text-gray-500">Missing</p>
                    <p class="text-xl font-bold tabular-nums">
                      {{ coverage.summary.branches.missing }}
                    </p>
                    <p class="text-[11px] text-gray-500">no officer</p>
                  </div>
                </div>
                <div v-if="coverage.zones.length > 0" class="space-y-2">
                  <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Zones
                  </h3>
                  <div
                    v-for="zone in coverage.zones"
                    :key="zone.id"
                    class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-medium">{{ zone.name }}</span>
                      <span class="text-xs text-gray-500">
                        {{ zone.officer_count }} officer(s) · {{ zone.role_ratio }}
                      </span>
                    </div>
                    <p class="mt-1 text-xs text-gray-500">
                      {{ zone.branch_count || 0 }} branch(es) ·
                      <span class="capitalize">{{ zone.status }}</span>
                    </p>
                  </div>
                </div>
                <div class="space-y-2">
                  <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Branches
                  </h3>
                  <div
                    v-for="branch in coverage.branches"
                    :key="branch.id"
                    class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="font-medium">{{ branch.name }}</span>
                      <span
                        class="rounded-full px-2 py-0.5 text-[11px] font-semibold capitalize"
                        :class="
                          branch.status === 'covered'
                            ? 'bg-green-100 text-green-800 dark:bg-green-950/50 dark:text-green-200'
                            : branch.status === 'exempted'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200'
                              : 'bg-red-100 text-red-800 dark:bg-red-950/50 dark:text-red-200'
                        "
                      >
                        {{ branch.status }}
                      </span>
                    </div>
                    <p class="mt-1 text-xs text-gray-500">
                      {{ branch.zone_name || 'No zone' }} ·
                      {{ branch.officer_count }} officer(s) · roles
                      {{ branch.role_ratio }}
                    </p>
                    <p
                      v-if="branch.roles_missing.length > 0"
                      class="mt-1 text-xs text-gray-500"
                    >
                      Missing: {{ branch.roles_missing.join(', ').replace(/_/g, ' ') }}
                    </p>
                    <p
                      v-if="branch.exemption"
                      class="mt-1 text-xs text-amber-700 dark:text-amber-300"
                    >
                      Exempt: {{ branch.exemption.reason }}
                    </p>
                  </div>
                </div>
                <p v-if="coverage.branches.length === 0" class="text-sm text-gray-500">
                  No branches in your coverage scope.
                </p>
              </template>
            </div>
          </template>

          <template v-else-if="activeTab === 'profile'">
            <div class="space-y-4">
              <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-sm font-semibold">Progress profile</h2>
                    <p class="text-xs text-gray-500">
                      Switch profile and report year for your branch, zone or area.
                    </p>
                  </div>
                  <button
                    type="button"
                    class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                    @click="loadProfile()"
                  >
                    Refresh
                  </button>
                </div>
                <div class="mt-3 grid gap-3 sm:grid-cols-2">
                  <label class="text-xs text-gray-500 sm:col-span-2">
                    Switch profile
                    <select
                      v-model="profileSelection"
                      :class="inputClass"
                      class="mt-1"
                      aria-label="Switch profile"
                      @change="onProfileSelectionChange"
                    >
                      <option
                        v-for="unit in profileUnits"
                        :key="`${unit.kind}:${unit.id}`"
                        :value="`${unit.kind}:${unit.id}`"
                      >
                        {{ unit.label }}
                      </option>
                    </select>
                  </label>
                  <label class="text-xs text-gray-500">
                    Report year
                    <select
                      v-model="profileYear"
                      :class="inputClass"
                      class="mt-1"
                      aria-label="Report year"
                      @change="loadProfile()"
                    >
                      <option
                        v-for="option in profileYearOptions"
                        :key="option.value"
                        :value="option.value"
                      >
                        {{ option.label }}
                      </option>
                    </select>
                  </label>
                  <label class="text-xs text-gray-500">
                    Compare with
                    <select
                      v-model="profileCompareYear"
                      :class="inputClass"
                      class="mt-1"
                      aria-label="Compare with"
                      @change="loadProfile()"
                    >
                      <option
                        v-for="option in profileCompareOptions"
                        :key="option.value"
                        :value="option.value"
                      >
                        {{ option.label }}
                      </option>
                    </select>
                  </label>
                </div>
                <p
                  v-if="profileLoading"
                  role="status"
                  aria-live="polite"
                  class="mt-3 text-sm text-gray-500"
                >
                  Loading profile…
                </p>
                <p
                  v-else-if="profileError"
                  class="mt-3 text-sm text-red-700 dark:text-red-300"
                >
                  {{ profileError }}
                </p>
                <p v-if="profileData?.profile.compare" class="mt-2 text-xs text-gray-500">
                  Comparing {{ formatLongDate(profileData.profile.from) }} –
                  {{ formatLongDate(profileData.profile.to) }} against
                  {{ formatLongDate(profileData.profile.compare.from) }} –
                  {{ formatLongDate(profileData.profile.compare.to) }}
                </p>
                <p v-if="showProfileGroups" class="mt-2 text-[11px] text-gray-500">
                  Tap a zone heading to collapse/expand when a table groups multiple items
                  together (branches by zone, BSC by branch/zone) and see its subtotal.
                </p>
              </div>

              <div
                v-if="data.permissions.canManageManagementTeam"
                class="rounded-xl bg-white p-4 dark:bg-gray-900"
              >
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-sm font-semibold">
                      Church profile — Management team
                    </h2>
                    <p class="text-xs text-gray-500">
                      Add members to your church management team and choose which modules
                      they can open (Finance, Reports, Attendance and more).
                    </p>
                  </div>
                  <button
                    type="button"
                    class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                    @click="loadManagementTeam()"
                  >
                    Refresh
                  </button>
                </div>
                <p
                  v-if="managementTeamLoading"
                  role="status"
                  aria-live="polite"
                  class="mt-3 text-sm text-gray-500"
                >
                  Loading management team…
                </p>
                <p
                  v-if="managementTeamError"
                  class="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-200"
                >
                  {{ managementTeamError }}
                </p>
                <p
                  v-if="managementMessage"
                  class="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                >
                  {{ managementMessage }}
                </p>
                <template v-if="managementTeam">
                  <p class="mt-3 text-xs text-gray-500">
                    {{ managementTeam.scope.label }} ·
                    {{ managementTeam.members.length }} member{{
                      managementTeam.members.length === 1 ? '' : 's'
                    }}
                  </p>
                  <p
                    v-if="managementTeam.members.length === 0"
                    class="mt-2 text-sm text-gray-500"
                  >
                    No management team members added yet.
                  </p>
                  <ul v-else class="mt-2 space-y-2">
                    <li
                      v-for="member in managementTeam.members"
                      :key="member.id"
                      class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
                    >
                      <div class="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p class="text-sm font-semibold">{{ member.person_name }}</p>
                          <p class="text-xs text-gray-500">{{ member.title }}</p>
                        </div>
                        <div class="flex flex-wrap gap-1">
                          <button
                            type="button"
                            class="min-h-9 rounded-md border border-gray-300 px-2.5 text-xs font-medium dark:border-gray-700"
                            @click="editManagementMember(member)"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            class="min-h-9 rounded-md border border-red-300 px-2.5 text-xs font-medium text-red-700 dark:border-red-800 dark:text-red-300"
                            @click="removeManagementMember(member)"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                      <div class="mt-2 flex flex-wrap gap-1">
                        <span
                          v-if="member.module_labels.length === 0"
                          class="text-xs text-gray-500"
                        >
                          No modules selected
                        </span>
                        <span
                          v-for="label in member.module_labels"
                          :key="label"
                          class="rounded-full bg-primary-50 px-2 py-0.5 text-[11px] font-medium text-primary-700 dark:bg-primary-950 dark:text-primary-200"
                        >
                          {{ label }}
                        </span>
                      </div>
                    </li>
                  </ul>

                  <div
                    class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
                  >
                    <p
                      class="text-xs font-semibold uppercase tracking-wide text-gray-500"
                    >
                      Add / update management team member
                    </p>
                    <div class="mt-3 grid gap-3 sm:grid-cols-2">
                      <label class="text-xs text-gray-500 sm:col-span-2">
                        Person
                        <select
                          v-model="managementForm.person"
                          :class="inputClass"
                          class="mt-1"
                          aria-label="Management team person"
                        >
                          <option value="">Choose person…</option>
                          <option
                            v-for="candidate in managementTeam.candidates"
                            :key="candidate.id"
                            :value="candidate.id"
                          >
                            {{ candidate.name
                            }}{{
                              candidate.branch_name ? ` · ${candidate.branch_name}` : ''
                            }}
                          </option>
                        </select>
                      </label>
                      <label class="text-xs text-gray-500 sm:col-span-2">
                        Role / title (optional)
                        <input
                          v-model="managementForm.title"
                          :class="inputClass"
                          class="mt-1"
                          placeholder="e.g. Secretary, Treasurer, Management team"
                        />
                      </label>
                    </div>
                    <p
                      class="mt-3 text-xs font-semibold text-gray-600 dark:text-gray-300"
                    >
                      Modules this member can open
                    </p>
                    <div class="mt-2 grid gap-2 sm:grid-cols-2">
                      <label
                        v-for="module in managementTeam.modules"
                        :key="module.key"
                        class="flex min-h-11 items-start gap-2 rounded-lg bg-gray-50 p-2 text-xs dark:bg-gray-950"
                      >
                        <input
                          type="checkbox"
                          class="mt-0.5 size-4"
                          :checked="managementForm.modules.includes(module.key)"
                          @change="toggleManagementModule(module.key)"
                        />
                        <span>
                          <span class="block font-medium">{{ module.label }}</span>
                          <span class="block text-[11px] text-gray-500">
                            {{ module.description }}
                          </span>
                        </span>
                      </label>
                    </div>
                    <button
                      type="button"
                      class="mt-3 min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                      :disabled="managementSaving || !managementForm.person"
                      @click="saveManagementMember()"
                    >
                      {{
                        managementSaving
                          ? 'Saving…'
                          : 'Save management team member & access'
                      }}
                    </button>
                  </div>
                </template>
              </div>

              <template v-if="profileData">
                <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
                  <p
                    class="text-xs font-semibold uppercase tracking-wide text-primary-600"
                  >
                    {{ profileData.profile.year }} Progress Report
                  </p>
                  <h2 class="mt-1 text-lg font-bold">{{ profileData.profile.name }}</h2>
                  <div class="mt-3 grid grid-cols-2 gap-2 text-sm">
                    <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-950">
                      <p class="text-xs text-gray-500">Branches</p>
                      <p class="text-lg font-bold tabular-nums">
                        {{ fmtNumber(profileData.profile.overview.branches) }}
                      </p>
                    </div>
                    <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-950">
                      <p class="text-xs text-gray-500">FFC (full-fledged)</p>
                      <p class="text-lg font-bold tabular-nums">
                        {{ fmtNumber(profileData.profile.overview.fullyFormed) }}
                      </p>
                    </div>
                    <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-950">
                      <p class="text-xs text-gray-500">Semi-formed</p>
                      <p class="text-lg font-bold tabular-nums">
                        {{ fmtNumber(profileData.profile.overview.semiFormed) }}
                      </p>
                    </div>
                    <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-950">
                      <p class="text-xs text-gray-500">Worship centres</p>
                      <p class="text-lg font-bold tabular-nums">
                        {{ fmtNumber(profileData.profile.overview.worshipCentres) }}
                      </p>
                    </div>
                    <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-950">
                      <p class="text-xs text-gray-500">People (active)</p>
                      <p class="text-lg font-bold tabular-nums">
                        {{ fmtNumber(profileData.profile.overview.people) }}
                      </p>
                    </div>
                    <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-950">
                      <p class="text-xs text-gray-500">
                        Newcomers {{ profileData.profile.year }}
                      </p>
                      <p class="text-lg font-bold tabular-nums">
                        {{ fmtNumber(profileData.profile.overview.newcomers) }}
                      </p>
                      <p
                        v-if="
                          profileData.profile.compare &&
                          profileData.profile.overview.compareNewcomers !== null
                        "
                        class="text-[11px] text-gray-500"
                      >
                        {{ profileData.profile.compare.year }}:
                        {{ fmtNumber(profileData.profile.overview.compareNewcomers) }}
                      </p>
                    </div>
                  </div>
                  <div class="mt-3 rounded-lg bg-gray-50 p-3 text-sm dark:bg-gray-950">
                    <p class="font-semibold">Attendance</p>
                    <p class="mt-1 text-xs text-gray-600 dark:text-gray-300">
                      {{ profileData.profile.year }} average:
                      {{ fmtNumber(profileData.profile.attendance.avg) }} ·
                      {{ profileData.profile.priorYear }}:
                      {{ fmtNumber(profileData.profile.attendance.priorAvg) }}
                      <span v-if="profileData.profile.compare">
                        · {{ profileData.profile.compare.year }}:
                        {{ fmtNumber(profileData.profile.attendance.compareAvg) }}
                      </span>
                    </p>
                    <p class="mt-1 text-xs text-gray-500">
                      Devotional average:
                      {{ fmtNumber(profileData.profile.attendance.devotionalAvg) }} ·
                      frequency: {{ fmtNumber(profileData.profile.attendance.frequency) }}
                    </p>
                  </div>
                </div>

                <div
                  v-if="profileData.profile.kind !== 'branch'"
                  class="overflow-x-auto rounded-xl bg-white p-4 dark:bg-gray-900"
                >
                  <h3 class="text-sm font-semibold">Branches details</h3>
                  <table v-table-standard class="mt-2 min-w-full text-left text-xs">
                    <thead class="text-gray-500">
                      <tr>
                        <th class="py-1 pr-2">Branch</th>
                        <th class="py-1 pr-2">Pastor</th>
                        <th class="py-1 pr-2">Type</th>
                        <th class="py-1 pr-2 text-right">Q1–Q4</th>
                        <th class="py-1 pr-2 text-right">Growth</th>
                        <th class="py-1 text-right">Newcomers</th>
                      </tr>
                    </thead>
                    <tbody>
                      <template v-for="group in branchGroups" :key="group.key">
                        <tr
                          v-if="showProfileGroups && group.rows.length > 1"
                          class="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-950"
                        >
                          <td colspan="6" class="py-1.5 pr-2">
                            <button
                              type="button"
                              class="inline-flex min-h-9 w-full items-center gap-1.5 text-left font-semibold"
                              :aria-expanded="
                                !isProfileGroupCollapsed('branches', group.key)
                              "
                              @click="toggleProfileGroup('branches', group.key)"
                            >
                              <UIcon
                                :name="
                                  isProfileGroupCollapsed('branches', group.key)
                                    ? 'i-lucide-chevron-right'
                                    : 'i-lucide-chevron-down'
                                "
                                class="size-4 shrink-0"
                              />
                              {{ group.label }}
                              <span class="text-[10px] font-normal text-gray-500">
                                {{ group.rows.length }} branch{{
                                  group.rows.length === 1 ? '' : 'es'
                                }}
                              </span>
                            </button>
                          </td>
                        </tr>
                        <template v-if="!isProfileGroupCollapsed('branches', group.key)">
                          <tr
                            v-for="row in group.rows"
                            :key="row.id"
                            class="border-t border-gray-100 dark:border-gray-800"
                          >
                            <td class="py-1.5 pr-2 font-medium">{{ row.name }}</td>
                            <td class="py-1.5 pr-2">{{ row.pastorName ?? '—' }}</td>
                            <td class="py-1.5 pr-2">{{ row.typeLabel }}</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{
                                row.quarters.map((q: number) => fmtNumber(q)).join(' · ')
                              }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{
                                profileGrowth(row, profileData.profile.compare) === null
                                  ? '—'
                                  : `${profileGrowth(row, profileData.profile.compare)}%`
                              }}
                            </td>
                            <td class="py-1.5 text-right tabular-nums">
                              {{ fmtNumber(row.newcomers) }}
                              <span
                                v-if="
                                  profileData.profile.compare &&
                                  row.compareNewcomers !== null
                                "
                                class="block text-[10px] text-gray-500"
                              >
                                {{ profileData.profile.compare.year }}:
                                {{ fmtNumber(row.compareNewcomers) }}
                              </span>
                            </td>
                          </tr>
                          <tr
                            v-if="showProfileGroups && group.rows.length > 1"
                            class="border-t border-gray-100 bg-gray-50/70 text-[11px] font-semibold dark:border-gray-800 dark:bg-gray-950/60"
                          >
                            <td class="py-1.5 pr-2">Subtotal — {{ group.label }}</td>
                            <td class="py-1.5 pr-2">—</td>
                            <td class="py-1.5 pr-2">—</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{
                                sumGroupQuarters(group.rows, 'quarters')
                                  .map((q: number) => fmtNumber(q))
                                  .join(' · ')
                              }}
                            </td>
                            <td class="py-1.5 pr-2 text-right">—</td>
                            <td class="py-1.5 text-right tabular-nums">
                              {{ fmtNumber(sumGroupField(group.rows, 'newcomers')) }}
                            </td>
                          </tr>
                        </template>
                      </template>
                      <tr
                        class="border-t border-gray-200 font-semibold dark:border-gray-700"
                      >
                        <td class="py-1.5 pr-2">Total</td>
                        <td class="py-1.5 pr-2">—</td>
                        <td class="py-1.5 pr-2">—</td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{
                            profileBranchTotals.quarters
                              .map((q: number) => fmtNumber(q))
                              .join(' · ')
                          }}
                        </td>
                        <td class="py-1.5 pr-2 text-right">—</td>
                        <td class="py-1.5 text-right tabular-nums">
                          {{ fmtNumber(profileBranchTotals.newcomers) }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div
                  v-if="
                    profileData.profile.conferenceCentres &&
                    profileData.profile.conferenceCentres.length > 0 &&
                    data.permissions.canViewConferenceCentres !== false
                  "
                  class="overflow-x-auto rounded-xl bg-white p-4 dark:bg-gray-900"
                >
                  <h3 class="text-sm font-semibold">Conference centres</h3>
                  <table v-table-standard class="mt-2 min-w-full text-left text-xs">
                    <thead class="text-gray-500">
                      <tr>
                        <th class="py-1 pr-2">Centre</th>
                        <th class="py-1 pr-2">Main location</th>
                        <th class="py-1 pr-2">Branches</th>
                        <th class="py-1 pr-2">Leadership</th>
                        <th class="py-1 pr-2 text-right">Avg attendance</th>
                        <th class="py-1">Address</th>
                      </tr>
                    </thead>
                    <tbody>
                      <template v-for="group in centreGroups" :key="group.key">
                        <tr
                          v-if="showProfileGroups && group.rows.length > 1"
                          class="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-950"
                        >
                          <td colspan="6" class="py-1.5 pr-2">
                            <button
                              type="button"
                              class="inline-flex min-h-9 w-full items-center gap-1.5 text-left font-semibold"
                              :aria-expanded="
                                !isProfileGroupCollapsed('centres', group.key)
                              "
                              @click="toggleProfileGroup('centres', group.key)"
                            >
                              <UIcon
                                :name="
                                  isProfileGroupCollapsed('centres', group.key)
                                    ? 'i-lucide-chevron-right'
                                    : 'i-lucide-chevron-down'
                                "
                                class="size-4 shrink-0"
                              />
                              {{ group.label }}
                              <span class="text-[10px] font-normal text-gray-500">
                                {{ group.rows.length }} centre{{
                                  group.rows.length === 1 ? '' : 's'
                                }}
                              </span>
                            </button>
                          </td>
                        </tr>
                        <template v-if="!isProfileGroupCollapsed('centres', group.key)">
                          <tr
                            v-for="centre in group.rows"
                            :key="centre.id"
                            class="border-t border-gray-100 align-top dark:border-gray-800"
                          >
                            <td class="py-1.5 pr-2 font-medium">
                              {{ centre.centre }}
                              <span
                                v-if="centre.yearStarted"
                                class="block text-[10px] text-gray-500"
                              >
                                Started {{ centre.yearStarted }}
                              </span>
                            </td>
                            <td class="py-1.5 pr-2">{{ centre.mainLocation ?? '—' }}</td>
                            <td class="py-1.5 pr-2">
                              {{ centre.branches.join(', ') || '—' }}
                            </td>
                            <td class="py-1.5 pr-2">
                              <span class="block"
                                >Leader: {{ centre.leaderName ?? '—' }}</span
                              >
                              <span class="block text-gray-500">
                                AVS: {{ centre.avsCoordinatorName ?? '—' }}
                              </span>
                              <span class="block text-gray-500">
                                Elementary: {{ centre.elementarySuptName ?? '—' }}
                              </span>
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{
                                centre.avgAttendance === null
                                  ? '—'
                                  : fmtNumber(centre.avgAttendance)
                              }}
                            </td>
                            <td class="py-1.5">
                              {{ centre.address || centre.location || '—' }}
                            </td>
                          </tr>
                          <tr
                            v-if="showProfileGroups && group.rows.length > 1"
                            class="border-t border-gray-100 bg-gray-50/70 text-[11px] font-semibold dark:border-gray-800 dark:bg-gray-950/60"
                          >
                            <td colspan="4" class="py-1.5 pr-2">
                              Subtotal — {{ group.label }} ({{ group.rows.length }})
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{
                                averageGroupField(group.rows, 'avgAttendance') === null
                                  ? '—'
                                  : fmtNumber(
                                      averageGroupField(group.rows, 'avgAttendance'),
                                    )
                              }}
                            </td>
                            <td class="py-1.5">—</td>
                          </tr>
                        </template>
                      </template>
                    </tbody>
                  </table>
                </div>

                <div
                  v-if="
                    profileData.profile.bibleStudyCentres &&
                    profileData.profile.bibleStudyCentres.length > 0 &&
                    data.permissions.canViewBscs !== false
                  "
                  class="overflow-x-auto rounded-xl bg-white p-4 dark:bg-gray-900"
                >
                  <h3 class="text-sm font-semibold">Bible Study Centres</h3>
                  <table v-table-standard class="mt-2 min-w-full text-left text-xs">
                    <thead class="text-gray-500">
                      <tr>
                        <th class="py-1 pr-2">Branch</th>
                        <th class="py-1 pr-2">Centre</th>
                        <th class="py-1 pr-2">Code</th>
                        <th class="py-1 pr-2">Leader</th>
                        <th class="py-1">Address / location</th>
                      </tr>
                    </thead>
                    <tbody>
                      <template v-for="group in bscGroups" :key="group.key">
                        <tr
                          v-if="showProfileGroups && group.rows.length > 1"
                          class="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-950"
                        >
                          <td colspan="5" class="py-1.5 pr-2">
                            <button
                              type="button"
                              class="inline-flex min-h-9 w-full items-center gap-1.5 text-left font-semibold"
                              :aria-expanded="!isProfileGroupCollapsed('bscs', group.key)"
                              @click="toggleProfileGroup('bscs', group.key)"
                            >
                              <UIcon
                                :name="
                                  isProfileGroupCollapsed('bscs', group.key)
                                    ? 'i-lucide-chevron-right'
                                    : 'i-lucide-chevron-down'
                                "
                                class="size-4 shrink-0"
                              />
                              {{ group.label }}
                              <span class="text-[10px] font-normal text-gray-500">
                                {{ group.rows.length }} centre{{
                                  group.rows.length === 1 ? '' : 's'
                                }}
                              </span>
                            </button>
                          </td>
                        </tr>
                        <template v-if="!isProfileGroupCollapsed('bscs', group.key)">
                          <tr
                            v-for="bsc in group.rows"
                            :key="bsc.id"
                            class="border-t border-gray-100 dark:border-gray-800"
                          >
                            <td class="py-1.5 pr-2 font-medium">
                              {{ bsc.branch ?? 'Area-wide' }}
                            </td>
                            <td class="py-1.5 pr-2">{{ bsc.name }}</td>
                            <td class="py-1.5 pr-2">{{ bsc.code ?? '—' }}</td>
                            <td class="py-1.5 pr-2">{{ bsc.leaderName ?? '—' }}</td>
                            <td class="py-1.5">
                              {{ bsc.address || bsc.location || '—' }}
                            </td>
                          </tr>
                          <tr
                            v-if="showProfileGroups && group.rows.length > 1"
                            class="border-t border-gray-100 bg-gray-50/70 text-[11px] font-semibold dark:border-gray-800 dark:bg-gray-950/60"
                          >
                            <td colspan="5" class="py-1.5 pr-2">
                              Subtotal — {{ group.label }}: {{ group.rows.length }} Bible
                              Study Centre{{ group.rows.length === 1 ? '' : 's' }}
                            </td>
                          </tr>
                        </template>
                      </template>
                    </tbody>
                  </table>
                </div>

                <div class="overflow-x-auto rounded-xl bg-white p-4 dark:bg-gray-900">
                  <h3 class="text-sm font-semibold">Workers by branch</h3>
                  <table v-table-standard class="mt-2 min-w-full text-left text-xs">
                    <thead class="text-gray-500">
                      <tr>
                        <th class="py-1 pr-2">Branch</th>
                        <th class="py-1 pr-2 text-right">Min</th>
                        <th class="py-1 pr-2 text-right">Tea</th>
                        <th class="py-1 pr-2 text-right">Ush</th>
                        <th class="py-1 pr-2 text-right">Schr</th>
                        <th class="py-1 pr-2 text-right">Alt</th>
                        <th class="py-1 pr-2 text-right">Pastors</th>
                        <th class="py-1 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      <template v-for="group in workerGroups" :key="group.key">
                        <tr
                          v-if="showProfileGroups && group.rows.length > 1"
                          class="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-950"
                        >
                          <td colspan="8" class="py-1.5 pr-2">
                            <button
                              type="button"
                              class="inline-flex min-h-9 w-full items-center gap-1.5 text-left font-semibold"
                              :aria-expanded="
                                !isProfileGroupCollapsed('workers', group.key)
                              "
                              @click="toggleProfileGroup('workers', group.key)"
                            >
                              <UIcon
                                :name="
                                  isProfileGroupCollapsed('workers', group.key)
                                    ? 'i-lucide-chevron-right'
                                    : 'i-lucide-chevron-down'
                                "
                                class="size-4 shrink-0"
                              />
                              {{ group.label }}
                              <span class="text-[10px] font-normal text-gray-500">
                                {{ group.rows.length }} branch{{
                                  group.rows.length === 1 ? '' : 'es'
                                }}
                              </span>
                            </button>
                          </td>
                        </tr>
                        <template v-if="!isProfileGroupCollapsed('workers', group.key)">
                          <tr
                            v-for="row in group.rows"
                            :key="row.branch"
                            class="border-t border-gray-100 dark:border-gray-800"
                          >
                            <td class="py-1.5 pr-2 font-medium">{{ row.branch }}</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.ministers }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.teachers }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.ushers }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.choristers }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.altarWorkers }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.pastors }}
                            </td>
                            <td class="py-1.5 text-right font-semibold tabular-nums">
                              {{ row.total }}
                            </td>
                          </tr>
                          <tr
                            v-if="showProfileGroups && group.rows.length > 1"
                            class="border-t border-gray-100 bg-gray-50/70 text-[11px] font-semibold dark:border-gray-800 dark:bg-gray-950/60"
                          >
                            <td class="py-1.5 pr-2">Subtotal — {{ group.label }}</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'ministers') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'teachers') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'ushers') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'choristers') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'altarWorkers') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'pastors') }}
                            </td>
                            <td class="py-1.5 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'total') }}
                            </td>
                          </tr>
                        </template>
                      </template>
                      <tr
                        class="border-t border-gray-200 font-semibold dark:border-gray-700"
                      >
                        <td class="py-1.5 pr-2">Total</td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileWorkerTotals.ministers }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileWorkerTotals.teachers }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileWorkerTotals.ushers }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileWorkerTotals.choristers }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileWorkerTotals.altarWorkers }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileWorkerTotals.pastors }}
                        </td>
                        <td class="py-1.5 text-right tabular-nums">
                          {{ profileWorkerTotals.total }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div class="overflow-x-auto rounded-xl bg-white p-4 dark:bg-gray-900">
                  <h3 class="text-sm font-semibold">Blessings breakdown</h3>
                  <table v-table-standard class="mt-2 min-w-full text-left text-xs">
                    <thead class="text-gray-500">
                      <tr>
                        <th class="py-1 pr-2">Branch</th>
                        <th class="py-1 pr-2 text-right">Sal</th>
                        <th class="py-1 pr-2 text-right">Sanc</th>
                        <th class="py-1 pr-2 text-right">Bap</th>
                        <th class="py-1 pr-2 text-right">Rean</th>
                        <th class="py-1 pr-2 text-right">Heal</th>
                        <th class="py-1 pr-2 text-right">Oth</th>
                        <th class="py-1 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      <template v-for="group in blessingGroups" :key="group.key">
                        <tr
                          v-if="showProfileGroups && group.rows.length > 1"
                          class="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-950"
                        >
                          <td colspan="8" class="py-1.5 pr-2">
                            <button
                              type="button"
                              class="inline-flex min-h-9 w-full items-center gap-1.5 text-left font-semibold"
                              :aria-expanded="
                                !isProfileGroupCollapsed('blessings', group.key)
                              "
                              @click="toggleProfileGroup('blessings', group.key)"
                            >
                              <UIcon
                                :name="
                                  isProfileGroupCollapsed('blessings', group.key)
                                    ? 'i-lucide-chevron-right'
                                    : 'i-lucide-chevron-down'
                                "
                                class="size-4 shrink-0"
                              />
                              {{ group.label }}
                              <span class="text-[10px] font-normal text-gray-500">
                                {{ group.rows.length }} branch{{
                                  group.rows.length === 1 ? '' : 'es'
                                }}
                              </span>
                            </button>
                          </td>
                        </tr>
                        <template v-if="!isProfileGroupCollapsed('blessings', group.key)">
                          <tr
                            v-for="row in group.rows"
                            :key="row.branch"
                            class="border-t border-gray-100 dark:border-gray-800"
                          >
                            <td class="py-1.5 pr-2 font-medium">{{ row.branch }}</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.salvation }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.sanctification }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.baptismHolyGhost }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.reanointing }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.healing }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.other }}
                            </td>
                            <td class="py-1.5 text-right font-semibold tabular-nums">
                              {{ row.total }}
                            </td>
                          </tr>
                          <tr
                            v-if="showProfileGroups && group.rows.length > 1"
                            class="border-t border-gray-100 bg-gray-50/70 text-[11px] font-semibold dark:border-gray-800 dark:bg-gray-950/60"
                          >
                            <td class="py-1.5 pr-2">Subtotal — {{ group.label }}</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'salvation') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'sanctification') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'baptismHolyGhost') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'reanointing') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'healing') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'other') }}
                            </td>
                            <td class="py-1.5 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'total') }}
                            </td>
                          </tr>
                        </template>
                      </template>
                      <tr
                        class="border-t border-gray-200 font-semibold dark:border-gray-700"
                      >
                        <td class="py-1.5 pr-2">Total</td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileBlessingTotals.salvation }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileBlessingTotals.sanctification }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileBlessingTotals.baptismHolyGhost }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileBlessingTotals.reanointing }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileBlessingTotals.healing }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileBlessingTotals.other }}
                        </td>
                        <td class="py-1.5 text-right tabular-nums">
                          {{ profileBlessingTotals.total }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div class="overflow-x-auto rounded-xl bg-white p-4 dark:bg-gray-900">
                  <h3 class="text-sm font-semibold">Outreach by branch</h3>
                  <table v-table-standard class="mt-2 min-w-full text-left text-xs">
                    <thead class="text-gray-500">
                      <tr>
                        <th class="py-1 pr-2">Branch</th>
                        <th class="py-1 pr-2 text-right">Pry</th>
                        <th class="py-1 pr-2 text-right">Sec</th>
                        <th class="py-1 pr-2 text-right">Other</th>
                        <th class="py-1 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      <template v-for="group in outreachGroups" :key="group.key">
                        <tr
                          v-if="showProfileGroups && group.rows.length > 1"
                          class="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-950"
                        >
                          <td colspan="5" class="py-1.5 pr-2">
                            <button
                              type="button"
                              class="inline-flex min-h-9 w-full items-center gap-1.5 text-left font-semibold"
                              :aria-expanded="
                                !isProfileGroupCollapsed('outreach', group.key)
                              "
                              @click="toggleProfileGroup('outreach', group.key)"
                            >
                              <UIcon
                                :name="
                                  isProfileGroupCollapsed('outreach', group.key)
                                    ? 'i-lucide-chevron-right'
                                    : 'i-lucide-chevron-down'
                                "
                                class="size-4 shrink-0"
                              />
                              {{ group.label }}
                              <span class="text-[10px] font-normal text-gray-500">
                                {{ group.rows.length }} branch{{
                                  group.rows.length === 1 ? '' : 'es'
                                }}
                              </span>
                            </button>
                          </td>
                        </tr>
                        <template v-if="!isProfileGroupCollapsed('outreach', group.key)">
                          <tr
                            v-for="row in group.rows"
                            :key="row.branch"
                            class="border-t border-gray-100 dark:border-gray-800"
                          >
                            <td class="py-1.5 pr-2 font-medium">{{ row.branch }}</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.primary }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.secondary }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.other }}
                            </td>
                            <td class="py-1.5 text-right font-semibold tabular-nums">
                              {{ row.total }}
                            </td>
                          </tr>
                          <tr
                            v-if="showProfileGroups && group.rows.length > 1"
                            class="border-t border-gray-100 bg-gray-50/70 text-[11px] font-semibold dark:border-gray-800 dark:bg-gray-950/60"
                          >
                            <td class="py-1.5 pr-2">Subtotal — {{ group.label }}</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'primary') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'secondary') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'other') }}
                            </td>
                            <td class="py-1.5 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'total') }}
                            </td>
                          </tr>
                        </template>
                      </template>
                      <tr
                        class="border-t border-gray-200 font-semibold dark:border-gray-700"
                      >
                        <td class="py-1.5 pr-2">Total</td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileOutreachTotals.primary }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileOutreachTotals.secondary }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileOutreachTotals.other }}
                        </td>
                        <td class="py-1.5 text-right tabular-nums">
                          {{ profileOutreachTotals.total }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div
                  v-if="profileData.profile.events.visible"
                  class="overflow-x-auto rounded-xl bg-white p-4 dark:bg-gray-900"
                >
                  <h3 class="text-sm font-semibold">Events by branch</h3>
                  <table v-table-standard class="mt-2 min-w-full text-left text-xs">
                    <thead class="text-gray-500">
                      <tr>
                        <th class="py-1 pr-2">Branch</th>
                        <th class="py-1 pr-2 text-right">Events</th>
                        <th class="py-1 pr-2 text-right">Upcoming</th>
                        <th class="py-1 pr-2 text-right">Recent</th>
                        <th class="py-1 text-right">Compare</th>
                      </tr>
                    </thead>
                    <tbody>
                      <template v-for="group in eventGroups" :key="group.key">
                        <tr
                          v-if="showProfileGroups && group.rows.length > 1"
                          class="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-950"
                        >
                          <td colspan="5" class="py-1.5 pr-2">
                            <button
                              type="button"
                              class="inline-flex min-h-9 w-full items-center gap-1.5 text-left font-semibold"
                              :aria-expanded="
                                !isProfileGroupCollapsed('events', group.key)
                              "
                              @click="toggleProfileGroup('events', group.key)"
                            >
                              <UIcon
                                :name="
                                  isProfileGroupCollapsed('events', group.key)
                                    ? 'i-lucide-chevron-right'
                                    : 'i-lucide-chevron-down'
                                "
                                class="size-4 shrink-0"
                              />
                              {{ group.label }}
                              <span class="text-[10px] font-normal text-gray-500">
                                {{ group.rows.length }} branch{{
                                  group.rows.length === 1 ? '' : 'es'
                                }}
                              </span>
                            </button>
                          </td>
                        </tr>
                        <template v-if="!isProfileGroupCollapsed('events', group.key)">
                          <tr
                            v-for="row in group.rows"
                            :key="row.branch"
                            class="border-t border-gray-100 dark:border-gray-800"
                          >
                            <td class="py-1.5 pr-2 font-medium">{{ row.branch }}</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.count }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.upcoming }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ row.recent }}
                            </td>
                            <td class="py-1.5 text-right tabular-nums">
                              {{ row.compareCount ?? '—' }}
                            </td>
                          </tr>
                          <tr
                            v-if="showProfileGroups && group.rows.length > 1"
                            class="border-t border-gray-100 bg-gray-50/70 text-[11px] font-semibold dark:border-gray-800 dark:bg-gray-950/60"
                          >
                            <td class="py-1.5 pr-2">Subtotal — {{ group.label }}</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'count') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'upcoming') }}
                            </td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'recent') }}
                            </td>
                            <td class="py-1.5 text-right tabular-nums">
                              {{ sumGroupField(group.rows, 'compareCount') }}
                            </td>
                          </tr>
                        </template>
                      </template>
                      <tr
                        class="border-t border-gray-200 font-semibold dark:border-gray-700"
                      >
                        <td class="py-1.5 pr-2">Total</td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileEventTotals.count }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileEventTotals.upcoming }}
                        </td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ profileEventTotals.recent }}
                        </td>
                        <td class="py-1.5 text-right tabular-nums">
                          {{ profileEventTotals.compareCount }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>

                <div
                  v-if="
                    profileData.profile.finance.visible &&
                    profileData.profile.finance.perBranch.length > 0
                  "
                  class="overflow-x-auto rounded-xl bg-white p-4 dark:bg-gray-900"
                >
                  <h3 class="text-sm font-semibold">
                    Tithe &amp; offering by branch ({{ profileData.profile.year }})
                  </h3>
                  <table v-table-standard class="mt-2 min-w-full text-left text-xs">
                    <thead class="text-gray-500">
                      <tr>
                        <th class="py-1 pr-2">Branch</th>
                        <th class="py-1 pr-2 text-right">Income</th>
                        <th class="py-1 text-right">Compare</th>
                      </tr>
                    </thead>
                    <tbody>
                      <template v-for="group in financeGroups" :key="group.key">
                        <tr
                          v-if="showProfileGroups && group.rows.length > 1"
                          class="border-t border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-gray-950"
                        >
                          <td colspan="3" class="py-1.5 pr-2">
                            <button
                              type="button"
                              class="inline-flex min-h-9 w-full items-center gap-1.5 text-left font-semibold"
                              :aria-expanded="
                                !isProfileGroupCollapsed('finance', group.key)
                              "
                              @click="toggleProfileGroup('finance', group.key)"
                            >
                              <UIcon
                                :name="
                                  isProfileGroupCollapsed('finance', group.key)
                                    ? 'i-lucide-chevron-right'
                                    : 'i-lucide-chevron-down'
                                "
                                class="size-4 shrink-0"
                              />
                              {{ group.label }}
                              <span class="text-[10px] font-normal text-gray-500">
                                {{ group.rows.length }} branch{{
                                  group.rows.length === 1 ? '' : 'es'
                                }}
                              </span>
                            </button>
                          </td>
                        </tr>
                        <template v-if="!isProfileGroupCollapsed('finance', group.key)">
                          <tr
                            v-for="row in group.rows"
                            :key="row.branch"
                            class="border-t border-gray-100 dark:border-gray-800"
                          >
                            <td class="py-1.5 pr-2 font-medium">{{ row.branch }}</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ fmtNaira(row.income) }}
                            </td>
                            <td class="py-1.5 text-right tabular-nums text-gray-500">
                              {{
                                profileData.profile.compare
                                  ? fmtNaira(row.compareIncome ?? 0)
                                  : '—'
                              }}
                            </td>
                          </tr>
                          <tr
                            v-if="showProfileGroups && group.rows.length > 1"
                            class="border-t border-gray-100 bg-gray-50/70 text-[11px] font-semibold dark:border-gray-800 dark:bg-gray-950/60"
                          >
                            <td class="py-1.5 pr-2">Subtotal — {{ group.label }}</td>
                            <td class="py-1.5 pr-2 text-right tabular-nums">
                              {{ fmtNaira(sumGroupField(group.rows, 'income')) }}
                            </td>
                            <td class="py-1.5 text-right tabular-nums">
                              {{
                                profileData.profile.compare
                                  ? fmtNaira(sumGroupField(group.rows, 'compareIncome'))
                                  : '—'
                              }}
                            </td>
                          </tr>
                        </template>
                      </template>
                      <tr
                        class="border-t border-gray-200 font-semibold dark:border-gray-700"
                      >
                        <td class="py-1.5 pr-2">Total</td>
                        <td class="py-1.5 pr-2 text-right tabular-nums">
                          {{ fmtNaira(profileFinanceTotals.income) }}
                        </td>
                        <td class="py-1.5 text-right tabular-nums">
                          {{
                            profileData.profile.compare
                              ? fmtNaira(profileFinanceTotals.compareIncome)
                              : '—'
                          }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </template>
            </div>
          </template>

          <template v-else-if="activeTab === 'leave'">
            <div class="space-y-4">
              <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-sm font-semibold">Leave management</h2>
                    <p class="text-xs text-gray-500">
                      Pastor leave requests escalate to the zonal pastor first, then to
                      the area for final approval.
                    </p>
                  </div>
                  <button
                    type="button"
                    class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                    @click="loadLeave()"
                  >
                    Refresh
                  </button>
                </div>
                <div class="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    class="min-h-10 rounded-lg px-3 text-xs font-semibold"
                    :class="
                      leaveSubTab === 'approvals'
                        ? 'bg-primary-600 text-white'
                        : 'border border-gray-300 dark:border-gray-700'
                    "
                    @click="leaveSubTab = 'approvals'"
                  >
                    Awaiting my approval ({{ leaveApprovals.length }})
                  </button>
                  <button
                    type="button"
                    class="min-h-10 rounded-lg px-3 text-xs font-semibold"
                    :class="
                      leaveSubTab === 'requests'
                        ? 'bg-primary-600 text-white'
                        : 'border border-gray-300 dark:border-gray-700'
                    "
                    @click="leaveSubTab = 'requests'"
                  >
                    Requests ({{ leaveRequests.length }})
                  </button>
                  <button
                    v-if="leaveData?.can_create"
                    type="button"
                    class="min-h-10 rounded-lg px-3 text-xs font-semibold"
                    :class="
                      leaveSubTab === 'file'
                        ? 'bg-primary-600 text-white'
                        : 'border border-gray-300 dark:border-gray-700'
                    "
                    @click="leaveSubTab = 'file'"
                  >
                    File leave
                  </button>
                </div>
                <p
                  v-if="leaveLoading"
                  role="status"
                  aria-live="polite"
                  class="mt-3 text-sm text-gray-500"
                >
                  Loading leave requests…
                </p>
                <p
                  v-if="leaveError"
                  class="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-200"
                >
                  {{ leaveError }}
                </p>
                <p
                  v-if="leaveMessage"
                  class="mt-3 rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
                >
                  {{ leaveMessage }}
                </p>
              </div>

              <div
                v-if="leaveSubTab === 'approvals'"
                class="rounded-xl bg-white p-4 dark:bg-gray-900"
              >
                <h3 class="text-sm font-semibold">Awaiting your decision</h3>
                <p v-if="leaveApprovals.length === 0" class="mt-2 text-sm text-gray-500">
                  No leave requests are waiting for your approval.
                </p>
                <ul v-else class="mt-3 space-y-3">
                  <li
                    v-for="row in leaveApprovals"
                    :key="row.id"
                    class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
                  >
                    <div class="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p class="text-sm font-semibold">{{ row.requester_name }}</p>
                        <p class="text-xs text-gray-500">
                          {{ row.leave_type }} · {{ row.start_date }} →
                          {{ row.end_date }}
                        </p>
                        <p class="mt-1 text-xs text-gray-600 dark:text-gray-300">
                          {{ row.reason || 'No reason provided' }}
                        </p>
                        <p
                          class="mt-1 text-[11px] font-medium text-amber-700 dark:text-amber-300"
                        >
                          {{ row.stage_label }}
                          <span v-if="row.branch_name"> · {{ row.branch_name }}</span>
                        </p>
                      </div>
                      <div class="flex flex-wrap gap-2">
                        <button
                          type="button"
                          class="min-h-10 rounded-lg bg-emerald-600 px-3 text-xs font-semibold text-white disabled:opacity-60"
                          :disabled="leaveDecidingId === row.id"
                          @click="decideTelegramLeave(row, 'approved')"
                        >
                          {{
                            row.approval_stage === 'zonal' ? 'Approve → area' : 'Approve'
                          }}
                        </button>
                        <button
                          type="button"
                          class="min-h-10 rounded-lg border border-red-300 px-3 text-xs font-semibold text-red-700 disabled:opacity-60 dark:border-red-800 dark:text-red-300"
                          :disabled="leaveDecidingId === row.id"
                          @click="decideTelegramLeave(row, 'rejected')"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  </li>
                </ul>
              </div>

              <div
                v-else-if="leaveSubTab === 'requests'"
                class="rounded-xl bg-white p-4 dark:bg-gray-900"
              >
                <h3 class="text-sm font-semibold">Pastor leave requests</h3>
                <p v-if="leaveRequests.length === 0" class="mt-2 text-sm text-gray-500">
                  No leave requests yet.
                </p>
                <ul v-else class="mt-3 space-y-3">
                  <li
                    v-for="row in leaveRequests"
                    :key="row.id"
                    class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
                  >
                    <div class="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p class="text-sm font-semibold">{{ row.requester_name }}</p>
                        <p class="text-xs text-gray-500">
                          {{ row.leave_type }} · {{ row.start_date }} →
                          {{ row.end_date }}
                        </p>
                        <p class="mt-1 text-xs text-gray-600 dark:text-gray-300">
                          {{ row.reason || 'No reason provided' }}
                        </p>
                        <p class="mt-1 text-[11px] text-gray-500">
                          {{ row.stage_label }}
                          <span v-if="row.branch_name"> · {{ row.branch_name }}</span>
                        </p>
                      </div>
                      <span
                        class="rounded-full px-2 py-0.5 text-[11px] font-semibold"
                        :class="
                          row.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-200'
                            : row.status === 'rejected'
                              ? 'bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-200'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200'
                        "
                      >
                        {{ row.status.replace('_', ' ') }}
                      </span>
                    </div>
                  </li>
                </ul>
              </div>

              <div
                v-else-if="leaveSubTab === 'file' && leaveData?.can_create"
                class="rounded-xl bg-white p-4 dark:bg-gray-900"
              >
                <h3 class="text-sm font-semibold">File a Pastor leave request</h3>
                <div class="mt-3 space-y-3">
                  <label class="block text-xs text-gray-500">
                    Pastor
                    <select
                      v-model="leaveForm.requester_person"
                      :class="inputClass"
                      class="mt-1"
                      aria-label="Pastor for leave"
                    >
                      <option value="">Choose Pastor…</option>
                      <option
                        v-for="pastor in leaveData.pastors"
                        :key="pastor.id"
                        :value="pastor.id"
                      >
                        {{ pastor.name
                        }}{{ pastor.branch_name ? ` · ${pastor.branch_name}` : '' }}
                      </option>
                    </select>
                  </label>
                  <label class="block text-xs text-gray-500">
                    Leave type
                    <select
                      v-model="leaveForm.leave_type"
                      :class="inputClass"
                      class="mt-1"
                      aria-label="Leave type"
                    >
                      <option
                        v-for="option in leaveTypeOptions"
                        :key="option.value"
                        :value="option.value"
                      >
                        {{ option.label }}
                      </option>
                    </select>
                  </label>
                  <div class="grid gap-3 sm:grid-cols-2">
                    <label class="block text-xs text-gray-500">
                      Start date
                      <span class="mt-1 block">
                        <TelegramDateSelect
                          v-model="leaveForm.start_date"
                          mode="date"
                          aria-label="Start date"
                        />
                      </span>
                    </label>
                    <label class="block text-xs text-gray-500">
                      End date
                      <span class="mt-1 block">
                        <TelegramDateSelect
                          v-model="leaveForm.end_date"
                          mode="date"
                          aria-label="End date"
                        />
                      </span>
                    </label>
                  </div>
                  <label class="block text-xs text-gray-500">
                    Reason
                    <textarea
                      v-model="leaveForm.reason"
                      :class="inputClass"
                      class="mt-1"
                      rows="3"
                      placeholder="Reason for the leave"
                    />
                  </label>
                  <button
                    type="button"
                    class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                    :disabled="leaveSaving"
                    @click="submitLeaveRequest()"
                  >
                    {{ leaveSaving ? 'Submitting…' : 'Submit leave request' }}
                  </button>
                </div>
              </div>
            </div>
          </template>

          <template v-else-if="activeTab === 'departments'">
            <div class="space-y-4">
              <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-sm font-semibold">Departments &amp; Groups</h2>
                    <p class="text-xs text-gray-500">
                      Departments and groups in your branch scope.
                    </p>
                  </div>
                  <button
                    type="button"
                    class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                    @click="loadTelegramDepartments()"
                  >
                    Refresh
                  </button>
                </div>
                <p
                  v-if="departmentsLoading"
                  role="status"
                  aria-live="polite"
                  class="mt-3 text-sm text-gray-500"
                >
                  Loading departments and groups…
                </p>
                <p
                  v-if="departmentsError"
                  class="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-950/40 dark:text-red-200"
                >
                  {{ departmentsError }}
                </p>
                <p
                  v-else-if="departmentsData && departmentsData.departments.length === 0"
                  class="mt-3 text-sm text-gray-500"
                >
                  No departments or groups recorded for your branch yet.
                </p>
                <ul v-else class="mt-3 space-y-2">
                  <li
                    v-for="dept in departmentsData?.departments ?? []"
                    :key="dept.id"
                    class="rounded-lg border border-gray-200 dark:border-gray-800"
                  >
                    <button
                      type="button"
                      class="flex w-full items-start justify-between gap-2 p-3 text-left"
                      @click="toggleTelegramDepartment(dept.id)"
                    >
                      <span class="min-w-0">
                        <span class="block text-sm font-semibold">{{ dept.name }}</span>
                        <span class="mt-0.5 block text-xs text-gray-500">
                          {{ dept.kind === 'group' ? 'Group' : 'Department' }}
                          <template v-if="dept.branch_name">
                            · {{ dept.branch_name }}
                          </template>
                          · {{ dept.member_count }} member{{
                            dept.member_count === 1 ? '' : 's'
                          }}
                        </span>
                        <span
                          v-if="dept.leader_name"
                          class="mt-0.5 block text-xs text-gray-600 dark:text-gray-300"
                        >
                          Leader: {{ dept.leader_name }}
                        </span>
                      </span>
                      <span
                        class="shrink-0 text-xs font-semibold text-primary-700 dark:text-afc-300"
                      >
                        {{ departmentOpenId === dept.id ? 'Hide' : 'View' }}
                      </span>
                    </button>
                    <div
                      v-if="departmentOpenId === dept.id"
                      class="border-t border-gray-200 p-3 dark:border-gray-800"
                    >
                      <p
                        v-if="dept.description"
                        class="mb-2 text-xs text-gray-600 dark:text-gray-300"
                      >
                        {{ dept.description }}
                      </p>
                      <p v-if="departmentDetailLoading" class="text-xs text-gray-500">
                        Loading members…
                      </p>
                      <p
                        v-else-if="departmentDetailError"
                        class="text-xs text-red-600 dark:text-red-300"
                      >
                        {{ departmentDetailError }}
                      </p>
                      <template v-else-if="departmentDetail">
                        <p
                          v-if="departmentDetail.members.length === 0"
                          class="text-xs text-gray-500"
                        >
                          No active members recorded yet.
                        </p>
                        <ul v-else class="space-y-1.5">
                          <li
                            v-for="member in departmentDetail.members"
                            :key="member.id"
                            class="flex items-center justify-between gap-2 text-xs"
                          >
                            <span class="min-w-0 truncate font-medium">
                              {{ member.name }}
                            </span>
                            <span class="shrink-0 capitalize text-gray-500">
                              {{ departmentRoleLabel(member.role) }}
                            </span>
                          </li>
                        </ul>
                      </template>
                    </div>
                  </li>
                </ul>
              </div>
            </div>
          </template>

          <template v-else-if="activeTab === 'newcomers'">
            <div class="space-y-4">
              <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-sm font-semibold">Newcomer management</h2>
                    <p class="text-xs text-gray-500">
                      Capture newcomers, log follow-ups and advance the journey.
                    </p>
                  </div>
                  <button
                    type="button"
                    class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                    @click="loadNewcomers()"
                  >
                    Refresh
                  </button>
                </div>
                <label class="mt-3 block text-xs text-gray-500">
                  Filter by branch
                  <select
                    v-model="newcomerBranchFilter"
                    :class="inputClass"
                    class="mt-1"
                    @change="loadNewcomers()"
                  >
                    <option value="">All branches in my scope</option>
                    <option
                      v-for="branch in data.branches"
                      :key="branch.id"
                      :value="branch.id"
                    >
                      {{ branch.name }}
                    </option>
                  </select>
                </label>
                <p
                  v-if="newcomersLoading"
                  role="status"
                  aria-live="polite"
                  class="mt-3 text-sm text-gray-500"
                >
                  Loading newcomers…
                </p>
                <p
                  v-else-if="newcomersError"
                  class="mt-3 text-sm text-red-700 dark:text-red-300"
                >
                  {{ newcomersError }}
                </p>
                <div
                  v-else-if="newcomers"
                  class="mt-3 grid grid-cols-3 gap-2 text-center"
                >
                  <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-950">
                    <p class="text-xs text-gray-500">Open</p>
                    <p class="text-lg font-bold tabular-nums">
                      {{ newcomers.funnel?.totals.visitors ?? newcomers.rows.length }}
                    </p>
                  </div>
                  <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-950">
                    <p class="text-xs text-gray-500">Overdue</p>
                    <p class="text-lg font-bold tabular-nums">
                      {{ newcomers.funnel?.totals.overdue ?? 0 }}
                    </p>
                  </div>
                  <div class="rounded-lg bg-gray-50 p-2 dark:bg-gray-950">
                    <p class="text-xs text-gray-500">Unassigned</p>
                    <p class="text-lg font-bold tabular-nums">
                      {{ newcomers.funnel?.totals.unassignedOver3d ?? 0 }}
                    </p>
                  </div>
                </div>
              </div>

              <div
                v-if="newcomerActionMessage"
                class="rounded-xl border border-green-200 bg-green-50 p-3 text-sm text-green-800 dark:border-green-900 dark:bg-green-950/40 dark:text-green-200"
              >
                {{ newcomerActionMessage }}
              </div>
              <div
                v-if="newcomerActionError"
                class="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
              >
                {{ newcomerActionError }}
              </div>

              <form
                v-if="data.permissions.canCreateNewcomer"
                class="space-y-3 rounded-xl bg-white p-4 dark:bg-gray-900"
                @submit.prevent="addNewcomer"
              >
                <h2 class="text-sm font-semibold">Record a newcomer</h2>
                <div class="grid gap-3 sm:grid-cols-2">
                  <label class="text-xs text-gray-500">
                    Branch
                    <select
                      v-model="newcomerForm.branch"
                      :class="inputClass"
                      class="mt-1"
                    >
                      <option
                        v-for="branch in branches"
                        :key="branch.id"
                        :value="branch.id"
                      >
                        {{ branch.name }}
                      </option>
                    </select>
                  </label>
                  <label class="text-xs text-gray-500">
                    Visit date (day / month / year)
                    <span class="mt-1 block">
                      <TelegramDateSelect
                        v-model="newcomerForm.visit_date"
                        aria-label="Visit date"
                      />
                    </span>
                  </label>
                  <label class="text-xs text-gray-500">
                    First name
                    <input
                      v-model="newcomerForm.visitor_first_name"
                      :class="inputClass"
                      class="mt-1"
                      required
                    />
                  </label>
                  <label class="text-xs text-gray-500">
                    Last name
                    <input
                      v-model="newcomerForm.visitor_last_name"
                      :class="inputClass"
                      class="mt-1"
                      required
                    />
                  </label>
                  <label class="text-xs text-gray-500">
                    Phone
                    <input
                      v-model="newcomerForm.phone"
                      type="tel"
                      placeholder="08031234567"
                      :class="inputClass"
                      class="mt-1"
                    />
                  </label>
                  <label class="text-xs text-gray-500">
                    Email
                    <input
                      v-model="newcomerForm.email"
                      type="email"
                      :class="inputClass"
                      class="mt-1"
                    />
                  </label>
                  <label class="text-xs text-gray-500">
                    Age group
                    <select
                      v-model="newcomerForm.age_group"
                      :class="inputClass"
                      class="mt-1"
                    >
                      <option value="adult">Adult</option>
                      <option value="youth">Youth</option>
                      <option value="teen">Teen</option>
                      <option value="child">Child</option>
                      <option value="unknown">Unknown</option>
                    </select>
                  </label>
                  <label class="text-xs text-gray-500">
                    Source
                    <select
                      v-model="newcomerForm.source"
                      :class="inputClass"
                      class="mt-1"
                    >
                      <option value="">Not recorded</option>
                      <option value="outreach">Outreach</option>
                      <option value="referral">Referral</option>
                      <option value="social_media">Social media</option>
                      <option value="event">Event</option>
                      <option value="walk_in">Walk-in</option>
                      <option value="website">Website</option>
                      <option value="other">Other</option>
                    </select>
                  </label>
                </div>
                <label class="block text-xs text-gray-500">
                  Notes
                  <textarea
                    v-model="newcomerForm.notes"
                    rows="2"
                    :class="inputClass"
                    class="mt-1"
                  />
                </label>
                <button
                  type="submit"
                  :disabled="newcomerSaving || !newcomerForm.branch"
                  class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                >
                  {{ newcomerSaving ? 'Saving…' : 'Add newcomer' }}
                </button>
              </form>

              <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
                <h2 class="text-sm font-semibold">Recent newcomers</h2>
                <p
                  v-if="!newcomersLoading && (newcomers?.rows.length ?? 0) === 0"
                  class="mt-2 text-sm text-gray-500"
                >
                  No newcomers in your scope yet.
                </p>
                <ul v-if="newcomers && newcomers.rows.length > 0" class="mt-3 space-y-3">
                  <li
                    v-for="row in newcomers.rows"
                    :key="row.id"
                    class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
                  >
                    <div class="flex items-start justify-between gap-2">
                      <div class="min-w-0">
                        <p class="font-medium">
                          {{ row.visitor_first_name }} {{ row.visitor_last_name }}
                        </p>
                        <p class="text-xs text-gray-500">
                          {{ row.branch_name || 'No branch' }} ·
                          {{ formatLongDate(row.visit_date) }} ·
                          <span class="capitalize">{{
                            row.status.replace(/_/g, ' ')
                          }}</span>
                        </p>
                        <p class="mt-1 text-xs text-gray-500">
                          Stage: {{ row.journey_stage_name || 'Not started' }}
                          <span v-if="row.next_follow_up_date">
                            · Next: {{ formatLongDate(row.next_follow_up_date) }}
                          </span>
                        </p>
                        <p
                          v-if="row.phone || row.email"
                          class="mt-1 text-xs text-gray-500"
                        >
                          {{ row.phone || '' }} {{ row.email ? `· ${row.email}` : '' }}
                        </p>
                      </div>
                      <button
                        type="button"
                        class="min-h-11 shrink-0 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                        @click="selectNewcomer(row)"
                      >
                        {{ selectedNewcomerId === row.id ? 'Close' : 'Manage' }}
                      </button>
                    </div>
                    <div
                      v-if="selectedNewcomerId === row.id"
                      class="mt-3 space-y-3 border-t border-gray-200 pt-3 dark:border-gray-800"
                    >
                      <div
                        v-if="data.permissions.canLogNewcomerFollowUp"
                        class="space-y-2"
                      >
                        <p
                          class="text-xs font-semibold uppercase tracking-wide text-gray-500"
                        >
                          Log follow-up
                        </p>
                        <div class="grid gap-2 sm:grid-cols-2">
                          <label class="text-xs text-gray-500">
                            Channel
                            <select
                              v-model="followUpForm.contact_channel"
                              :class="inputClass"
                              class="mt-1"
                            >
                              <option
                                v-for="channel in FOLLOW_UP_CHANNELS"
                                :key="channel"
                                :value="channel"
                              >
                                {{ channel.replace(/_/g, ' ') }}
                              </option>
                            </select>
                          </label>
                          <label class="text-xs text-gray-500">
                            Outcome
                            <select
                              v-model="followUpForm.outcome"
                              :class="inputClass"
                              class="mt-1"
                            >
                              <option
                                v-for="outcome in FOLLOW_UP_OUTCOMES"
                                :key="outcome"
                                :value="outcome"
                              >
                                {{ outcome.replace(/_/g, ' ') }}
                              </option>
                            </select>
                          </label>
                          <label class="text-xs text-gray-500">
                            Next follow-up (day / month / year)
                            <span class="mt-1 block">
                              <TelegramDateSelect
                                v-model="followUpForm.next_follow_up_at"
                                aria-label="Next follow-up"
                              />
                            </span>
                          </label>
                          <label class="text-xs text-gray-500 sm:col-span-2">
                            Notes
                            <input
                              v-model="followUpForm.notes"
                              :class="inputClass"
                              class="mt-1"
                            />
                          </label>
                        </div>
                        <button
                          type="button"
                          :disabled="newcomerActionBusy === `follow:${row.id}`"
                          class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                          @click="logNewcomerFollowUp(row)"
                        >
                          {{
                            newcomerActionBusy === `follow:${row.id}`
                              ? 'Saving…'
                              : 'Save follow-up'
                          }}
                        </button>
                      </div>

                      <div
                        v-if="
                          data.permissions.canAdvanceNewcomerJourney && nextStageFor(row)
                        "
                        class="space-y-2 border-t border-gray-200 pt-3 dark:border-gray-800"
                      >
                        <p
                          class="text-xs font-semibold uppercase tracking-wide text-gray-500"
                        >
                          Advance journey → {{ nextStageFor(row)?.name }}
                        </p>
                        <div
                          v-if="nextStageFor(row)?.requires_pack"
                          class="grid gap-2 sm:grid-cols-2"
                        >
                          <label
                            v-for="item in JOURNEY_PACK_ITEMS"
                            :key="item"
                            class="flex min-h-11 items-center gap-2 rounded-lg border border-gray-200 px-3 text-xs dark:border-gray-800"
                          >
                            <input
                              v-model="journeyForm.pack_checklist"
                              type="checkbox"
                              class="size-4"
                              :value="item"
                            />
                            {{ item.replace(/_/g, ' ') }}
                          </label>
                        </div>
                        <label
                          v-if="nextStageFor(row)?.requires_visit_outcome"
                          class="block text-xs text-gray-500"
                        >
                          Drop-off outcome
                          <select
                            v-model="journeyForm.dropoff_outcome"
                            :class="inputClass"
                            class="mt-1"
                          >
                            <option
                              v-for="outcome in DROPOFF_OUTCOMES"
                              :key="outcome"
                              :value="outcome"
                            >
                              {{ outcome.replace(/_/g, ' ') }}
                            </option>
                          </select>
                        </label>
                        <label class="block text-xs text-gray-500">
                          Note (optional)
                          <input
                            v-model="journeyForm.note"
                            :class="inputClass"
                            class="mt-1"
                          />
                        </label>
                        <button
                          type="button"
                          :disabled="newcomerActionBusy === `journey:${row.id}`"
                          class="min-h-11 w-full rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                          @click="advanceNewcomer(row)"
                        >
                          {{
                            newcomerActionBusy === `journey:${row.id}`
                              ? 'Saving…'
                              : `Advance to ${nextStageFor(row)?.name}`
                          }}
                        </button>
                      </div>
                    </div>
                  </li>
                </ul>
              </div>
            </div>
          </template>
          <template v-else-if="activeTab === 'scanner'">
            <div class="space-y-4">
              <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 class="text-sm font-semibold">Badge scanner</h2>
                    <p class="text-xs text-gray-500">
                      Scan attendee badge QR codes to check in without creating a kiosk.
                      Each scan records your name and time.
                    </p>
                  </div>
                  <button
                    type="button"
                    class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                    @click="loadBadgeScanner()"
                  >
                    Refresh
                  </button>
                </div>
                <label class="mt-3 block text-xs text-gray-500">
                  Event
                  <select
                    v-model="scannerEventId"
                    :class="inputClass"
                    class="mt-1"
                    @change="changeScannerEvent()"
                  >
                    <option v-if="scannerEvents.length === 0" value="">
                      No events in your scope
                    </option>
                    <option v-for="ev in scannerEvents" :key="ev.id" :value="ev.id">
                      {{ ev.title }} · {{ ev.branch_name || 'All branches' }} ·
                      {{ ev.start_at ? formatDateTime(ev.start_at) : 'No date' }}
                    </option>
                  </select>
                </label>
                <label
                  v-if="scannerSessions.length > 0"
                  class="mt-3 block text-xs text-gray-500"
                >
                  Scan session (locked)
                  <select
                    v-model="scannerSessionId"
                    :class="inputClass"
                    class="mt-1"
                    @change="persistScannerSessionLock()"
                  >
                    <option value="">No session — event check-in only</option>
                    <option
                      v-for="session in scannerSessions"
                      :key="session.id"
                      :value="session.id"
                    >
                      {{ session.name }} · {{ formatLongDate(session.date) || '—' }}
                      <template v-if="session.time"> · {{ session.time }}</template>
                      <template v-if="session.venue"> · {{ session.venue }}</template>
                      <template v-if="session.requires_checkout">
                        · outdoor (repeat scan = return)
                      </template>
                    </option>
                  </select>
                </label>
                <p
                  v-if="scannerSessionId"
                  class="mt-2 rounded-lg bg-primary-50 px-3 py-2 text-xs text-primary-900 dark:bg-primary-950/40 dark:text-primary-100"
                >
                  🔒 Session locked — every scan records this session. Repeated scans are
                  safe; on an outdoor session a repeat scan records the return.
                </p>
                <p
                  v-else-if="scannerSessions.length > 0"
                  class="mt-2 text-xs text-gray-500"
                >
                  Choose a session to lock the scanner to it, or leave empty for
                  event-level check-in only. Repeated scans are always idempotent.
                </p>
                <p v-else class="mt-2 text-xs text-gray-500">
                  No sessions scheduled for this event — scans check in at event level
                  only. Repeated scans are idempotent.
                </p>
                <p
                  v-if="scannerLoading"
                  role="status"
                  aria-live="polite"
                  class="mt-3 text-sm text-gray-500"
                >
                  Loading scanner…
                </p>
                <p
                  v-if="scannerError"
                  class="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
                >
                  {{ scannerError }}
                </p>
                <div class="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    class="min-h-11 flex-1 rounded-lg bg-primary-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
                    :disabled="scannerBusy || !scannerEventId || scannerCameraActive"
                    @click="startScannerCamera()"
                  >
                    {{ scannerCameraActive ? 'Camera on…' : 'Scan badge QR' }}
                  </button>
                  <button
                    v-if="scannerCameraActive"
                    type="button"
                    class="min-h-11 rounded-lg border border-gray-300 px-3 text-xs font-medium dark:border-gray-700"
                    @click="stopScannerCamera()"
                  >
                    Stop camera
                  </button>
                </div>
                <video
                  v-show="scannerCameraActive"
                  ref="scannerVideo"
                  class="mt-3 w-full rounded-lg bg-black"
                  playsinline
                  muted
                ></video>
                <p
                  v-if="scannerCameraError"
                  class="mt-2 text-xs text-red-700 dark:text-red-300"
                >
                  {{ scannerCameraError }}
                </p>
                <form
                  class="mt-3 flex gap-2"
                  @submit.prevent="submitBadgeScan(scannerTicket)"
                >
                  <input
                    v-model="scannerTicket"
                    :class="inputClass"
                    class="flex-1"
                    placeholder="Or type ticket code"
                  />
                  <button
                    type="submit"
                    class="min-h-11 rounded-lg bg-gray-900 px-3 text-xs font-semibold text-white disabled:opacity-60 dark:bg-white dark:text-gray-900"
                    :disabled="scannerBusy || !scannerEventId || !scannerTicket.trim()"
                  >
                    Check in
                  </button>
                </form>
              </div>
              <div
                v-if="scannerPending"
                class="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
              >
                <p class="font-semibold">Accommodation needed?</p>
                <p class="mt-1 text-xs">
                  Does <strong>{{ scannerPending.attendeeName }}</strong> need
                  accommodation for this residential event?
                </p>
                <div class="mt-3 grid gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    class="min-h-11 rounded-lg bg-primary-600 px-3 py-2 text-sm font-semibold text-white disabled:opacity-60"
                    :disabled="scannerBusy"
                    @click="answerScannerAccommodation(true)"
                  >
                    Yes — needs accommodation
                  </button>
                  <button
                    type="button"
                    class="min-h-11 rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold dark:border-gray-700"
                    :disabled="scannerBusy"
                    @click="answerScannerAccommodation(false)"
                  >
                    No — day attendee
                  </button>
                </div>
                <button
                  type="button"
                  class="mt-2 min-h-9 text-xs text-gray-600 underline dark:text-gray-300"
                  :disabled="scannerBusy"
                  @click="cancelScannerAccommodation"
                >
                  Cancel scan
                </button>
              </div>
              <div
                v-if="scannerResult"
                class="rounded-xl border border-green-200 bg-green-50 p-4 text-sm text-green-900 dark:border-green-900 dark:bg-green-950/40 dark:text-green-100"
              >
                <p class="font-semibold">
                  {{
                    scannerResult.session?.returned
                      ? 'Return recorded'
                      : scannerResult.already
                        ? 'Already checked in'
                        : 'Checked in'
                  }}
                  — {{ scannerResult.attendee_name }}
                </p>
                <p v-if="scannerResult.session" class="mt-1 text-xs font-medium">
                  <template v-if="scannerResult.session.returned">
                    Return recorded for {{ scannerResult.session.name }}
                    <span v-if="scannerResult.session.returned_at">
                      at {{ formatDateTime(scannerResult.session.returned_at) }}</span
                    >
                  </template>
                  <template v-else-if="scannerResult.session.already">
                    Already in {{ scannerResult.session.name }}
                    <span v-if="scannerResult.session.recorded_at">
                      since {{ formatDateTime(scannerResult.session.recorded_at) }}</span
                    >
                  </template>
                  <template v-else> Added to {{ scannerResult.session.name }} </template>
                </p>
                <p
                  v-if="scannerResult.accommodation_needed === true"
                  class="mt-1 text-xs font-medium"
                >
                  Accommodation: needed
                </p>
                <p
                  v-else-if="scannerResult.accommodation_needed === false"
                  class="mt-1 text-xs font-medium"
                >
                  Accommodation: not needed
                </p>
                <p v-if="scannerResult.room" class="mt-1 text-xs font-medium">
                  Room:
                  {{ scannerResult.room.name
                  }}<template v-if="scannerResult.room.room_code">
                    ({{ scannerResult.room.room_code }})</template
                  >
                  <span v-if="scannerResult.auto_allocated"> · auto-allocated</span>
                </p>
                <p
                  v-else-if="scannerResult.accommodation_needed === true"
                  class="mt-1 text-xs font-medium text-amber-700"
                >
                  {{
                    scannerResult.room_allocation_message ||
                    'No matching room with a free bed — allocate this attendee manually.'
                  }}
                </p>
                <p v-if="scannerResult.badge_print" class="mt-1 text-xs font-medium">
                  {{ scannerBadgePrintMessage(scannerResult.badge_print) }}
                </p>
                <p class="mt-1 text-xs">
                  Ticket: {{ scannerResult.ticket_code || '—' }} ·
                  {{ formatDateTime(scannerResult.scanned_at) }}
                </p>
                <p class="text-xs">Scanned by {{ scannerResult.scanned_by_name }}</p>
                <div
                  v-if="scannerResult.registration"
                  class="mt-3 space-y-2 border-t border-green-200 pt-3 dark:border-green-900"
                >
                  <div class="flex flex-wrap gap-2">
                    <button
                      type="button"
                      class="min-h-10 rounded-lg border border-green-700/30 bg-white px-3 text-xs font-semibold text-green-900 disabled:opacity-60 dark:bg-green-950/40 dark:text-green-100"
                      :disabled="scannerActionBusy"
                      @click="reprintScannerBadge()"
                    >
                      {{ scannerActionBusy ? 'Working…' : 'Reprint badge' }}
                    </button>
                  </div>
                  <div
                    v-if="scannerRooms.length > 0"
                    class="flex flex-wrap items-center gap-2"
                  >
                    <select
                      v-model="scannerRoomId"
                      :class="inputClass"
                      class="min-w-[12rem] flex-1"
                      aria-label="Choose room for this attendee"
                    >
                      <option value="">Choose room…</option>
                      <option
                        v-for="room in scannerRooms"
                        :key="room.id"
                        :value="room.id"
                      >
                        {{ scannerRoomLabel(room) }}
                      </option>
                    </select>
                    <button
                      type="button"
                      class="min-h-10 rounded-lg bg-green-800 px-3 text-xs font-semibold text-white disabled:opacity-60"
                      :disabled="!scannerRoomId || scannerActionBusy"
                      @click="allocateScannerRoom()"
                    >
                      {{ scannerResult.room ? 'Change room' : 'Allocate room' }}
                    </button>
                  </div>
                  <p
                    v-if="scannerActionError"
                    class="text-xs font-medium text-red-700 dark:text-red-300"
                  >
                    {{ scannerActionError }}
                  </p>
                  <p
                    v-if="scannerActionMessage"
                    class="text-xs font-medium text-green-900 dark:text-green-100"
                  >
                    {{ scannerActionMessage }}
                  </p>
                </div>
              </div>
              <div class="rounded-xl bg-white p-4 dark:bg-gray-900">
                <h2 class="text-sm font-semibold">Recent scans</h2>
                <p v-if="scannerScans.length === 0" class="mt-2 text-sm text-gray-500">
                  No scans for this event yet.
                </p>
                <div v-else class="mt-3 overflow-x-auto">
                  <table v-table-standard class="min-w-full text-left text-xs">
                    <thead class="text-[11px] uppercase tracking-wide text-gray-500">
                      <tr>
                        <th class="px-2 py-1.5">Time</th>
                        <th class="px-2 py-1.5">Attendee</th>
                        <th class="px-2 py-1.5">Ticket</th>
                        <th class="px-2 py-1.5">Result</th>
                        <th class="px-2 py-1.5">Scanned by</th>
                      </tr>
                    </thead>
                    <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                      <tr v-for="scan in scannerScans" :key="scan.id">
                        <td class="whitespace-nowrap px-2 py-1.5">
                          {{ scan.scanned_at ? formatDateTime(scan.scanned_at) : '—' }}
                        </td>
                        <td class="px-2 py-1.5">{{ scan.attendee_name || '—' }}</td>
                        <td class="px-2 py-1.5 font-mono">
                          {{ scan.ticket_code || '—' }}
                        </td>
                        <td class="px-2 py-1.5">{{ scan.result.replace(/_/g, ' ') }}</td>
                        <td class="px-2 py-1.5">{{ scan.scanned_by_name || '—' }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </template>
        </template>
      </template>
    </div>
  </div>
</template>
