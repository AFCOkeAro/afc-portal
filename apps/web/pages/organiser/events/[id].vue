<script setup lang="ts">
import EventDrivePanel from '~/components/EventDrivePanel.vue'
import EventAccommodationPanel from '~/components/EventAccommodationPanel.vue'
import { EXPENSE_FUNDING_SOURCES, EXPENSE_FUNDING_SOURCE_LABELS } from '@afc/shared'

/**
 * Organiser event workspace: the programme's details plus only the areas
 * granted to the signed-in organiser (details/schedule/speakers/resources/
 * budget/registration). Every read/write goes through /api/organiser/*
 * where the server verifies the collaborator row and its areas.
 */
definePageMeta({ layout: 'organiser' })

const api = useApi()
const { confirm: confirmAction } = useConfirmDialog()
const route = useRoute()
const id = String(route.params.id)

interface OrgEvent {
  id: string
  title: string
  slug?: string | null
  summary?: string | null
  event_type?: string | null
  event_mode?: string | null
  start_at: string
  end_at?: string | null
  location?: string | null
  address?: string | null
  status?: string | null
  branch_name?: string | null
  currency?: string | null
  fee_amount?: string | number | null
  registration_open?: boolean | null
  registration_mode?: string | null
  capacity?: number | null
  is_residential?: boolean | null
  visibility?: string | null
}
interface OrgRegistration {
  id: string
  registrant_first_name?: string | null
  registrant_last_name?: string | null
  email?: string | null
  phone?: string | null
  age_group?: string | null
  branch_name?: string | null
  registration_status: string
  ticket_code?: string | null
  participant_category?: string | null
  checked_in_at?: string | null
  created_at?: string | null
}
interface OrgSpeaker {
  id: string
  person_name?: string | null
  external_name?: string | null
  status: string
  special_requests?: string | null
  bio?: string | null
  email?: string | null
  phone?: string | null
  sex?: string | null
}
interface OrgResource {
  id: string
  title: string
  source_type: string
  kind: string
  url?: string | null
  status: string
  visibility?: string | null
  allowed_roles?: string[] | null
  speaker_name?: string | null
  speaker_name_override?: string | null
  created_at?: string | null
}
interface OrgActivity {
  id: string
  activity_type?: string | null
  title?: string | null
  position?: number | null
  duration_minutes?: number | null
  notes?: string | null
}
interface OrgSession {
  id: string
  session_name?: string | null
  session_date: string
  session_type: string
  start_time?: string | null
  end_time?: string | null
  venue?: string | null
  summary?: string | null
  public_visible?: boolean | null
  headcount_total?: number | null
  activities?: OrgActivity[]
}
interface OrgBudget {
  id: string
  category_key: string
  amount?: string | number | null
  notes?: string | null
}
interface OrgExpense {
  id: string
  category: string
  category_other_label?: string | null
  amount?: string | number | null
  currency: string
  funding_source?: string | null
  spent_on: string
  receipt?: string | null
  notes?: string | null
  transaction_by_name?: string | null
  recorded_by_name?: string | null
}
interface OrgIncome {
  id: string
  source: string
  source_other_label?: string | null
  amount?: string | number | null
  currency: string
  received_on: string
  reference?: string | null
  notes?: string | null
  transaction_by_name?: string | null
  receipt?: string | null
  recorded_by_name?: string | null
}
interface OrgFinance {
  budgets: OrgBudget[]
  expenses: OrgExpense[]
  income: OrgIncome[]
  categories: Array<{ key: string; label: string }>
}
interface OrgAnnouncement {
  id: string
  title?: string | null
  body: string
  category: string
  pinned?: boolean | null
  is_active?: boolean | null
  published_at?: string | null
  created_at?: string | null
}
interface Payload {
  data: {
    event: OrgEvent
    areas: string[]
    read_only_areas?: string[]
    registrations: OrgRegistration[] | null
    speakers: OrgSpeaker[] | null
    resources: OrgResource[] | null
    sessions: OrgSession[] | null
    finance: OrgFinance | null
    announcements?: OrgAnnouncement[] | null
  }
}

const { data, pending, error, refresh } = await useAsyncData(
  `organiser-event-${id}`,
  () => api.get<Payload>(`/api/organiser/events/${id}`),
)
const payload = computed(() => data.value?.data ?? null)
const event = computed<OrgEvent | null>(() => payload.value?.event ?? null)
const areas = computed<string[]>(() => payload.value?.areas ?? [])
const readOnlyAreas = computed<string[]>(() => payload.value?.read_only_areas ?? [])

const AREA_LABELS: Record<string, string> = {
  feedback: 'Feedback',
  details: 'Programme details',
  schedule: 'Schedule & sessions',
  speakers: 'Speakers',
  resources: 'Resources',
  budget: 'Budget & expenses',
  registration: 'Registrations & check-in',
  announcements: 'Announcements',
  drive: 'Event Drive',
}
const TAB_DEFS = [
  { id: 'schedule', area: 'schedule', label: 'Schedule' },
  { id: 'announcements', area: 'announcements', label: 'Announcements' },
  { id: 'speakers', area: 'speakers', label: 'Speakers' },
  { id: 'resources', area: 'resources', label: 'Resources' },
  { id: 'drive', area: 'drive', label: 'Event Drive' },
  { id: 'budget', area: 'budget', label: 'Budget & expenses' },
  { id: 'registration', area: 'registration', label: 'Registrations' },
]
interface TrackerTab {
  id: string
  label: string
}
const tabs = computed<TrackerTab[]>(() => [
  { id: 'overview', label: 'Overview' },
  { id: 'feedback', label: 'Feedback' },
  ...TAB_DEFS.filter((t: (typeof TAB_DEFS)[number]) => areas.value.includes(t.area)).map(
    (t: (typeof TAB_DEFS)[number]) => ({
      id: t.id as string,
      label: readOnlyAreas.value.includes(t.area)
        ? `${t.label} · read only`
        : (t.label as string),
    }),
  ),
])
const activeTab = ref(
  typeof route.query.tab === 'string' && route.query.tab !== ''
    ? route.query.tab
    : 'overview',
)
watch(tabs, (list: TrackerTab[]) => {
  if (!list.some((t: TrackerTab) => t.id === activeTab.value))
    activeTab.value = list[0]?.id ?? 'overview'
})
function canArea(area: string): boolean {
  return areas.value.includes(area)
}
function canWrite(area: string): boolean {
  return areas.value.includes(area) && !readOnlyAreas.value.includes(area)
}
function areaLabel(area: string): string {
  return AREA_LABELS[area] ?? area
}

/* ---------------- announcements ---------------- */
const ANNOUNCEMENT_CATEGORIES = [
  { label: 'Update', value: 'update' },
  { label: 'Session starting', value: 'session' },
  { label: 'Meal', value: 'meal' },
  { label: 'Urgent', value: 'urgent' },
  { label: 'General', value: 'general' },
]
const ANNOUNCEMENT_QUICK_MESSAGES = [
  'Next session is starting now.',
  'Meal is ready — please come to the dining hall.',
  'The next session starts in 15 minutes.',
  'Please return to the main hall.',
]
const announcementForm = ref({
  title: '',
  body: '',
  category: 'update',
  pinned: false,
})
const announcementSaving = ref(false)
const announcementMessage = ref('')
const announcementError = ref('')
const announcementBusyId = ref<string | null>(null)
function announcementCategoryLabel(value: string): string {
  return ANNOUNCEMENT_CATEGORIES.find((entry) => entry.value === value)?.label ?? value
}
async function publishAnnouncement(): Promise<void> {
  announcementMessage.value = ''
  announcementError.value = ''
  if (!announcementForm.value.body.trim()) {
    announcementError.value = 'Write the announcement first.'
    return
  }
  announcementSaving.value = true
  try {
    const result = await api.post<{ data: { notified?: number } }>(
      `/api/organiser/events/${id}/announcements`,
      {
        title: announcementForm.value.title.trim() || undefined,
        body: announcementForm.value.body.trim(),
        category: announcementForm.value.category,
        pinned: announcementForm.value.pinned,
      },
    )
    announcementMessage.value =
      (result.data.notified ?? 0) > 0
        ? `Published and sent to ${result.data.notified} Telegram attendee(s).`
        : 'Published to attendee updates.'
    announcementForm.value = { title: '', body: '', category: 'update', pinned: false }
    await refresh()
  } catch (cause) {
    announcementError.value =
      cause instanceof Error ? cause.message : 'Could not publish that announcement'
  } finally {
    announcementSaving.value = false
  }
}
async function removeAnnouncement(announcement: OrgAnnouncement): Promise<void> {
  const ok = await confirmAction({
    title: 'Remove announcement?',
    message: `Remove "${announcement.title || 'this announcement'}" from attendee updates?`,
    confirmLabel: 'Remove announcement',
  })
  if (!ok) return
  announcementBusyId.value = announcement.id
  announcementError.value = ''
  try {
    await api.remove(`/api/organiser/events/${id}/announcements/${announcement.id}`)
    announcementMessage.value = 'Announcement removed.'
    await refresh()
  } catch (cause) {
    announcementError.value =
      cause instanceof Error ? cause.message : 'Could not remove that announcement'
  } finally {
    announcementBusyId.value = null
  }
}

/* ---------------- formatting ---------------- */
function formatDateTime(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString()
}
function formatDay(value?: string | null): string {
  if (!value) return '—'
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString()
}
function formatMoney(value: unknown, currency?: string | null): string {
  const n = Number(value ?? 0)
  const shown = Number.isFinite(n)
    ? n.toLocaleString(undefined, { maximumFractionDigits: 2 })
    : String(value ?? '')
  return `${currency ?? ''} ${shown}`.trim()
}
function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`
}
function toLocalInput(value?: string | null): string {
  if (!value) return ''
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}`
}
function fromLocalInput(value: string): string | null {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}
function fullName(first?: string | null, last?: string | null): string {
  return [first, last].filter(Boolean).join(' ').trim() || 'Unnamed'
}

/* ---------------- details ---------------- */
const detailsForm = ref({
  title: '',
  summary: '',
  start_local: '',
  end_local: '',
  location: '',
  address: '',
})
watch(
  event,
  (ev: OrgEvent | null) => {
    if (!ev) return
    detailsForm.value = {
      title: ev.title ?? '',
      summary: ev.summary ?? '',
      start_local: toLocalInput(ev.start_at),
      end_local: toLocalInput(ev.end_at),
      location: ev.location ?? '',
      address: ev.address ?? '',
    }
  },
  { immediate: true },
)
const savingDetails = ref(false)
const detailsMessage = ref('')
const detailsError = ref('')
async function saveDetails(): Promise<void> {
  detailsMessage.value = ''
  detailsError.value = ''
  if (detailsForm.value.title.trim() === '') {
    detailsError.value = 'Title is required.'
    return
  }
  savingDetails.value = true
  try {
    const body: Record<string, unknown> = {
      title: detailsForm.value.title.trim(),
      summary: detailsForm.value.summary.trim() || null,
      location: detailsForm.value.location.trim() || null,
      address: detailsForm.value.address.trim() || null,
    }
    const start = fromLocalInput(detailsForm.value.start_local)
    const end = fromLocalInput(detailsForm.value.end_local)
    if (start) body.start_at = start
    if (end) body.end_at = end
    await api.patch(`/api/organiser/events/${id}`, body)
    detailsMessage.value = 'Programme details saved.'
    await refresh()
  } catch (cause) {
    detailsError.value = cause instanceof Error ? cause.message : 'Could not save details'
  } finally {
    savingDetails.value = false
  }
}

/* ---------------- schedule ---------------- */
const showSessionModal = ref(false)
const sessionSaving = ref(false)
const sessionError = ref('')
const sessionForm = ref({
  session_name: '',
  session_date: todayIso(),
  session_type: 'event',
  start_time: '',
  end_time: '',
  venue: '',
  summary: '',
})
const SESSION_TYPE_OPTIONS = [
  'event',
  'breakout',
  'panel',
  'talk',
  'q_and_a',
  'workshop',
  'worship',
  'article_review',
  'interactive',
  'prayer_session',
  'keynote',
  'movie',
  'meal',
  'other',
].map((value) => ({ label: value.replace(/_/g, ' '), value }))

function openSessionModal(): void {
  sessionForm.value = {
    session_name: '',
    session_date: todayIso(),
    session_type: 'event',
    start_time: '',
    end_time: '',
    venue: '',
    summary: '',
  }
  sessionError.value = ''
  showSessionModal.value = true
}
async function saveSession(): Promise<void> {
  sessionError.value = ''
  if (sessionForm.value.session_name.trim() === '') {
    sessionError.value = 'Give the session a name.'
    return
  }
  sessionSaving.value = true
  try {
    await api.post(`/api/organiser/events/${id}/sessions`, {
      session_name: sessionForm.value.session_name.trim(),
      session_date: sessionForm.value.session_date,
      session_type: sessionForm.value.session_type,
      start_time: sessionForm.value.start_time || null,
      end_time: sessionForm.value.end_time || null,
      venue: sessionForm.value.venue.trim() || null,
      summary: sessionForm.value.summary.trim() || null,
      public_visible: true,
    })
    showSessionModal.value = false
    await refresh()
  } catch (cause) {
    sessionError.value =
      cause instanceof Error ? cause.message : 'Could not add that session'
  } finally {
    sessionSaving.value = false
  }
}

/* ---------------- speakers ---------------- */
const showSpeakerModal = ref(false)
const speakerSaving = ref(false)
const speakerError = ref('')
const speakerForm = ref({
  external_name: '',
  email: '',
  phone: '',
  status: 'pending',
  bio: '',
})
function openSpeakerModal(): void {
  speakerForm.value = {
    external_name: '',
    email: '',
    phone: '',
    status: 'pending',
    bio: '',
  }
  speakerError.value = ''
  showSpeakerModal.value = true
}
async function saveSpeaker(): Promise<void> {
  speakerError.value = ''
  if (speakerForm.value.external_name.trim() === '') {
    speakerError.value = 'Speaker name is required.'
    return
  }
  speakerSaving.value = true
  try {
    await api.post(`/api/organiser/events/${id}/speakers`, {
      external_name: speakerForm.value.external_name.trim(),
      email: speakerForm.value.email.trim() || undefined,
      phone: speakerForm.value.phone.trim() || undefined,
      status: speakerForm.value.status,
      bio: speakerForm.value.bio.trim() || undefined,
    })
    showSpeakerModal.value = false
    await refresh()
  } catch (cause) {
    speakerError.value =
      cause instanceof Error ? cause.message : 'Could not add that speaker'
  } finally {
    speakerSaving.value = false
  }
}

/* ---------------- resources ---------------- */
const showResourceModal = ref(false)
const resourceSaving = ref(false)
const resourceError = ref('')
const resourceForm = ref({
  title: '',
  url: '',
  kind: 'document',
  visibility: 'public',
})
const RESOURCE_KIND_OPTIONS = [
  'document',
  'spreadsheet',
  'pdf',
  'image',
  'video',
  'archive',
  'other',
].map((value) => ({ label: value.replace(/_/g, ' '), value }))
const RESOURCE_VISIBILITY_OPTIONS = [
  { label: 'Public', value: 'public' },
  { label: 'Staff', value: 'staff' },
  { label: 'Managers only', value: 'managers' },
]
const RESOURCE_STATUS_OPTIONS = [
  { label: 'Pending', value: 'pending' },
  { label: 'Approved', value: 'approved' },
  { label: 'Rejected', value: 'rejected' },
]
const resourceBusyId = ref<string | null>(null)
const resourceActionMessage = ref('')
const resourceActionError = ref('')
async function updateOrganiserResource(
  row: OrgResource,
  patch: Record<string, unknown>,
  notice: string,
): Promise<void> {
  resourceBusyId.value = row.id
  resourceActionMessage.value = ''
  resourceActionError.value = ''
  try {
    await api.patch(`/api/organiser/events/${id}/resources/${row.id}`, patch)
    resourceActionMessage.value = notice
    await refresh()
  } catch (cause) {
    resourceActionError.value =
      cause instanceof Error ? cause.message : 'Could not update that resource'
  } finally {
    resourceBusyId.value = null
  }
}
function updateResourceVisibility(row: OrgResource, value: string): void {
  void updateOrganiserResource(
    row,
    { visibility: value, allowed_roles: [] },
    `Visibility updated for ${row.title}.`,
  )
}
function updateResourceStatus(row: OrgResource, value: string): void {
  void updateOrganiserResource(row, { status: value }, `Status updated for ${row.title}.`)
}
const editingResourceSpeakerId = ref<string | null>(null)
const resourceSpeakerDraft = ref('')
function startResourceSpeakerEdit(row: OrgResource): void {
  resourceActionError.value = ''
  editingResourceSpeakerId.value = row.id
  resourceSpeakerDraft.value = row.speaker_name_override ?? row.speaker_name ?? ''
}
function cancelResourceSpeakerEdit(): void {
  editingResourceSpeakerId.value = null
  resourceSpeakerDraft.value = ''
}
async function saveResourceSpeaker(row: OrgResource): Promise<void> {
  resourceBusyId.value = row.id
  resourceActionMessage.value = ''
  resourceActionError.value = ''
  try {
    const value = resourceSpeakerDraft.value.trim()
    await api.patch(`/api/organiser/events/${id}/resources/${row.id}`, {
      speaker_name_override: value === '' ? null : value,
    })
    editingResourceSpeakerId.value = null
    resourceSpeakerDraft.value = ''
    resourceActionMessage.value = `Speaker name updated for ${row.title}.`
    await refresh()
  } catch (cause) {
    resourceActionError.value =
      cause instanceof Error ? cause.message : 'Could not change the speaker name'
  } finally {
    resourceBusyId.value = null
  }
}
function openResourceModal(): void {
  resourceForm.value = { title: '', url: '', kind: 'document', visibility: 'public' }
  resourceError.value = ''
  showResourceModal.value = true
}
async function saveResource(): Promise<void> {
  resourceError.value = ''
  if (resourceForm.value.title.trim() === '' || resourceForm.value.url.trim() === '') {
    resourceError.value = 'Title and link URL are required.'
    return
  }
  resourceSaving.value = true
  try {
    await api.post(`/api/organiser/events/${id}/resources`, {
      title: resourceForm.value.title.trim(),
      source_type: 'link',
      kind: resourceForm.value.kind,
      url: resourceForm.value.url.trim(),
      visibility: resourceForm.value.visibility,
      allowed_roles: [],
    })
    showResourceModal.value = false
    await refresh()
  } catch (cause) {
    resourceError.value =
      cause instanceof Error ? cause.message : 'Could not share that resource'
  } finally {
    resourceSaving.value = false
  }
}

/* ---------------- finance ---------------- */
const finance = computed<OrgFinance | null>(() => payload.value?.finance ?? null)
const budgetTotal = computed(() =>
  (finance.value?.budgets ?? []).reduce(
    (sum: number, row: OrgBudget) => sum + Number(row.amount ?? 0),
    0,
  ),
)
const expenseTotal = computed(() =>
  (finance.value?.expenses ?? []).reduce(
    (sum: number, row: OrgExpense) => sum + Number(row.amount ?? 0),
    0,
  ),
)
const incomeTotal = computed(() =>
  (finance.value?.income ?? []).reduce(
    (sum: number, row: OrgIncome) => sum + Number(row.amount ?? 0),
    0,
  ),
)
const categoryOptions = computed(() =>
  (finance.value?.categories ?? []).map((c: { key: string; label: string }) => ({
    label: c.label,
    value: c.key,
  })),
)
const sourceOptions = EXPENSE_FUNDING_SOURCES.map((value: string) => ({
  label:
    EXPENSE_FUNDING_SOURCE_LABELS[value as keyof typeof EXPENSE_FUNDING_SOURCE_LABELS] ??
    value,
  value,
}))
function expenseFundingLabel(row: OrgExpense): string {
  const key = String(row.funding_source ?? 'parent_church')
  return (
    EXPENSE_FUNDING_SOURCE_LABELS[key as keyof typeof EXPENSE_FUNDING_SOURCE_LABELS] ??
    key.replace(/_/g, ' ')
  )
}
const currencyOptions = [
  { label: 'NGN', value: 'NGN' },
  { label: 'USD', value: 'USD' },
  { label: 'GBP', value: 'GBP' },
]

const showExpenseModal = ref(false)
const expenseSaving = ref(false)
const expenseError = ref('')
const expenseReceiptFile = ref<File | null>(null)
const expenseReceiptName = ref('')
const expenseForm = ref({
  category: '',
  category_other_label: '',
  amount: '',
  currency: 'NGN',
  funding_source: 'parent_church',
  spent_on: todayIso(),
  notes: '',
  transaction_by_name: '',
})
function pickExpenseReceipt(event: Event): void {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0] ?? null
  if (!picked) return
  if (picked.size > 10 * 1024 * 1024) {
    expenseError.value = 'That file is larger than 10 MB.'
    input.value = ''
    return
  }
  expenseReceiptFile.value = picked
  expenseReceiptName.value = picked.name
}
function clearExpenseReceipt(): void {
  expenseReceiptFile.value = null
  expenseReceiptName.value = ''
}
function openExpenseModal(): void {
  expenseForm.value = {
    category: finance.value?.categories?.[0]?.key ?? '',
    category_other_label: '',
    amount: '',
    currency: 'NGN',
    funding_source: 'parent_church',
    spent_on: todayIso(),
    notes: '',
    transaction_by_name: '',
  }
  clearExpenseReceipt()
  expenseError.value = ''
  showExpenseModal.value = true
}
async function saveExpense(): Promise<void> {
  expenseError.value = ''
  if (expenseForm.value.category === '' || Number(expenseForm.value.amount) <= 0) {
    expenseError.value = 'Choose a category and enter a positive amount.'
    return
  }
  expenseSaving.value = true
  try {
    let receipt: string | undefined
    if (expenseReceiptFile.value) {
      const uploadBody = new FormData()
      uploadBody.append('file', expenseReceiptFile.value)
      try {
        const uploaded = await api.post<{ data: { id: string } }>(
          `/api/organiser/events/${id}/expenses/upload`,
          uploadBody,
        )
        receipt = uploaded.data.id
      } catch (cause) {
        expenseError.value =
          cause instanceof Error ? cause.message : 'Could not upload that receipt'
        return
      }
    }
    await api.post(`/api/organiser/events/${id}/expenses`, {
      category: expenseForm.value.category,
      ...(expenseForm.value.category === 'other'
        ? { category_other_label: expenseForm.value.category_other_label.trim() }
        : {}),
      amount: expenseForm.value.amount,
      currency: expenseForm.value.currency,
      funding_source: expenseForm.value.funding_source,
      spent_on: expenseForm.value.spent_on,
      ...(receipt ? { receipt } : {}),
      notes: expenseForm.value.notes.trim() || undefined,
      transaction_by_name: expenseForm.value.transaction_by_name.trim() || undefined,
    })
    showExpenseModal.value = false
    clearExpenseReceipt()
    await refresh()
  } catch (cause) {
    expenseError.value =
      cause instanceof Error ? cause.message : 'Could not record the expense'
  } finally {
    expenseSaving.value = false
  }
}

const showIncomeModal = ref(false)
const incomeSaving = ref(false)
const incomeError = ref('')
const incomeForm = ref({
  source: 'parent_church',
  source_other_label: '',
  amount: '',
  currency: 'NGN',
  received_on: todayIso(),
  reference: '',
  notes: '',
  transaction_by_name: '',
})
const incomeReceiptFile = ref<File | null>(null)
const incomeReceiptName = ref('')
function pickIncomeReceipt(event: Event): void {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0] ?? null
  if (!picked) return
  if (picked.size > 10 * 1024 * 1024) {
    incomeError.value = 'That file is larger than 10 MB.'
    input.value = ''
    return
  }
  incomeReceiptFile.value = picked
  incomeReceiptName.value = picked.name
}
function clearIncomeReceipt(): void {
  incomeReceiptFile.value = null
  incomeReceiptName.value = ''
}
function openIncomeModal(): void {
  incomeForm.value = {
    source: 'parent_church',
    source_other_label: '',
    amount: '',
    currency: 'NGN',
    received_on: todayIso(),
    reference: '',
    notes: '',
    transaction_by_name: '',
  }
  clearIncomeReceipt()
  incomeError.value = ''
  showIncomeModal.value = true
}
async function saveIncome(): Promise<void> {
  incomeError.value = ''
  if (Number(incomeForm.value.amount) <= 0) {
    incomeError.value = 'Enter a positive amount.'
    return
  }
  incomeSaving.value = true
  try {
    let receipt: string | undefined
    if (incomeReceiptFile.value) {
      const uploadBody = new FormData()
      uploadBody.append('file', incomeReceiptFile.value)
      try {
        const uploaded = await api.post<{ data: { id: string } }>(
          `/api/organiser/events/${id}/expenses/upload`,
          uploadBody,
        )
        receipt = uploaded.data.id
      } catch (cause) {
        incomeError.value =
          cause instanceof Error ? cause.message : 'Could not upload that receipt'
        return
      }
    }
    await api.post(`/api/organiser/events/${id}/income`, {
      source: incomeForm.value.source,
      ...(incomeForm.value.source === 'other'
        ? { source_other_label: incomeForm.value.source_other_label.trim() }
        : {}),
      amount: incomeForm.value.amount,
      currency: incomeForm.value.currency,
      received_on: incomeForm.value.received_on,
      reference: incomeForm.value.reference.trim() || undefined,
      notes: incomeForm.value.notes.trim() || undefined,
      transaction_by_name: incomeForm.value.transaction_by_name.trim() || undefined,
      ...(receipt ? { receipt } : {}),
    })
    showIncomeModal.value = false
    clearIncomeReceipt()
    await refresh()
  } catch (cause) {
    incomeError.value =
      cause instanceof Error ? cause.message : 'Could not record the income'
  } finally {
    incomeSaving.value = false
  }
}

const showExpenseEditModal = ref(false)
const editingExpense = ref<OrgExpense | null>(null)
const expenseEditForm = ref({
  category: '',
  category_other_label: '',
  amount: '',
  currency: 'NGN',
  funding_source: 'parent_church',
  spent_on: '',
  notes: '',
  transaction_by_name: '',
})
const expenseEditReceiptFile = ref<File | null>(null)
const expenseEditReceiptName = ref('')
const expenseEditSaving = ref(false)
const expenseEditError = ref('')
function pickExpenseEditReceipt(event: Event): void {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0] ?? null
  if (!picked) return
  if (picked.size > 10 * 1024 * 1024) {
    expenseEditError.value = 'That file is larger than 10 MB.'
    input.value = ''
    return
  }
  expenseEditReceiptFile.value = picked
  expenseEditReceiptName.value = picked.name
}
function openExpenseEdit(row: OrgExpense): void {
  editingExpense.value = row
  expenseEditForm.value = {
    category: row.category,
    category_other_label: row.category_other_label ?? '',
    amount: row.amount === null || row.amount === undefined ? '' : String(row.amount),
    currency: row.currency || 'NGN',
    funding_source: row.funding_source || 'parent_church',
    spent_on: row.spent_on ? String(row.spent_on).slice(0, 10) : todayIso(),
    notes: row.notes ?? '',
    transaction_by_name: row.transaction_by_name || row.recorded_by_name || '',
  }
  expenseEditReceiptFile.value = null
  expenseEditReceiptName.value = ''
  expenseEditError.value = ''
  showExpenseEditModal.value = true
}
async function saveExpenseEdit(): Promise<void> {
  const row = editingExpense.value
  if (!row) return
  expenseEditError.value = ''
  if (
    expenseEditForm.value.category === '' ||
    expenseEditForm.value.amount === '' ||
    (expenseEditForm.value.category === 'other' &&
      expenseEditForm.value.category_other_label.trim() === '')
  ) {
    expenseEditError.value =
      'Choose an expense group, enter an amount and describe it when Other.'
    return
  }
  expenseEditSaving.value = true
  try {
    let receipt: string | undefined
    if (expenseEditReceiptFile.value) {
      const uploadBody = new FormData()
      uploadBody.append('file', expenseEditReceiptFile.value)
      try {
        const uploaded = await api.post<{ data: { id: string } }>(
          `/api/organiser/events/${id}/expenses/upload`,
          uploadBody,
        )
        receipt = uploaded.data.id
      } catch (cause) {
        expenseEditError.value =
          cause instanceof Error ? cause.message : 'Could not upload that receipt'
        return
      }
    }
    await api.patch(`/api/organiser/events/${id}/expenses/${row.id}`, {
      category: expenseEditForm.value.category,
      ...(expenseEditForm.value.category === 'other'
        ? { category_other_label: expenseEditForm.value.category_other_label.trim() }
        : {}),
      amount: expenseEditForm.value.amount,
      currency: expenseEditForm.value.currency,
      funding_source: expenseEditForm.value.funding_source,
      spent_on: expenseEditForm.value.spent_on,
      notes: expenseEditForm.value.notes.trim() || null,
      transaction_by_name: expenseEditForm.value.transaction_by_name.trim() || null,
      ...(receipt ? { receipt } : {}),
    })
    showExpenseEditModal.value = false
    editingExpense.value = null
    expenseEditReceiptFile.value = null
    expenseEditReceiptName.value = ''
    await refresh()
  } catch (cause) {
    expenseEditError.value =
      cause instanceof Error ? cause.message : 'Could not update the expense'
  } finally {
    expenseEditSaving.value = false
  }
}

const showIncomeEditModal = ref(false)
const editingIncome = ref<OrgIncome | null>(null)
const incomeEditForm = ref({
  source: 'parent_church',
  source_other_label: '',
  amount: '',
  currency: 'NGN',
  received_on: '',
  reference: '',
  notes: '',
  transaction_by_name: '',
})
const incomeEditReceiptFile = ref<File | null>(null)
const incomeEditReceiptName = ref('')
function pickIncomeEditReceipt(event: Event): void {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0] ?? null
  if (!picked) return
  if (picked.size > 10 * 1024 * 1024) {
    incomeEditError.value = 'That file is larger than 10 MB.'
    input.value = ''
    return
  }
  incomeEditReceiptFile.value = picked
  incomeEditReceiptName.value = picked.name
}
const incomeEditSaving = ref(false)
const incomeEditError = ref('')
const showIncomeVoidModal = ref(false)
const voidingIncome = ref<OrgIncome | null>(null)
const incomeVoidReason = ref('')
const incomeVoidSaving = ref(false)
const incomeVoidError = ref('')
function openIncomeVoid(row: OrgIncome): void {
  voidingIncome.value = row
  incomeVoidReason.value = ''
  incomeVoidError.value = ''
  showIncomeVoidModal.value = true
}
async function saveIncomeVoid(): Promise<void> {
  const row = voidingIncome.value
  if (!row) return
  incomeVoidError.value = ''
  if (incomeVoidReason.value.trim() === '') {
    incomeVoidError.value = 'Give a reason for voiding this income.'
    return
  }
  incomeVoidSaving.value = true
  try {
    await api.remove(`/api/organiser/events/${id}/income/${row.id}`, {
      body: { reason: incomeVoidReason.value.trim() },
    })
    showIncomeVoidModal.value = false
    voidingIncome.value = null
    incomeVoidReason.value = ''
    await refresh()
  } catch (cause) {
    incomeVoidError.value =
      cause instanceof Error ? cause.message : 'Could not void the income'
  } finally {
    incomeVoidSaving.value = false
  }
}
function openIncomeEdit(row: OrgIncome): void {
  editingIncome.value = row
  incomeEditForm.value = {
    source: row.source,
    source_other_label: row.source_other_label ?? '',
    amount: row.amount === null || row.amount === undefined ? '' : String(row.amount),
    currency: row.currency || 'NGN',
    received_on: row.received_on ? String(row.received_on).slice(0, 10) : todayIso(),
    reference: row.reference ?? '',
    notes: row.notes ?? '',
    transaction_by_name: row.transaction_by_name || row.recorded_by_name || '',
  }
  incomeEditReceiptFile.value = null
  incomeEditReceiptName.value = ''
  incomeEditError.value = ''
  showIncomeEditModal.value = true
}
async function saveIncomeEdit(): Promise<void> {
  const row = editingIncome.value
  if (!row) return
  incomeEditError.value = ''
  if (
    incomeEditForm.value.amount === '' ||
    (incomeEditForm.value.source === 'other' &&
      incomeEditForm.value.source_other_label.trim() === '')
  ) {
    incomeEditError.value = 'Enter the amount and describe Other when selected.'
    return
  }
  incomeEditSaving.value = true
  try {
    let receipt: string | undefined
    if (incomeEditReceiptFile.value) {
      const uploadBody = new FormData()
      uploadBody.append('file', incomeEditReceiptFile.value)
      try {
        const uploaded = await api.post<{ data: { id: string } }>(
          `/api/organiser/events/${id}/expenses/upload`,
          uploadBody,
        )
        receipt = uploaded.data.id
      } catch (cause) {
        incomeEditError.value =
          cause instanceof Error ? cause.message : 'Could not upload that receipt'
        return
      }
    }
    await api.patch(`/api/organiser/events/${id}/income/${row.id}`, {
      source: incomeEditForm.value.source,
      ...(incomeEditForm.value.source === 'other'
        ? { source_other_label: incomeEditForm.value.source_other_label.trim() }
        : {}),
      amount: incomeEditForm.value.amount,
      currency: incomeEditForm.value.currency,
      received_on: incomeEditForm.value.received_on,
      reference: incomeEditForm.value.reference.trim() || null,
      notes: incomeEditForm.value.notes.trim() || null,
      transaction_by_name: incomeEditForm.value.transaction_by_name.trim() || null,
      ...(receipt ? { receipt } : {}),
    })
    showIncomeEditModal.value = false
    editingIncome.value = null
    incomeEditReceiptFile.value = null
    incomeEditReceiptName.value = ''
    await refresh()
  } catch (cause) {
    incomeEditError.value =
      cause instanceof Error ? cause.message : 'Could not update the income'
  } finally {
    incomeEditSaving.value = false
  }
}
async function replaceIncomeReceipt(row: OrgIncome, event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (file.size > 10 * 1024 * 1024) {
    incomeError.value = 'That file is larger than 10 MB.'
    input.value = ''
    return
  }
  incomeError.value = ''
  try {
    const body = new FormData()
    body.append('file', file)
    const uploaded = await api.post<{ data: { id: string } }>(
      `/api/organiser/events/${id}/expenses/upload`,
      body,
    )
    await api.patch(`/api/organiser/events/${id}/income/${row.id}`, {
      receipt: uploaded.data.id,
    })
    await refresh()
  } catch (cause) {
    incomeError.value =
      cause instanceof Error ? cause.message : 'Could not attach that receipt'
  }
}

const showBudgetModal = ref(false)
const editingBudget = ref<OrgBudget | null>(null)
const budgetForm = ref({ category_key: '', amount: '', notes: '' })
const budgetSaving = ref(false)
const budgetError = ref('')
const budgetDeleting = ref<string | null>(null)
function seedBudgetCategory(): string {
  const options = finance.value?.categories ?? []
  return options[0]?.key ?? ''
}
function openBudgetModal(): void {
  editingBudget.value = null
  budgetForm.value = {
    category_key: seedBudgetCategory(),
    amount: '',
    notes: '',
  }
  budgetError.value = ''
  showBudgetModal.value = true
}
function openBudgetEdit(row: OrgBudget): void {
  editingBudget.value = row
  budgetForm.value = {
    category_key: row.category_key,
    amount: row.amount === null || row.amount === undefined ? '' : String(row.amount),
    notes: row.notes ?? '',
  }
  budgetError.value = ''
  showBudgetModal.value = true
}
async function saveBudget(): Promise<void> {
  budgetError.value = ''
  if (budgetForm.value.category_key === '' || budgetForm.value.amount === '') {
    budgetError.value = 'Choose a category and enter a planned amount.'
    return
  }
  budgetSaving.value = true
  try {
    if (editingBudget.value) {
      await api.patch(`/api/organiser/events/${id}/budgets/${editingBudget.value.id}`, {
        category_key: budgetForm.value.category_key,
        amount: budgetForm.value.amount,
        notes: budgetForm.value.notes,
      })
    } else {
      await api.post(`/api/organiser/events/${id}/budgets`, {
        category_key: budgetForm.value.category_key,
        amount: budgetForm.value.amount,
        notes: budgetForm.value.notes.trim() || undefined,
      })
    }
    showBudgetModal.value = false
    editingBudget.value = null
    await refresh()
  } catch (cause) {
    budgetError.value =
      cause instanceof Error ? cause.message : 'Could not save the budget line'
  } finally {
    budgetSaving.value = false
  }
}
async function removeBudgetLine(row: OrgBudget): Promise<void> {
  const ok = await confirmAction({
    title: 'Remove budget line?',
    message: `Remove this budget line for ${row.category_key}?`,
    confirmLabel: 'Remove budget line',
  })
  if (!ok) return
  budgetError.value = ''
  budgetDeleting.value = row.id
  try {
    await api.remove(`/api/organiser/events/${id}/budgets/${row.id}`)
    await refresh()
  } catch (cause) {
    budgetError.value =
      cause instanceof Error ? cause.message : 'Could not remove the budget line'
  } finally {
    budgetDeleting.value = null
  }
}

/* ---------------- registrations ---------------- */
const regSearch = ref('')
const regBusy = ref<string | null>(null)
const regBadgeBusy = ref<string | null>(null)
const regNotice = ref('')
const regError = ref('')
const registrations = computed<OrgRegistration[]>(
  () => payload.value?.registrations ?? [],
)
const filteredRegs = computed<OrgRegistration[]>(() => {
  const q = regSearch.value.trim().toLowerCase()
  if (!q) return registrations.value
  return registrations.value.filter((r: OrgRegistration) => {
    const hay =
      `${r.registrant_first_name ?? ''} ${r.registrant_last_name ?? ''} ${r.email ?? ''} ${r.phone ?? ''} ${r.ticket_code ?? ''} ${r.branch_name ?? ''}`.toLowerCase()
    return hay.includes(q)
  })
})
const REG_COLUMNS: Array<{ label: string; value: (r: OrgRegistration) => string }> = [
  {
    label: 'Name',
    value: (r) => fullName(r.registrant_first_name, r.registrant_last_name),
  },
  { label: 'Ticket', value: (r) => r.ticket_code ?? '' },
  { label: 'Email', value: (r) => r.email ?? '' },
  { label: 'Phone', value: (r) => r.phone ?? '' },
  { label: 'Age group', value: (r) => r.age_group ?? '' },
  { label: 'Branch', value: (r) => r.branch_name ?? '' },
  { label: 'Status', value: (r) => r.registration_status },
  { label: 'Checked in', value: (r) => r.checked_in_at ?? '' },
]
function exportRegistrations(): void {
  downloadCsv(
    `organiser-registrations-${id.slice(0, 8)}-${todayIso()}.csv`,
    REG_COLUMNS.map((c) => c.label),
    filteredRegs.value.map((r: OrgRegistration) => REG_COLUMNS.map((c) => c.value(r))),
  )
}
async function toggleCheckIn(row: OrgRegistration): Promise<void> {
  regBusy.value = row.id
  regNotice.value = ''
  regError.value = ''
  try {
    const next = row.registration_status === 'attended' ? 'confirmed' : 'attended'
    await api.patch(`/api/organiser/events/${id}/registrations/${row.id}`, {
      registration_status: next,
    })
    regNotice.value =
      next === 'attended'
        ? `${fullName(row.registrant_first_name, row.registrant_last_name)} checked in.`
        : `Check-in undone for ${fullName(row.registrant_first_name, row.registrant_last_name)}.`
    await refresh()
  } catch (cause) {
    regError.value = cause instanceof Error ? cause.message : 'Could not update check-in'
  } finally {
    regBusy.value = null
  }
}

async function reprintBadge(row: OrgRegistration): Promise<void> {
  if (!canWrite('registration') || regBadgeBusy.value) return
  regBadgeBusy.value = row.id
  regNotice.value = ''
  regError.value = ''
  try {
    const result = await api.post<{
      data: { status: string }
      meta?: { duplicate?: boolean }
    }>(`/api/organiser/events/${id}/registrations/${row.id}/badge-reprint`, {
      reprint: true,
    })
    const name = fullName(row.registrant_first_name, row.registrant_last_name)
    regNotice.value = result.meta?.duplicate
      ? `${name}: badge already ${result.data.status} in the print queue.`
      : `${name}: badge queued for reprint.`
    await refresh()
  } catch (cause) {
    regError.value =
      cause instanceof Error ? cause.message : 'Could not reprint that badge'
  } finally {
    regBadgeBusy.value = null
  }
}
</script>

<template>
  <div>
    <div class="mb-3 flex items-center justify-between gap-2">
      <UButton
        to="/organiser"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-lucide-arrow-left"
        label="All my events"
      />
      <UButton
        size="sm"
        color="neutral"
        variant="outline"
        icon="i-lucide-refresh-cw"
        label="Refresh"
        :loading="pending"
        @click="refresh()"
      />
    </div>

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-12"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>
    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      title="Could not open this event"
      :description="error.message"
    />
    <template v-else-if="payload && event">
      <div class="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <h1 class="text-2xl font-semibold text-gray-900 dark:text-white">
            {{ event.title }}
          </h1>
          <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">
            <UIcon name="i-lucide-calendar" class="mr-1 inline size-3" />{{
              formatDateTime(event.start_at)
            }}
            <span v-if="event.end_at"> – {{ formatDateTime(event.end_at) }}</span>
            <span v-if="event.location"> · {{ event.location }}</span>
            <span v-if="event.branch_name"> · {{ event.branch_name }}</span>
          </p>
        </div>
        <div class="flex flex-wrap gap-1">
          <UBadge
            v-for="area in areas"
            :key="area"
            :color="readOnlyAreas.includes(area) ? 'neutral' : 'primary'"
            variant="subtle"
          >
            {{ areaLabel(area) }}
            <span v-if="readOnlyAreas.includes(area)"> · read only</span>
          </UBadge>
        </div>
      </div>

      <nav
        aria-label="Organiser event sections"
        class="mb-4 flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
      >
        <UButton
          v-for="t in tabs"
          :key="t.id"
          size="sm"
          :variant="activeTab === t.id ? 'soft' : 'ghost'"
          :color="activeTab === t.id ? 'primary' : 'neutral'"
          :label="t.label"
          @click="activeTab = t.id"
        />
      </nav>

      <!-- OVERVIEW / DETAILS -->
      <template v-if="activeTab === 'overview'">
        <UCard>
          <template #header
            ><h2 class="text-sm font-semibold">Programme overview</h2></template
          >
          <dl class="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt class="text-xs uppercase tracking-wide text-gray-500">Status</dt>
              <dd class="mt-0.5 capitalize">{{ event.status ?? '—' }}</dd>
            </div>
            <div>
              <dt class="text-xs uppercase tracking-wide text-gray-500">Type / mode</dt>
              <dd class="mt-0.5">
                {{ event.event_type ?? '—' }} · {{ event.event_mode ?? '—' }}
              </dd>
            </div>
            <div>
              <dt class="text-xs uppercase tracking-wide text-gray-500">Starts</dt>
              <dd class="mt-0.5">{{ formatDateTime(event.start_at) }}</dd>
            </div>
            <div>
              <dt class="text-xs uppercase tracking-wide text-gray-500">Ends</dt>
              <dd class="mt-0.5">{{ formatDateTime(event.end_at) }}</dd>
            </div>
            <div>
              <dt class="text-xs uppercase tracking-wide text-gray-500">Location</dt>
              <dd class="mt-0.5">{{ event.location || '—' }}</dd>
            </div>
            <div>
              <dt class="text-xs uppercase tracking-wide text-gray-500">Address</dt>
              <dd class="mt-0.5">{{ event.address || '—' }}</dd>
            </div>
            <div class="sm:col-span-2">
              <dt class="text-xs uppercase tracking-wide text-gray-500">Summary</dt>
              <dd class="mt-0.5 whitespace-pre-line">{{ event.summary || '—' }}</dd>
            </div>
          </dl>
          <p v-if="event.slug" class="mt-4 text-xs">
            <NuxtLink
              :to="`/p/${event.slug}`"
              target="_blank"
              rel="noopener"
              class="text-primary-600 hover:underline"
            >
              Open public page
            </NuxtLink>
          </p>
        </UCard>

        <UCard v-if="canWrite('details')" class="mt-4">
          <template #header>
            <h2 class="text-sm font-semibold">Edit programme details</h2>
          </template>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Title" class="sm:col-span-2">
              <UInput v-model="detailsForm.title" class="w-full" />
            </UFormField>
            <UFormField label="Starts">
              <UInput
                v-model="detailsForm.start_local"
                type="datetime-local"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Ends">
              <UInput
                v-model="detailsForm.end_local"
                type="datetime-local"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Location">
              <UInput v-model="detailsForm.location" class="w-full" />
            </UFormField>
            <UFormField label="Address">
              <UInput v-model="detailsForm.address" class="w-full" />
            </UFormField>
            <UFormField label="Summary" class="sm:col-span-2">
              <UInput v-model="detailsForm.summary" class="w-full" />
            </UFormField>
          </div>
          <div class="mt-4 flex items-center gap-2">
            <UButton
              icon="i-lucide-save"
              label="Save details"
              :loading="savingDetails"
              @click="saveDetails"
            />
            <span v-if="detailsMessage" class="text-sm text-green-700">{{
              detailsMessage
            }}</span>
          </div>
          <UAlert
            v-if="detailsError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not save"
            :description="detailsError"
          />
        </UCard>
        <UAlert
          v-else-if="canArea('details')"
          class="mt-4"
          color="info"
          variant="subtle"
          title="Read-only details"
          description="You can view the programme details, but your organiser access for this area is read-only. Ask the programme editor if you need to make changes."
        />
        <UAlert
          v-else
          class="mt-4"
          color="info"
          variant="subtle"
          title="Read-only overview"
          description="Programme details editing is not part of your organiser areas. Ask the programme editor to tick Programme details if you need it."
        />
      </template>

      <!-- FEEDBACK -->
      <template v-else-if="activeTab === 'feedback'">
        <FeedbackList :event-id="id" organiser :can-manage="true" />
      </template>

      <!-- SCHEDULE -->
      <template v-else-if="activeTab === 'schedule'">
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">Schedule & sessions</h2>
              <UButton
                v-if="canWrite('schedule')"
                size="sm"
                icon="i-lucide-plus"
                label="Add session"
                @click="openSessionModal"
              />
              <UBadge v-else-if="canArea('schedule')" color="neutral" variant="subtle">
                Read only
              </UBadge>
            </div>
          </template>
          <p v-if="!(payload.sessions ?? []).length" class="py-4 text-sm text-gray-500">
            No sessions scheduled for this programme yet.
          </p>
          <div v-else class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead>
                <tr class="text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-2 font-medium">Date</th>
                  <th class="px-2 py-2 font-medium">Session</th>
                  <th class="px-2 py-2 font-medium">Type</th>
                  <th class="px-2 py-2 font-medium">Time</th>
                  <th class="px-2 py-2 font-medium">Venue</th>
                  <th class="px-2 py-2 font-medium">Programme items</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr
                  v-for="(s, index) in payload.sessions ?? []"
                  :key="s.id"
                  :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
                >
                  <td class="px-2 py-2">{{ formatDay(s.session_date) }}</td>
                  <td class="px-2 py-2 font-medium">
                    {{ s.session_name || 'Untitled session' }}
                  </td>
                  <td class="px-2 py-2 capitalize">
                    {{ s.session_type.replace(/_/g, ' ') }}
                  </td>
                  <td class="px-2 py-2 text-xs">
                    {{ s.start_time || '—'
                    }}<span v-if="s.end_time"> – {{ s.end_time }}</span>
                  </td>
                  <td class="px-2 py-2">{{ s.venue || '—' }}</td>
                  <td class="px-2 py-2 text-xs">
                    <template v-if="(s.activities ?? []).length">
                      <span
                        v-for="a in s.activities ?? []"
                        :key="a.id"
                        class="mr-2 inline-block"
                      >
                        {{ a.title || a.activity_type }}
                        <span v-if="a.duration_minutes" class="text-gray-400">
                          ({{ a.duration_minutes }}m)
                        </span>
                      </span>
                    </template>
                    <span v-else class="text-gray-400">—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </template>

      <!-- ANNOUNCEMENTS -->
      <template v-else-if="activeTab === 'announcements'">
        <UCard v-if="canWrite('announcements')">
          <template #header>
            <h2 class="text-sm font-semibold">Live attendee announcements</h2>
            <p class="text-xs text-gray-500">
              Publish updates to Telegram attendees. Linked attendees get a Telegram
              message and see it instantly in the mini app.
            </p>
          </template>
          <div class="space-y-3">
            <div class="flex flex-wrap gap-1">
              <UButton
                v-for="quick in ANNOUNCEMENT_QUICK_MESSAGES"
                :key="quick"
                size="xs"
                color="neutral"
                variant="outline"
                :label="quick"
                @click="announcementForm.body = quick"
              />
            </div>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Title (optional)">
                <UInput
                  v-model="announcementForm.title"
                  class="w-full"
                  maxlength="160"
                  placeholder="e.g. Next session"
                />
              </UFormField>
              <UFormField label="Category">
                <USelect
                  v-model="announcementForm.category"
                  :items="ANNOUNCEMENT_CATEGORIES"
                  class="w-full"
                />
              </UFormField>
            </div>
            <UFormField label="Message" required>
              <UTextarea
                v-model="announcementForm.body"
                :rows="3"
                class="w-full"
                maxlength="1000"
                placeholder="Meal is ready — please come to the dining hall."
              />
            </UFormField>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <UCheckbox v-model="announcementForm.pinned" label="Pin to top" />
              <UButton
                icon="i-lucide-send"
                label="Publish announcement"
                :loading="announcementSaving"
                @click="publishAnnouncement"
              />
            </div>
            <p v-if="announcementMessage" class="text-sm text-green-700">
              {{ announcementMessage }}
            </p>
            <UAlert
              v-if="announcementError"
              color="error"
              variant="subtle"
              :description="announcementError"
            />
          </div>
        </UCard>
        <UAlert
          v-else-if="canArea('announcements')"
          class="mb-4"
          color="info"
          variant="subtle"
          title="Read-only announcements"
          description="You can view announcements for this programme, but your organiser access is read-only."
        />
        <UCard class="mt-4">
          <template #header>
            <h2 class="text-sm font-semibold">Published announcements</h2>
          </template>
          <p
            v-if="!(payload.announcements ?? []).length"
            class="py-4 text-sm text-gray-500"
          >
            No announcements published yet.
          </p>
          <ul v-else class="space-y-2">
            <li
              v-for="announcement in payload.announcements ?? []"
              :key="announcement.id"
              class="rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
            >
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div class="min-w-0">
                  <p class="font-semibold">
                    <span
                      v-if="announcement.pinned"
                      class="mr-1 text-primary-600"
                      aria-label="Pinned"
                      >📌</span
                    >
                    {{ announcement.title || 'Announcement' }}
                  </p>
                  <p class="mt-1 whitespace-pre-line text-gray-600 dark:text-gray-300">
                    {{ announcement.body }}
                  </p>
                  <p class="mt-1 text-xs text-gray-500">
                    {{ announcementCategoryLabel(announcement.category) }} ·
                    {{
                      formatDateTime(announcement.published_at ?? announcement.created_at)
                    }}
                  </p>
                </div>
                <UButton
                  v-if="canWrite('announcements')"
                  size="xs"
                  color="error"
                  variant="ghost"
                  label="Remove"
                  :loading="announcementBusyId === announcement.id"
                  @click="removeAnnouncement(announcement)"
                />
              </div>
            </li>
          </ul>
        </UCard>
      </template>

      <!-- SPEAKERS -->
      <template v-else-if="activeTab === 'speakers'">
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">Speakers</h2>
              <UButton
                v-if="canWrite('speakers')"
                size="sm"
                icon="i-lucide-plus"
                label="Add speaker"
                @click="openSpeakerModal"
              />
              <UBadge v-else-if="canArea('speakers')" color="neutral" variant="subtle">
                Read only
              </UBadge>
            </div>
          </template>
          <p v-if="!(payload.speakers ?? []).length" class="py-4 text-sm text-gray-500">
            No speakers booked yet.
          </p>
          <div v-else class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead>
                <tr class="text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-2 font-medium">Speaker</th>
                  <th class="px-2 py-2 font-medium">Status</th>
                  <th class="px-2 py-2 font-medium">Contact</th>
                  <th class="px-2 py-2 font-medium">Requests / bio</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr
                  v-for="(s, index) in payload.speakers ?? []"
                  :key="s.id"
                  :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
                >
                  <td class="px-2 py-2 font-medium">
                    {{ s.person_name || s.external_name || '—' }}
                  </td>
                  <td class="px-2 py-2 capitalize">{{ s.status }}</td>
                  <td class="px-2 py-2 text-xs">
                    {{ s.email || '—' }}<span v-if="s.phone"> · {{ s.phone }}</span>
                  </td>
                  <td class="px-2 py-2 text-xs">
                    {{ s.special_requests || s.bio || '—' }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
      </template>

      <!-- RESOURCES -->
      <template v-else-if="activeTab === 'resources'">
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">Resources</h2>
              <UButton
                v-if="canWrite('resources')"
                size="sm"
                icon="i-lucide-plus"
                label="Add resource"
                @click="openResourceModal"
              />
              <UBadge v-else-if="canArea('resources')" color="neutral" variant="subtle">
                Read only
              </UBadge>
            </div>
          </template>
          <p v-if="!(payload.resources ?? []).length" class="py-4 text-sm text-gray-500">
            No resources shared for this programme yet.
          </p>
          <div v-else class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead>
                <tr class="text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-2 font-medium">Title</th>
                  <th class="px-2 py-2 font-medium">Speaker</th>
                  <th class="px-2 py-2 font-medium">Kind</th>
                  <th class="px-2 py-2 font-medium">Status</th>
                  <th class="px-2 py-2 font-medium">Visibility</th>
                  <th class="px-2 py-2 font-medium">Link</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr
                  v-for="(r, index) in payload.resources ?? []"
                  :key="r.id"
                  :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
                >
                  <td class="px-2 py-2 font-medium">{{ r.title }}</td>
                  <td class="min-w-40 px-2 py-2 text-xs">
                    <span
                      v-if="editingResourceSpeakerId === r.id"
                      class="flex items-center gap-1"
                    >
                      <UInput
                        v-model="resourceSpeakerDraft"
                        size="xs"
                        maxlength="200"
                        placeholder="Speaker name"
                        aria-label="Speaker name"
                        class="w-36"
                        @keyup.enter="saveResourceSpeaker(r)"
                      />
                      <UButton
                        size="xs"
                        label="Save"
                        :loading="resourceBusyId === r.id"
                        @click="saveResourceSpeaker(r)"
                      />
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-x"
                        aria-label="Cancel speaker name edit"
                        @click="cancelResourceSpeakerEdit"
                      />
                    </span>
                    <button
                      v-else-if="canWrite('resources')"
                      type="button"
                      class="inline-flex max-w-44 items-center gap-1 truncate rounded-md px-1.5 py-0.5 text-left text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                      :title="`Change speaker name for ${r.title}`"
                      @click="startResourceSpeakerEdit(r)"
                    >
                      <span class="truncate">{{ r.speaker_name || 'Add name' }}</span>
                      <UIcon name="i-lucide-pencil" class="size-3 shrink-0" />
                    </button>
                    <span v-else>{{ r.speaker_name || '—' }}</span>
                  </td>
                  <td class="px-2 py-2">{{ r.kind }}</td>
                  <td class="px-2 py-2">
                    <USelect
                      v-if="canWrite('resources')"
                      :model-value="r.status ?? 'pending'"
                      :items="RESOURCE_STATUS_OPTIONS"
                      size="xs"
                      class="w-32"
                      :loading="resourceBusyId === r.id"
                      :aria-label="`Status for ${r.title}`"
                      @update:model-value="
                        (value: string | number) => updateResourceStatus(r, String(value))
                      "
                    />
                    <UBadge
                      v-else
                      :color="r.status === 'approved' ? 'success' : 'warning'"
                      variant="subtle"
                    >
                      {{ r.status }}
                    </UBadge>
                  </td>
                  <td class="px-2 py-2">
                    <USelect
                      v-if="
                        canWrite('resources') && (r.visibility ?? 'public') !== 'roles'
                      "
                      :model-value="r.visibility ?? 'public'"
                      :items="RESOURCE_VISIBILITY_OPTIONS"
                      size="xs"
                      class="w-36"
                      :loading="resourceBusyId === r.id"
                      :aria-label="`Visibility for ${r.title}`"
                      @update:model-value="
                        (value: string | number) =>
                          updateResourceVisibility(r, String(value))
                      "
                    />
                    <span v-else>{{ r.visibility ?? '—' }}</span>
                  </td>
                  <td class="px-2 py-2 text-xs">
                    <a
                      v-if="r.url"
                      :href="r.url"
                      target="_blank"
                      rel="noopener"
                      class="text-primary-600 hover:underline"
                    >
                      Open link
                    </a>
                    <span v-else class="text-gray-400">—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <UAlert
            v-if="resourceActionError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not update resource"
            :description="resourceActionError"
          />
          <p v-if="resourceActionMessage" class="mt-3 text-xs text-green-700">
            {{ resourceActionMessage }}
          </p>
          <p v-if="canWrite('resources')" class="mt-2 text-xs text-gray-500">
            New resources start pending. Change visibility or status here; approved public
            resources appear on the public event page.
          </p>
        </UCard>
      </template>

      <!-- BUDGET / FINANCE -->
      <template v-else-if="activeTab === 'drive'">
        <EventDrivePanel :event-id="id" />
      </template>

      <template v-else-if="activeTab === 'budget'">
        <div v-if="finance">
          <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <UCard>
              <p class="text-xs uppercase tracking-wide text-gray-500">Total budget</p>
              <p class="mt-1 text-xl font-bold tabular-nums">
                {{ formatMoney(budgetTotal, event.currency) }}
              </p>
            </UCard>
            <UCard>
              <p class="text-xs uppercase tracking-wide text-gray-500">Gross spent</p>
              <p class="mt-1 text-xl font-bold tabular-nums">
                {{ formatMoney(expenseTotal, event.currency) }}
              </p>
            </UCard>
            <UCard>
              <p class="text-xs uppercase tracking-wide text-gray-500">Income received</p>
              <p class="mt-1 text-xl font-bold tabular-nums">
                {{ formatMoney(incomeTotal, event.currency) }}
              </p>
            </UCard>
            <UCard>
              <p class="text-xs uppercase tracking-wide text-gray-500">
                Balance (income − gross spent)
              </p>
              <p class="mt-1 text-xl font-bold tabular-nums">
                {{ formatMoney(incomeTotal - expenseTotal, event.currency) }}
              </p>
            </UCard>
          </div>

          <UCard v-if="canWrite('budget')" class="mt-4">
            <template #header>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="text-sm font-semibold">Record money</h2>
                <div class="flex gap-2">
                  <UButton
                    size="sm"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-plus"
                    label="Record expense"
                    @click="openExpenseModal"
                  />
                  <UButton
                    size="sm"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-plus"
                    label="Record budget"
                    @click="openBudgetModal"
                  />
                  <UButton
                    size="sm"
                    icon="i-lucide-plus"
                    label="Record income"
                    @click="openIncomeModal"
                  />
                </div>
              </div>
            </template>
            <p class="text-xs text-gray-500">
              Please keep receipts and record every amount promptly so the finance team
              can reconcile the programme books.
            </p>
          </UCard>
          <UAlert
            v-else-if="canArea('budget')"
            class="mt-4"
            color="info"
            variant="subtle"
            title="Read-only budget"
            description="You can view the budget, spending and income for this programme, but recording money is not allowed with read-only access."
          />

          <div class="mt-4 grid gap-4 xl:grid-cols-2">
            <UCard>
              <template #header>
                <div class="flex items-center justify-between gap-2">
                  <h3 class="text-sm font-semibold">Budget lines</h3>
                  <UButton
                    v-if="canWrite('budget')"
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-plus"
                    label="Add budget line"
                    @click="openBudgetModal"
                  />
                </div>
              </template>
              <p v-if="budgetError" class="pb-2 text-xs text-red-600 dark:text-red-400">
                {{ budgetError }}
              </p>
              <p v-if="finance.budgets.length === 0" class="py-3 text-sm text-gray-500">
                No budget lines yet.
              </p>
              <div v-else class="overflow-x-auto">
                <table v-table-standard class="min-w-full text-left text-sm">
                  <thead>
                    <tr class="text-xs uppercase tracking-wide text-gray-500">
                      <th class="px-2 py-1 font-medium">Category</th>
                      <th class="px-2 py-1 font-medium">Notes</th>
                      <th class="px-2 py-1 text-right font-medium">Amount</th>
                      <th v-if="canWrite('budget')" class="px-2 py-1 font-medium">
                        <span class="sr-only">Edit</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                    <tr v-for="b in finance.budgets" :key="b.id">
                      <td class="px-2 py-1.5">{{ b.category_key }}</td>
                      <td class="px-2 py-1.5 text-xs text-gray-500">
                        {{ b.notes || '—' }}
                      </td>
                      <td class="px-2 py-1.5 text-right tabular-nums">
                        {{ formatMoney(b.amount, event.currency) }}
                      </td>
                      <td v-if="canWrite('budget')" class="px-2 py-1.5 text-right">
                        <div class="flex justify-end gap-1">
                          <UButton
                            size="xs"
                            color="neutral"
                            variant="ghost"
                            icon="i-lucide-pencil"
                            title="Edit budget line"
                            :aria-label="`Edit budget line for ${b.category_key}`"
                            @click="openBudgetEdit(b)"
                          />
                          <UButton
                            size="xs"
                            color="neutral"
                            variant="ghost"
                            icon="i-lucide-trash-2"
                            :loading="budgetDeleting === b.id"
                            :aria-label="`Remove budget line for ${b.category_key}`"
                            @click="removeBudgetLine(b)"
                          />
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </UCard>
            <UCard>
              <template #header><h3 class="text-sm font-semibold">Income</h3></template>
              <p v-if="finance.income.length === 0" class="py-3 text-sm text-gray-500">
                No income recorded yet.
              </p>
              <p
                v-if="incomeError && !showIncomeModal && !showIncomeEditModal"
                class="pb-2 text-xs text-red-600 dark:text-red-400"
              >
                {{ incomeError }}
              </p>
              <div v-if="finance.income.length > 0" class="overflow-x-auto">
                <table v-table-standard class="min-w-full text-left text-sm">
                  <thead>
                    <tr class="text-xs uppercase tracking-wide text-gray-500">
                      <th class="px-2 py-1 font-medium">Date</th>
                      <th class="px-2 py-1 font-medium">Source</th>
                      <th class="px-2 py-1 font-medium">Transaction by</th>
                      <th class="px-2 py-1 font-medium">Receipt</th>
                      <th class="px-2 py-1 text-right font-medium">Amount</th>
                      <th v-if="canWrite('budget')" class="px-2 py-1 font-medium">
                        <span class="sr-only">Edit</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                    <tr v-for="row in finance.income" :key="row.id">
                      <td class="px-2 py-1.5">{{ formatDay(row.received_on) }}</td>
                      <td class="px-2 py-1.5 capitalize">
                        {{ row.source.replace(/_/g, ' ') }}
                        <span v-if="row.source_other_label">
                          — {{ row.source_other_label }}</span
                        >
                      </td>
                      <td class="px-2 py-1.5 text-xs">
                        {{ row.transaction_by_name || row.recorded_by_name || '—' }}
                      </td>
                      <td class="px-2 py-1.5">
                        <div class="flex flex-col items-start gap-1">
                          <UButton
                            v-if="row.receipt"
                            size="xs"
                            color="neutral"
                            variant="ghost"
                            icon="i-lucide-receipt"
                            label="View"
                            :to="`/api/organiser/events/${id}/expenses/receipt?file=${row.receipt}`"
                            target="_blank"
                            rel="noopener"
                          />
                          <label
                            v-if="canWrite('budget')"
                            class="cursor-pointer text-xs text-primary hover:underline"
                          >
                            {{ row.receipt ? 'Replace receipt' : 'Attach receipt' }}
                            <input
                              type="file"
                              accept=".pdf,.jpg,.jpeg,.png,.webp"
                              class="hidden"
                              @change="replaceIncomeReceipt(row, $event)"
                            />
                          </label>
                        </div>
                      </td>
                      <td class="px-2 py-1.5 text-right tabular-nums">
                        {{ formatMoney(row.amount, row.currency) }}
                      </td>
                      <td v-if="canWrite('budget')" class="px-2 py-1.5 text-right">
                        <div class="flex justify-end gap-1">
                          <UButton
                            size="xs"
                            color="neutral"
                            variant="ghost"
                            icon="i-lucide-pencil"
                            title="Edit income"
                            :aria-label="`Edit income from ${row.source}`"
                            @click="openIncomeEdit(row)"
                          />
                          <UButton
                            size="xs"
                            color="error"
                            variant="ghost"
                            icon="i-lucide-trash-2"
                            title="Void income"
                            :aria-label="`Void income from ${row.source}`"
                            @click="openIncomeVoid(row)"
                          />
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </UCard>
          </div>

          <UCard class="mt-4">
            <template #header><h3 class="text-sm font-semibold">Expenses</h3></template>
            <p v-if="finance.expenses.length === 0" class="py-3 text-sm text-gray-500">
              No expenses recorded yet.
            </p>
            <div v-else class="overflow-x-auto">
              <table v-table-standard class="min-w-full text-left text-sm">
                <thead>
                  <tr class="text-xs uppercase tracking-wide text-gray-500">
                    <th class="px-2 py-1 font-medium">Date</th>
                    <th class="px-2 py-1 font-medium">Category</th>
                    <th class="px-2 py-1 font-medium">Funded by</th>
                    <th class="px-2 py-1 font-medium">Transaction by</th>
                    <th class="px-2 py-1 font-medium">Notes</th>
                    <th class="px-2 py-1 font-medium">Receipt</th>
                    <th class="px-2 py-1 text-right font-medium">Amount</th>
                    <th v-if="canWrite('budget')" class="px-2 py-1 font-medium">
                      <span class="sr-only">Edit</span>
                    </th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                  <tr v-for="row in finance.expenses" :key="row.id">
                    <td class="px-2 py-1.5">{{ formatDay(row.spent_on) }}</td>
                    <td class="px-2 py-1.5 capitalize">
                      {{ row.category.replace(/_/g, ' ') }}
                      <span v-if="row.category_other_label">
                        — {{ row.category_other_label }}</span
                      >
                    </td>
                    <td class="px-2 py-1.5 text-xs">{{ expenseFundingLabel(row) }}</td>
                    <td class="px-2 py-1.5 text-xs">
                      {{ row.transaction_by_name || row.recorded_by_name || '—' }}
                    </td>
                    <td class="px-2 py-1.5 text-xs">{{ row.notes ?? '—' }}</td>
                    <td class="px-2 py-1.5">
                      <UButton
                        v-if="row.receipt"
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-receipt"
                        label="View"
                        :to="`/api/organiser/events/${id}/expenses/receipt?file=${row.receipt}`"
                        target="_blank"
                        rel="noopener"
                      />
                      <span v-else class="text-xs text-gray-400">—</span>
                    </td>
                    <td class="px-2 py-1.5 text-right tabular-nums">
                      {{ formatMoney(row.amount, row.currency) }}
                    </td>
                    <td v-if="canWrite('budget')" class="px-2 py-1.5 text-right">
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-pencil"
                        title="Edit expense"
                        :aria-label="`Edit expense group and person for ${row.category}`"
                        @click="openExpenseEdit(row)"
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UCard>
        </div>
      </template>

      <!-- REGISTRATIONS -->
      <template v-else-if="activeTab === 'registration'">
        <UCard>
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">
                Registrations ({{ filteredRegs.length }})
              </h2>
              <div class="flex flex-wrap items-center gap-2">
                <UInput
                  v-model="regSearch"
                  icon="i-lucide-search"
                  placeholder="Search name, ticket, phone…"
                  aria-label="Search registrations"
                  class="w-56"
                />
                <UButton
                  size="sm"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-download"
                  label="Export CSV"
                  @click="exportRegistrations"
                />
              </div>
            </div>
          </template>
          <UAlert
            v-if="canArea('registration') && !canWrite('registration')"
            class="mb-3"
            color="info"
            variant="subtle"
            title="Read-only registrations"
            description="You can view, search and export registrations, but checking people in is not allowed with read-only access."
          />
          <UAlert
            v-if="regNotice"
            class="mb-3"
            color="success"
            variant="subtle"
            title="Done"
            :description="regNotice"
          />
          <UAlert
            v-if="regError"
            class="mb-3"
            color="error"
            variant="subtle"
            title="Could not update"
            :description="regError"
          />
          <p v-if="filteredRegs.length === 0" class="py-4 text-sm text-gray-500">
            No registrations match.
          </p>
          <div v-else class="overflow-x-auto">
            <table v-table-standard class="min-w-full text-left text-sm">
              <thead>
                <tr class="text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-2 font-medium">Name</th>
                  <th class="px-2 py-2 font-medium">Ticket</th>
                  <th class="px-2 py-2 font-medium">Contact</th>
                  <th class="px-2 py-2 font-medium">Age group</th>
                  <th class="px-2 py-2 font-medium">Branch</th>
                  <th class="px-2 py-2 font-medium">Status</th>
                  <th v-if="canWrite('registration')" class="px-2 py-2 font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                <tr
                  v-for="(r, index) in filteredRegs"
                  :key="r.id"
                  :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
                >
                  <td class="px-2 py-2 font-medium">
                    {{ fullName(r.registrant_first_name, r.registrant_last_name) }}
                  </td>
                  <td class="px-2 py-2 font-mono text-xs">{{ r.ticket_code ?? '—' }}</td>
                  <td class="px-2 py-2 text-xs">
                    {{ r.email || '—' }}<span v-if="r.phone"> · {{ r.phone }}</span>
                  </td>
                  <td class="px-2 py-2">{{ r.age_group ?? '—' }}</td>
                  <td class="px-2 py-2">{{ r.branch_name ?? '—' }}</td>
                  <td class="px-2 py-2">
                    <UBadge
                      :color="
                        r.registration_status === 'attended'
                          ? 'success'
                          : r.registration_status === 'cancelled'
                            ? 'error'
                            : 'neutral'
                      "
                      variant="subtle"
                    >
                      {{ r.registration_status.replace(/_/g, ' ') }}
                    </UBadge>
                  </td>
                  <td v-if="canWrite('registration')" class="px-2 py-2">
                    <div class="flex flex-wrap items-center gap-1.5">
                      <UButton
                        size="xs"
                        :color="
                          r.registration_status === 'attended' ? 'neutral' : 'primary'
                        "
                        variant="outline"
                        :icon="
                          r.registration_status === 'attended'
                            ? 'i-lucide-undo-2'
                            : 'i-lucide-check'
                        "
                        :label="
                          r.registration_status === 'attended'
                            ? 'Undo check-in'
                            : 'Check in'
                        "
                        :loading="regBusy === r.id"
                        @click="toggleCheckIn(r)"
                      />
                      <UButton
                        v-if="r.registration_status === 'attended'"
                        size="xs"
                        color="neutral"
                        variant="outline"
                        icon="i-lucide-printer"
                        label="Reprint badge"
                        :loading="regBadgeBusy === r.id"
                        @click="reprintBadge(r)"
                      />
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </UCard>
        <EventAccommodationPanel
          v-if="
            canWrite('registration') &&
            event?.is_residential &&
            event.event_mode !== 'virtual'
          "
          class="mt-4"
        />
      </template>

      <!-- SESSION MODAL -->
      <UModal v-model:open="showSessionModal" title="Add session" :dismissible="false">
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Session name" class="sm:col-span-2">
              <UInput v-model="sessionForm.session_name" class="w-full" />
            </UFormField>
            <UFormField label="Date">
              <UInput v-model="sessionForm.session_date" type="date" class="w-full" />
            </UFormField>
            <UFormField label="Type">
              <USelect
                v-model="sessionForm.session_type"
                :items="SESSION_TYPE_OPTIONS"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Start time">
              <UInput v-model="sessionForm.start_time" type="time" class="w-full" />
            </UFormField>
            <UFormField label="End time">
              <UInput v-model="sessionForm.end_time" type="time" class="w-full" />
            </UFormField>
            <UFormField label="Venue" class="sm:col-span-2">
              <UInput v-model="sessionForm.venue" class="w-full" />
            </UFormField>
            <UFormField label="Summary" class="sm:col-span-2">
              <UInput v-model="sessionForm.summary" class="w-full" />
            </UFormField>
          </div>
          <UAlert
            v-if="sessionError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not add session"
            :description="sessionError"
          />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showSessionModal = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save session"
              :loading="sessionSaving"
              @click="saveSession"
            />
          </div>
        </template>
      </UModal>

      <!-- SPEAKER MODAL -->
      <UModal v-model:open="showSpeakerModal" title="Add speaker" :dismissible="false">
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Speaker name" class="sm:col-span-2">
              <UInput v-model="speakerForm.external_name" class="w-full" />
            </UFormField>
            <UFormField label="Email">
              <UInput v-model="speakerForm.email" type="email" class="w-full" />
            </UFormField>
            <UFormField label="Phone">
              <UInput v-model="speakerForm.phone" class="w-full" />
            </UFormField>
            <UFormField label="Status">
              <USelect
                v-model="speakerForm.status"
                :items="[
                  { label: 'Pending', value: 'pending' },
                  { label: 'Confirmed', value: 'confirmed' },
                  { label: 'Declined', value: 'declined' },
                ]"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Bio / requests" class="sm:col-span-2">
              <UInput v-model="speakerForm.bio" class="w-full" />
            </UFormField>
          </div>
          <UAlert
            v-if="speakerError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not add speaker"
            :description="speakerError"
          />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showSpeakerModal = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save speaker"
              :loading="speakerSaving"
              @click="saveSpeaker"
            />
          </div>
        </template>
      </UModal>

      <!-- RESOURCE MODAL -->
      <UModal v-model:open="showResourceModal" title="Add resource" :dismissible="false">
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Title" class="sm:col-span-2">
              <UInput v-model="resourceForm.title" class="w-full" />
            </UFormField>
            <UFormField label="Link URL" class="sm:col-span-2">
              <UInput v-model="resourceForm.url" placeholder="https://…" class="w-full" />
            </UFormField>
            <UFormField label="Kind">
              <USelect
                v-model="resourceForm.kind"
                :items="RESOURCE_KIND_OPTIONS"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Visibility">
              <USelect
                v-model="resourceForm.visibility"
                :items="[
                  { label: 'Public', value: 'public' },
                  { label: 'Staff', value: 'staff' },
                  { label: 'Managers', value: 'managers' },
                ]"
                class="w-full"
              />
            </UFormField>
          </div>
          <UAlert
            v-if="resourceError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not add resource"
            :description="resourceError"
          />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showResourceModal = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save resource"
              :loading="resourceSaving"
              @click="saveResource"
            />
          </div>
        </template>
      </UModal>

      <!-- EXPENSE MODAL -->
      <UModal v-model:open="showExpenseModal" title="Record expense" :dismissible="false">
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Category">
              <USelect
                v-model="expenseForm.category"
                :items="categoryOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField v-if="expenseForm.category === 'other'" label="Describe category">
              <UInput v-model="expenseForm.category_other_label" class="w-full" />
            </UFormField>
            <UFormField label="Funded by">
              <USelect
                v-model="expenseForm.funding_source"
                :items="sourceOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Amount">
              <UInput
                v-model="expenseForm.amount"
                inputmode="decimal"
                placeholder="0.00"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Currency">
              <USelect
                v-model="expenseForm.currency"
                :items="currencyOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Spent on">
              <UInput v-model="expenseForm.spent_on" type="date" class="w-full" />
            </UFormField>
            <UFormField
              label="Transaction by (person)"
              hint="Leave blank to use your signed-in name."
              class="sm:col-span-2"
            >
              <UInput
                v-model="expenseForm.transaction_by_name"
                placeholder="Who paid / did this transaction?"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Receipt (optional)" class="sm:col-span-2">
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                class="w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
                aria-label="Attach receipt"
                @change="pickExpenseReceipt"
              />
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                PDF, JPG, PNG or WebP, up to 10 MB.
              </p>
              <p
                v-if="expenseReceiptName"
                class="mt-1 flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300"
              >
                Attached: {{ expenseReceiptName }}
                <button
                  type="button"
                  class="text-red-600 hover:underline"
                  @click="clearExpenseReceipt"
                >
                  Remove
                </button>
              </p>
            </UFormField>
            <UFormField label="Notes" class="sm:col-span-2">
              <UInput v-model="expenseForm.notes" class="w-full" />
            </UFormField>
          </div>
          <UAlert
            v-if="expenseError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not record expense"
            :description="expenseError"
          />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showExpenseModal = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save expense"
              :loading="expenseSaving"
              @click="saveExpense"
            />
          </div>
        </template>
      </UModal>

      <!-- EDIT EXPENSE GROUP / PERSON MODAL -->
      <UModal
        v-model:open="showExpenseEditModal"
        title="Edit expense group"
        description="Correct any detail on this expense — group, amount, funding source, date, person, notes or receipt."
        :dismissible="false"
      >
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Expense group (category)">
              <USelect
                v-model="expenseEditForm.category"
                :items="categoryOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField
              v-if="expenseEditForm.category === 'other'"
              label="Describe category"
            >
              <UInput v-model="expenseEditForm.category_other_label" class="w-full" />
            </UFormField>
            <UFormField label="Amount">
              <UInput
                v-model="expenseEditForm.amount"
                inputmode="decimal"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Currency">
              <USelect
                v-model="expenseEditForm.currency"
                :items="currencyOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Funded by">
              <USelect
                v-model="expenseEditForm.funding_source"
                :items="sourceOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Spent on">
              <UInput v-model="expenseEditForm.spent_on" type="date" class="w-full" />
            </UFormField>
            <UFormField label="Transaction by (person)" class="sm:col-span-2">
              <UInput
                v-model="expenseEditForm.transaction_by_name"
                placeholder="Who paid / did this transaction?"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Notes" class="sm:col-span-2">
              <UInput v-model="expenseEditForm.notes" class="w-full" />
            </UFormField>
            <UFormField label="Replace receipt (optional)" class="sm:col-span-2">
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                class="w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
                aria-label="Replace receipt"
                @change="pickExpenseEditReceipt"
              />
              <p
                v-if="expenseEditReceiptName"
                class="mt-1 text-xs text-gray-600 dark:text-gray-300"
              >
                Attached: {{ expenseEditReceiptName }}
              </p>
            </UFormField>
          </div>
          <UAlert
            v-if="expenseEditError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not update expense"
            :description="expenseEditError"
          />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showExpenseEditModal = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save changes"
              :loading="expenseEditSaving"
              @click="saveExpenseEdit"
            />
          </div>
        </template>
      </UModal>

      <!-- INCOME MODAL -->
      <UModal
        v-model:open="showIncomeModal"
        title="Record income"
        :ui="{ content: 'max-w-2xl' }"
        :dismissible="false"
      >
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Source">
              <USelect
                v-model="incomeForm.source"
                :items="sourceOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField v-if="incomeForm.source === 'other'" label="Describe source">
              <UInput v-model="incomeForm.source_other_label" class="w-full" />
            </UFormField>
            <UFormField label="Amount">
              <UInput
                v-model="incomeForm.amount"
                inputmode="decimal"
                placeholder="0.00"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Currency">
              <USelect
                v-model="incomeForm.currency"
                :items="currencyOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Received on">
              <UInput v-model="incomeForm.received_on" type="date" class="w-full" />
            </UFormField>
            <UFormField
              label="Transaction by (person)"
              hint="Leave blank to use your signed-in name."
              class="sm:col-span-2"
            >
              <UInput
                v-model="incomeForm.transaction_by_name"
                placeholder="Who received this money?"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Reference">
              <UInput v-model="incomeForm.reference" class="w-full" />
            </UFormField>
            <UFormField label="Notes" class="sm:col-span-2">
              <UInput v-model="incomeForm.notes" class="w-full" />
            </UFormField>
            <UFormField label="Receipt (optional)" class="sm:col-span-2">
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                class="w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
                aria-label="Attach income receipt"
                @change="pickIncomeReceipt"
              />
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                PDF, JPG, PNG or WebP, up to 10 MB.
              </p>
              <p
                v-if="incomeReceiptName"
                class="mt-1 flex items-center gap-2 text-xs text-gray-600 dark:text-gray-300"
              >
                Attached: {{ incomeReceiptName }}
                <button
                  type="button"
                  class="text-red-600 hover:underline"
                  @click="clearIncomeReceipt"
                >
                  Remove
                </button>
              </p>
            </UFormField>
          </div>
          <UAlert
            v-if="incomeError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not record income"
            :description="incomeError"
          />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showIncomeModal = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save income"
              :loading="incomeSaving"
              @click="saveIncome"
            />
          </div>
        </template>
      </UModal>

      <!-- EDIT INCOME MODAL -->
      <UModal
        v-model:open="showIncomeEditModal"
        title="Edit income"
        description="Correct any detail on this income receipt."
        :dismissible="false"
      >
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Source">
              <USelect
                v-model="incomeEditForm.source"
                :items="sourceOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField v-if="incomeEditForm.source === 'other'" label="Describe source">
              <UInput v-model="incomeEditForm.source_other_label" class="w-full" />
            </UFormField>
            <UFormField label="Amount">
              <UInput
                v-model="incomeEditForm.amount"
                inputmode="decimal"
                placeholder="0.00"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Currency">
              <USelect
                v-model="incomeEditForm.currency"
                :items="currencyOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Received on">
              <UInput v-model="incomeEditForm.received_on" type="date" class="w-full" />
            </UFormField>
            <UFormField label="Reference">
              <UInput v-model="incomeEditForm.reference" class="w-full" />
            </UFormField>
            <UFormField label="Transaction by (person)" class="sm:col-span-2">
              <UInput v-model="incomeEditForm.transaction_by_name" class="w-full" />
            </UFormField>
            <UFormField label="Notes" class="sm:col-span-2">
              <UInput v-model="incomeEditForm.notes" class="w-full" />
            </UFormField>
            <UFormField label="Replace receipt (optional)" class="sm:col-span-2">
              <input
                type="file"
                accept=".pdf,.jpg,.jpeg,.png,.webp"
                class="w-full text-sm text-gray-500 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-gray-700 dark:file:bg-gray-800 dark:file:text-gray-200"
                aria-label="Replace income receipt"
                @change="pickIncomeEditReceipt"
              />
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">
                PDF, JPG, PNG or WebP, up to 10 MB.
              </p>
              <p
                v-if="incomeEditReceiptName"
                class="mt-1 text-xs text-gray-600 dark:text-gray-300"
              >
                Attached: {{ incomeEditReceiptName }}
              </p>
            </UFormField>
          </div>
          <UAlert
            v-if="incomeEditError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not update income"
            :description="incomeEditError"
          />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showIncomeEditModal = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save income"
              :loading="incomeEditSaving"
              @click="saveIncomeEdit"
            />
          </div>
        </template>
      </UModal>

      <!-- VOID INCOME MODAL -->
      <UModal
        v-model:open="showIncomeVoidModal"
        title="Void income"
        description="This removes the income from balances, lists and reports, but keeps an audit record of who voided it, when and why."
        :dismissible="false"
      >
        <template #body>
          <p v-if="voidingIncome" class="text-sm text-gray-600 dark:text-gray-300">
            Voiding
            <strong>{{ voidingIncome.source.replace(/_/g, ' ') }}</strong> —
            {{ formatMoney(voidingIncome.amount, voidingIncome.currency) }} on
            {{ formatDay(voidingIncome.received_on) }}.
          </p>
          <UFormField label="Reason for voiding" required class="mt-3">
            <UTextarea
              v-model="incomeVoidReason"
              class="w-full"
              :rows="3"
              placeholder="e.g. Duplicate entry"
            />
          </UFormField>
          <UAlert
            v-if="incomeVoidError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not void income"
            :description="incomeVoidError"
          />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showIncomeVoidModal = false"
            />
            <UButton
              color="error"
              icon="i-lucide-trash-2"
              label="Void income"
              :loading="incomeVoidSaving"
              @click="saveIncomeVoid"
            />
          </div>
        </template>
      </UModal>

      <!-- BUDGET MODAL -->
      <UModal
        v-model:open="showBudgetModal"
        :title="editingBudget ? 'Edit budget line' : 'Record budget line'"
        :dismissible="false"
      >
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Category">
              <USelect
                v-model="budgetForm.category_key"
                :items="categoryOptions"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Planned amount">
              <UInput
                v-model="budgetForm.amount"
                inputmode="decimal"
                placeholder="0.00"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Notes" class="sm:col-span-2">
              <UInput v-model="budgetForm.notes" class="w-full" />
            </UFormField>
          </div>
          <UAlert
            v-if="budgetError"
            class="mt-3"
            color="error"
            variant="subtle"
            title="Could not save budget line"
            :description="budgetError"
          />
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showBudgetModal = false"
            />
            <UButton
              icon="i-lucide-save"
              :label="editingBudget ? 'Save budget line' : 'Record budget'"
              :loading="budgetSaving"
              @click="saveBudget"
            />
          </div>
        </template>
      </UModal>
    </template>
  </div>
</template>
