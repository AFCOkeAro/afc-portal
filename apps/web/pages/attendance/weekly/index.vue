<script setup lang="ts">
import {
  ATTENDANCE_COST_BREAKDOWN_KEYS,
  ATTENDANCE_COST_BREAKDOWN_LABELS,
  ATTENDANCE_RETREAT_RALLY_BREAKDOWN_ROWS,
  ATTENDANCE_RETREAT_RALLY_PROGRAMS,
  ATTENDANCE_SPECIAL_BREAKDOWN_ROWS,
  ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS,
  ATTENDANCE_SPECIAL_PROGRAMS,
  ATTENDANCE_SPECIAL_PROGRAM_LABELS,
  ATTENDANCE_SERVICE_ROW_DEFS,
  CONFERENCE_ATTENDANCE_STATUSES,
  CONFERENCE_ATTENDANCE_STATUS_LABELS,
  DEFAULT_PRAYER_ROOM_TIMES,
  formatFriendlyDate,
  isSundayDateKey,
  lagosTodayKey,
  lastSundayKey,
  lastWednesdayKey,
  prayerRoomRowDefs,
  resolvePrayerRoomTimes,
  specialProgrammeDateError,
} from '@afc/shared'

definePageMeta({ layout: 'public' })

const api = useApi()
const route = useRoute()
const auth = useAuth()
const embedded = computed(() => route.query.embedded === '1')
const pastOnly = computed(() => route.query.past === '1')
const lockedKind = computed(() => route.query.locked === '1')
const showHistory = computed(() => pastOnly.value)
const editingHistory = ref(false)
const showBlessings = computed(
  () =>
    kind.value === 'sunday' ||
    kind.value === 'special' ||
    kind.value === 'conference_centre',
)
const RETREAT_RALLY_KEYS = [...ATTENDANCE_RETREAT_RALLY_PROGRAMS] as readonly string[]
function isRetreatRallyProgramme(value: string): boolean {
  return RETREAT_RALLY_KEYS.includes(value)
}
const activeRecordTab = computed(() =>
  pastOnly.value
    ? 'past'
    : kind.value === 'bible_study'
      ? 'bible_study'
      : kind.value === 'special'
        ? isRetreatRallyProgramme(specialProgram.value)
          ? 'retreats_rally'
          : 'special_programs'
        : kind.value === 'conference_centre'
          ? 'teachers_conference'
          : 'worship',
)
const recordNavItems = computed(() => {
  const branchParam = branchId.value ? `&branch=${branchId.value}` : ''
  return [
    {
      id: 'worship',
      label: 'Worship',
      icon: 'i-lucide-church',
      to: `/attendance/weekly?kind=sunday&capture=1&locked=1${branchParam}`,
    },
    {
      id: 'bible_study',
      label: 'Bible Study',
      icon: 'i-lucide-book-open',
      to: `/attendance/weekly?kind=bible_study&capture=1&locked=1${branchParam}`,
    },
    {
      id: 'teachers_conference',
      label: 'Teachers Conference',
      icon: 'i-lucide-graduation-cap',
      to: `/sunday-school/teachers-conference${branchId.value ? `?branch=${branchId.value}` : ''}`,
    },
    {
      id: 'retreats_rally',
      label: 'Retreats & Rally',
      icon: 'i-lucide-tent',
      to: `/attendance/weekly?kind=special&special_program=easter_retreat&capture=1&locked=1${branchParam}`,
    },
    {
      id: 'special_programs',
      label: 'Special Programs',
      icon: 'i-lucide-calendar-heart',
      to: `/attendance/weekly?kind=special&special_program=wedding&capture=1&locked=1${branchParam}`,
    },
    {
      id: 'past',
      label: 'Past attendance',
      icon: 'i-lucide-history',
      to: `/attendance/weekly?past=1&locked=1${branchParam}`,
    },
  ]
})
const embeddedBodyClass = 'attendance-weekly-embedded'
watch(
  embedded,
  (value: boolean) => {
    if (typeof document === 'undefined') return
    document.body.classList.toggle(embeddedBodyClass, value)
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  if (typeof document !== 'undefined') {
    document.body.classList.remove(embeddedBodyClass)
  }
})
const canDeleteAttendance = computed(() => {
  const user = auth.user.value
  if (!user) return false
  const roles = [user.staffRole, ...(user.staffRoles ?? [])].map(String)
  return roles.includes('super_admin')
})
const canApproveAttendance = computed(() => {
  const user = auth.user.value
  if (!user) return false
  const roles = [user.staffRole, ...(user.staffRoles ?? [])].map(String)
  return roles.some((role: string) =>
    ['super_admin', 'area_admin', 'branch_admin', 'zone_admin'].includes(role),
  )
})
const canMarkSundayAllBranches = computed(() => {
  const user = auth.user.value
  if (!user) return false
  const roles = [user.staffRole, ...(user.staffRoles ?? [])].map(String)
  return roles.some((role: string) => ['super_admin', 'area_admin'].includes(role))
})
const markingSundayAllBranches = ref(false)
const markSundayAllError = ref('')
const markSundayAllMessage = ref('')
async function markSundayNotHeldForAllBranches(): Promise<void> {
  markSundayAllError.value = ''
  markSundayAllMessage.value = ''
  if (!serviceDate.value) return
  if (
    typeof window !== 'undefined' &&
    !window.confirm(
      `Mark Sunday ${formatSheetDate(serviceDate.value)} as not held for all branches? This creates or updates every branch's Sunday sheet for that date and zeroes any counts on it.`,
    )
  )
    return
  markingSundayAllBranches.value = true
  try {
    const res = await api.post<{
      data: {
        service_date: string
        branches: number
        sheets_created: number
        sheets_updated: number
      }
    }>('/api/attendance/sheets/not-held-all', {
      service_date: serviceDate.value,
    })
    markSundayAllMessage.value = `Marked Sunday ${formatSheetDate(res.data.service_date)} as not held for ${res.data.branches} branch${res.data.branches === 1 ? '' : 'es'}.`
    await Promise.all([loadSheet(), loadHistory()])
  } catch (cause) {
    markSundayAllError.value =
      cause instanceof Error
        ? cause.message
        : 'Could not mark this Sunday not held for all branches.'
  } finally {
    markingSundayAllBranches.value = false
  }
}
const showDeleteSheet = ref(false)
const deleteSheetTarget = ref<HistoryRow | null>(null)
const deletingSheet = ref(false)
const deleteSheetError = ref('')

/**
 * Weekly attendance sheet (board Dec 2026): one simple form per branch
 * Sunday — every service with held/special marks, Adults/Children by
 * male/female (total-only allowed), Sunday School teachers + classes,
 * Prayer Room counts, blessings, and the previous-Wednesday Bible Study
 * + Teachers Conference submission checks. Wednesday Bible Study and
 * special programs (wedding/funeral/concert) are sibling sheet kinds.
 * Access: staff session, or the standing branch PIN (no weekly codes).
 */

interface AccessBranch {
  id: string
  name: string
  prayerRoomTimes?: string[]
}
interface SheetRow {
  category: string
  label: string
  male: string
  female: string
  total: string
}
interface ServiceState {
  service_key: string
  label: string
  held: boolean
  is_special: boolean
  special_note: string
  young_people_service?: boolean
  preacher_name?: string
  sermon_topic?: string
  lesson_number?: string
  lesson_title?: string
  youth_theme?: string
  youth_anchor?: string
  centre_id?: string | null
  centre_label?: string | null
  extended?: boolean
  central_class?: boolean
  combined_class?: boolean
  rows: SheetRow[]
}
interface NewcomerEntry {
  id?: string
  visitor_first_name: string
  visitor_last_name: string
  phone: string
  email: string
  age_group: string
  address: string
  notes: string
  saved?: boolean
}
interface LoadedSheet {
  id: string
  kind: string
  service_date: string
  special_program: string | null
  special_note: string | null
  primary_person?: string | null
  secondary_person?: string | null
  primary_name?: string | null
  secondary_name?: string | null
  linked_household?: string | null
  cost_breakdown?: Record<string, number> | null
  total_cost?: number | null
  approval_status?: string | null
  approval_note?: string | null
  is_quarterly_combined?: boolean
  child_dedication_count?: number | null
  child_dedications?: Array<{
    id?: string
    date_of_birth: string
    father_is_member: boolean
    father_person?: string | null
    father_name: string
    mother_is_member: boolean
    mother_person?: string | null
    mother_name: string
    children: Array<{ name: string; gender: string }>
  }>
  feedback_template_id?: string | null
  bible_study_submitted: boolean
  teachers_conference_submitted: boolean
  teachers_conference_manual_submitted?: boolean
  teachers_conference_present?: number | null
  teachers_conference_date?: string | null
  teachers_conference_id?: string | null
  salvation: number | null
  sanctification: number | null
  baptism_holy_ghost: number | null
  healing: number | null
  reanointing: number | null
  other_count: number | null
  ssClasses: Array<{ id: string; class_name: string; level?: string | null }>
  bibleStudyCentres: Array<{ id: string; name: string; status?: string | null }>
  prayerRoomTimes?: string[]
  newcomers?: Array<{
    id: string
    visitor_first_name: string
    visitor_last_name: string
    phone: string | null
    email: string | null
    age_group: string
    address: string | null
    notes: string | null
  }>
  isConferenceCentreBranch?: boolean
  services: Array<{
    service_key: string
    centre_id?: string | null
    centre_label?: string | null
    extended_sunday_school?: boolean
    central_class?: boolean
    combined_class?: boolean
    held: boolean
    is_special: boolean
    young_people_service?: boolean
    preacher_name?: string | null
    sermon_topic?: string | null
    lesson_number?: string | null
    lesson_title?: string | null
    youth_theme?: string | null
    youth_anchor?: string | null
    special_note: string | null
    rows: Array<{
      category: string
      label: string
      male: number | null
      female: number | null
      total: number | null
    }>
  }>
}

const accessVia = ref<string | null>(null)
const accessBranches = ref<AccessBranch[]>([])
const probing = ref(true)

type SheetKind = 'sunday' | 'bible_study' | 'special' | 'conference_centre'
const kind = ref<SheetKind>(
  route.query.kind === 'bible_study' ||
    route.query.kind === 'special' ||
    route.query.kind === 'conference_centre'
    ? (route.query.kind as SheetKind)
    : 'sunday',
)

function lastSundayIso(): string {
  return lastSundayKey()
}
function lastWednesdayIso(): string {
  return lastWednesdayKey()
}
function todayIso(): string {
  return lagosTodayKey()
}
function firstSaturdayIso(): string {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth(), 1)
  const offset = (6 - first.getDay() + 7) % 7
  first.setDate(1 + offset)
  return `${first.getFullYear()}-${String(first.getMonth() + 1).padStart(2, '0')}-${String(first.getDate()).padStart(2, '0')}`
}

function defaultDateFor(k: string): string {
  if (
    typeof route.query.date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(route.query.date)
  ) {
    return route.query.date
  }
  if (k === 'bible_study') return lastWednesdayIso()
  if (k === 'special') return todayIso()
  if (k === 'conference_centre') return firstSaturdayIso()
  return lastSundayIso()
}

const branchId = ref('')
const branchPrayerTimes = ref<[string, string]>([
  DEFAULT_PRAYER_ROOM_TIMES[0],
  DEFAULT_PRAYER_ROOM_TIMES[1],
])
const accessPinKind = ref<string | null>(null)
const recordBranchId = ref<string | null>(null)
const sheetIsConferenceBranch = ref(false)
const selectedIsConferenceBranch = computed(
  () =>
    accessBranches.value.find((b: AccessBranch) => b.id === branchId.value)
      ?.isConferenceCentre === true || sheetIsConferenceBranch.value,
)
const sheetKindOptions = computed(() => [
  { label: 'Sunday services', value: 'sunday' },
  { label: 'Bible Study (Wednesday)', value: 'bible_study' },
  { label: 'Special program', value: 'special' },
  ...(selectedIsConferenceBranch.value
    ? [
        {
          label: 'Conference centre (Prayer / AVS / Conference)',
          value: 'conference_centre',
        },
      ]
    : []),
])
const canEditSheet = computed(
  () => accessVia.value === 'staff' || accessVia.value === 'pin',
)
const todayIsoDate = new Date().toISOString().slice(0, 10)
const serviceDate = ref(defaultDateFor(kind.value))
function initialSpecialProgram(): string {
  const raw =
    typeof route.query.special_program === 'string' ? route.query.special_program : ''
  if ((ATTENDANCE_SPECIAL_PROGRAMS as readonly string[]).includes(raw)) return raw
  if (route.query.mode === 'special') return 'wedding'
  return 'wedding'
}
const specialProgram = ref(initialSpecialProgram())
const specialProgramOptions = computed(() => {
  const values: readonly string[] = isRetreatRallyProgramme(specialProgram.value)
    ? ATTENDANCE_RETREAT_RALLY_PROGRAMS
    : ATTENDANCE_SPECIAL_PROGRAM_FORM_OPTIONS
  const unique = [...values].filter((value, index, list) => list.indexOf(value) === index)
  if (specialProgram.value && !unique.includes(specialProgram.value)) {
    unique.unshift(specialProgram.value)
  }
  return unique.map((value) => ({
    value,
    label: ATTENDANCE_SPECIAL_PROGRAM_LABELS[value] ?? value,
  }))
})
const specialIsRetreatRally = computed(() =>
  isRetreatRallyProgramme(specialProgram.value),
)
const specialDateError = computed(() =>
  kind.value === 'special'
    ? specialProgrammeDateError(specialProgram.value, serviceDate.value)
    : null,
)
const feedbackTemplates = ref<Array<{ id: string; name: string }>>([])
const feedbackTemplateId = ref('')
const feedbackTemplateOptions = computed(() => {
  const items = feedbackTemplates.value.map((template: { id: string; name: string }) => ({
    label: template.name,
    value: template.id,
  }))
  if (
    feedbackTemplateId.value &&
    !items.some(
      (item: { label: string; value: string }) => item.value === feedbackTemplateId.value,
    )
  ) {
    items.unshift({
      label: 'Attached feedback template',
      value: feedbackTemplateId.value,
    })
  }
  return items
})
function preferredFeedbackTemplateId(): string {
  return (
    feedbackTemplates.value.find((template: { id: string; name: string }) =>
      /retreat/i.test(template.name),
    )?.id ??
    feedbackTemplates.value[0]?.id ??
    ''
  )
}
const specialNote = ref('')
const isQuarterlyCombined = ref(false)
const costBreakdown = ref<Record<string, string>>(
  Object.fromEntries(ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [key, ''])),
)
const costBreakdownTotal = computed(() =>
  ATTENDANCE_COST_BREAKDOWN_KEYS.reduce(
    (sum, key) => sum + (numOrNull(costBreakdown.value[key]) ?? 0),
    0,
  ),
)
const costBreakdownComplete = computed(() =>
  ATTENDANCE_COST_BREAKDOWN_KEYS.every(
    (key) => numOrNull(costBreakdown.value[key]) !== null,
  ),
)
const specialPrimaryPerson = ref('')
const specialSecondaryPerson = ref('')
const specialPrimaryName = ref('')
const specialSecondaryName = ref('')
const specialPrimaryNotMember = ref(false)
const specialSecondaryNotMember = ref(false)
const specialHouseholdName = ref('')
const specialCreateHousehold = ref(true)
const specialMarkMarried = ref(true)
const specialMarkDeceased = ref(true)
const specialIsWedding = computed(() => specialProgram.value === 'wedding')
const specialIsFuneral = computed(() => specialProgram.value === 'funeral')
const specialPrimaryLabel = computed(() =>
  specialIsWedding.value
    ? 'Groom / first person'
    : specialIsFuneral.value
      ? 'Name of the deceased'
      : 'Primary person',
)
const specialSecondaryLabel = computed(() =>
  specialIsWedding.value
    ? 'Bride / second person'
    : specialIsFuneral.value
      ? 'Family contact (optional)'
      : 'Second person (optional)',
)
interface ChildDedicationEntry {
  id?: string
  date_of_birth: string
  father_not_member: boolean
  father_person: string
  father_name: string
  mother_not_member: boolean
  mother_person: string
  mother_name: string
  children: Array<{ name: string; gender: 'male' | 'female' }>
}
const branchMembers = ref<Array<{ id: string; name: string }>>([])
const areaMembers = ref<Array<{ id: string; name: string }>>([])
const memberOptions = computed(() =>
  branchMembers.value.map((m: { id: string; name: string }) => ({
    label: m.name,
    value: m.id,
  })),
)
const areaMemberOptions = computed(() => {
  const source = areaMembers.value.length > 0 ? areaMembers.value : branchMembers.value
  return source.map((m: { id: string; name: string }) => ({
    label: m.name,
    value: m.id,
  }))
})
const childDedications = ref<ChildDedicationEntry[]>([])
function emptyChildDedication(): ChildDedicationEntry {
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
function addChildDedicationEntry(): void {
  childDedications.value.push(emptyChildDedication())
}
function removeChildDedicationEntry(index: number): void {
  childDedications.value.splice(index, 1)
}
function addDedicationChild(entry: ChildDedicationEntry): void {
  entry.children.push({ name: '', gender: 'male' })
}
function removeDedicationChild(entry: ChildDedicationEntry, index: number): void {
  if (entry.children.length <= 1) return
  entry.children.splice(index, 1)
}
function setDedicationParent(
  entry: ChildDedicationEntry,
  side: 'father' | 'mother',
  personId: string,
): void {
  const member = branchMembers.value.find(
    (row: { id: string; name: string }) => row.id === personId,
  )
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
  for (const entry of childDedications.value) {
    const children = entry.children
      .map((child: { name: string; gender: 'male' | 'female' }) => ({
        name: child.name.trim(),
        gender: child.gender,
      }))
      .filter((child: { name: string; gender: 'male' | 'female' }) => child.name !== '')
    if (children.length === 0 && !entry.date_of_birth) continue
    out.push({
      ...(entry.id ? { id: entry.id } : {}),
      date_of_birth: entry.date_of_birth,
      father_is_member: !entry.father_not_member,
      father_person: entry.father_not_member ? null : entry.father_person || null,
      father_name: entry.father_not_member
        ? entry.father_name.trim()
        : branchMembers.value.find(
            (row: { id: string; name: string }) => row.id === entry.father_person,
          )?.name || entry.father_name.trim(),
      mother_is_member: !entry.mother_not_member,
      mother_person: entry.mother_not_member ? null : entry.mother_person || null,
      mother_name: entry.mother_not_member
        ? entry.mother_name.trim()
        : branchMembers.value.find(
            (row: { id: string; name: string }) => row.id === entry.mother_person,
          )?.name || entry.mother_name.trim(),
      children,
    })
  }
  return out
}
const bibleStudySubmitted = ref(false)
const teachersConferenceSubmitted = ref(false)
const teachersConferenceManualSubmitted = ref(false)
const teachersConferencePresent = ref<number | null>(null)
const teachersConferenceDate = ref<string | null>(null)
const teachersConferenceId = ref<string | null>(null)
const blessings = ref({
  salvation: '',
  sanctification: '',
  baptism_holy_ghost: '',
  healing: '',
  reanointing: '',
  other_count: '',
})

const services = ref<ServiceState[]>([])
const ssClasses = ref<Array<{ id: string; class_name: string }>>([])
const bibleStudyCentres = ref<
  Array<{ id: string; name: string; status?: string | null }>
>([])
const newcomers = ref<NewcomerEntry[]>([])

function emptyRow(category: string, label: string): SheetRow {
  return { category, label, male: '', female: '', total: '' }
}
function emptyNewcomer(): NewcomerEntry {
  return {
    visitor_first_name: '',
    visitor_last_name: '',
    phone: '',
    email: '',
    age_group: 'unknown',
    address: '',
    notes: '',
    saved: false,
  }
}
function addNewcomerEntry(): void {
  newcomers.value.push(emptyNewcomer())
}
function removeNewcomerEntry(index: number): void {
  const entry = newcomers.value[index]
  if (entry?.id) return
  newcomers.value.splice(index, 1)
}
const newcomerAgeOptions = [
  { label: 'Adult', value: 'adult' },
  { label: 'Youth', value: 'youth' },
  { label: 'Teen', value: 'teen' },
  { label: 'Child', value: 'child' },
  { label: 'Unknown', value: 'unknown' },
]

function normalizeServiceState(service: ServiceState): ServiceState {
  return {
    ...service,
    preacher_name: service.preacher_name ?? '',
    sermon_topic: service.sermon_topic ?? '',
    lesson_number: service.lesson_number ?? '',
    lesson_title: service.lesson_title ?? '',
    youth_theme: service.youth_theme ?? '',
    youth_anchor: service.youth_anchor ?? '',
  }
}

function defaultServices(k: string): ServiceState[] {
  if (k === 'bible_study') {
    // Bible Study sections render from bibleSections (per centre) below.
    return []
  }
  if (k === 'conference_centre') {
    const confService = (key: string, label: string): ServiceState => ({
      service_key: key,
      label,
      held: true,
      is_special: false,
      special_note: '',
      rows: (
        ATTENDANCE_SERVICE_ROW_DEFS[key] ?? [{ category: 'other', label: 'Attendance' }]
      ).map((row) => emptyRow(row.category, row.label)),
    })
    return [
      confService('conf_prayer', 'Prayer (First Saturday)'),
      confService('conf_avs', 'AVS'),
      confService('conf_conference', 'Conference'),
    ]
  }
  if (k === 'special') {
    const retreatRally = isRetreatRallyProgramme(specialProgram.value)
    const rows = retreatRally
      ? ATTENDANCE_RETREAT_RALLY_BREAKDOWN_ROWS
      : ATTENDANCE_SPECIAL_BREAKDOWN_ROWS
    return [
      {
        service_key: 'special',
        label: retreatRally ? 'Retreat / Rally attendance' : 'Special Program',
        held: true,
        is_special: true,
        special_note: '',
        rows: rows.map((row) => emptyRow(row.category, row.label)),
      },
    ]
  }
  const capability = (
    key: string,
    label: string,
    childLabelOrRows: string | SheetRow[] = 'Children',
  ): ServiceState => ({
    service_key: key,
    label,
    held: true,
    is_special: false,
    special_note: '',
    rows: Array.isArray(childLabelOrRows)
      ? childLabelOrRows
      : [emptyRow('adults', 'Adult'), emptyRow('children', childLabelOrRows)],
  })
  const youthService = capability('youth', 'Young People Service', 'Youths')
  youthService.youth_theme = ''
  youthService.youth_anchor = ''
  youthService.rows = [
    emptyRow('youth', 'Youth'),
    emptyRow('children', 'Children'),
    emptyRow('adults', 'Adult'),
  ]
  return [
    {
      service_key: 'prayer_room',
      label: 'Prayer Room',
      held: true,
      is_special: false,
      special_note: '',
      rows: prayerRoomRowDefs(branchPrayerTimes.value[0], branchPrayerTimes.value[1]).map(
        (row) => emptyRow(row.category, row.label),
      ),
    },
    {
      service_key: 'sunday_school',
      label: 'Adult Sunday School',
      held: true,
      is_special: false,
      special_note: '',
      central_class: false,
      rows: [
        emptyRow('teachers', 'Teachers'),
        ...ssClasses.value
          .filter(
            (c: { id: string; class_name: string; level?: string | null }) =>
              c.level !== 'elementary',
          )
          .map((c: { id: string; class_name: string }) =>
            emptyRow(`class:${c.id}`, c.class_name),
          ),
        emptyRow('spillover', 'Spillover'),
      ],
    },
    {
      service_key: 'elementary',
      label: 'Elementary Sunday School',
      held: true,
      is_special: false,
      special_note: '',
      combined_class: false,
      rows: (() => {
        const elementaryClasses = ssClasses.value.filter(
          (c: { id: string; class_name: string; level?: string | null }) =>
            c.level === 'elementary',
        )
        return elementaryClasses.length > 0
          ? elementaryClasses.map((c: { id: string; class_name: string }) =>
              emptyRow(`class:${c.id}`, c.class_name),
            )
          : [emptyRow('children', 'Children'), emptyRow('adults', 'Adults')]
      })(),
    },
    capability('devotional_children', 'Elementary Service', [
      emptyRow('children', 'Children'),
      emptyRow('adults', 'Adults'),
    ]),
    capability('devotional_adults', 'Adults Devotional Service', [
      emptyRow('adults', 'Adult'),
      emptyRow('children', 'Children'),
    ]),
    {
      service_key: 'afternoon_sunday_school',
      label: 'Afternoon Sunday School',
      held: false,
      is_special: false,
      special_note: '',
      rows: (
        ATTENDANCE_SERVICE_ROW_DEFS.afternoon_sunday_school ?? [
          { category: 'adults', label: 'Adult' },
          { category: 'children', label: 'Children' },
        ]
      ).map((row) => emptyRow(row.category, row.label)),
    },
    youthService,
    capability('revival', 'Evening Revival and Evangelistic Service', [
      emptyRow('adults', 'Adult'),
      emptyRow('children', 'Children'),
    ]),
  ]
}

function rowTotal(row: SheetRow): number {
  const male = row.male === '' ? null : Number(row.male)
  const female = row.female === '' ? null : Number(row.female)
  const total = row.total === '' ? null : Number(row.total)
  if (male != null || female != null) return (male ?? 0) + (female ?? 0)
  return total ?? 0
}

function serviceTotal(service: ServiceState): number {
  if (!service.held) return 0
  return service.rows
    .filter((r) => r.category !== 'newcomers')
    .reduce((sum, r) => sum + rowTotal(r), 0)
}
const MORNING_CATEGORIES = ['teachers_secretaries', 'intermediate', 'children']
const AFTERNOON_CATEGORIES = ['afternoon_adults', 'afternoon_children']
function serviceCategoryTotal(service: ServiceState, categories: string[]): number {
  if (!service.held) return 0
  return service.rows
    .filter((row) => categories.includes(row.category))
    .reduce((sum, row) => sum + rowTotal(row), 0)
}

function numOrNull(value: string | number | null | undefined): number | null {
  const trimmed = String(value ?? '').trim()
  if (trimmed === '') return null
  const num = Number(trimmed)
  return Number.isFinite(num) ? Math.round(num) : null
}

/** Custom Sunday School class rows (board Dec 2026): level + age group +
 * gender (one or both) + language compose the row label. */
interface CustomSsRow {
  uid: string
  level: string
  ageGroup: string
  gender: string
  language: string
}
const customSsRows = ref<CustomSsRow[]>([])
const SS_LEVEL_OPTIONS = [
  { label: 'Elementary', value: 'Elementary' },
  { label: 'Junior', value: 'Junior' },
  { label: 'Senior', value: 'Senior' },
]
const SS_GENDER_OPTIONS = [
  { label: 'Male and Female', value: 'Male and Female' },
  { label: 'Male only', value: 'Male' },
  { label: 'Female only', value: 'Female' },
]
const SS_LANGUAGE_OPTIONS = [
  { label: 'English', value: 'English' },
  { label: 'Yoruba', value: 'Yoruba' },
  { label: 'Igbo', value: 'Igbo' },
  { label: 'Sign Language', value: 'Sign Language' },
  { label: 'Other', value: 'Other' },
]
function customSsLabel(row: CustomSsRow): string {
  return [row.level, row.ageGroup || 'All ages', row.gender, row.language]
    .filter(Boolean)
    .join(' · ')
}
function addCustomSsRow(): void {
  customSsRows.value.push({
    uid: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    level: 'Elementary',
    ageGroup: '',
    gender: 'Male and Female',
    language: 'English',
  })
  syncCustomSsRows()
}
function removeCustomSsRow(uid: string): void {
  customSsRows.value = customSsRows.value.filter((r: CustomSsRow) => r.uid !== uid)
  syncCustomSsRows()
}
function setCentralSundaySchool(
  service: ServiceState,
  value: boolean | 'indeterminate',
): void {
  const on = value === true
  service.central_class = on
  if (on) {
    customSsRows.value = []
    service.rows = [emptyRow('adults', 'Adults'), emptyRow('children', 'Children')]
  } else {
    service.rows = [
      emptyRow('teachers', 'Teachers'),
      ...ssClasses.value.map((c: { id: string; class_name: string }) =>
        emptyRow(`class:${c.id}`, c.class_name),
      ),
      emptyRow('spillover', 'Spillover'),
    ]
  }
}
function setCombinedElementary(
  service: ServiceState,
  value: boolean | 'indeterminate',
): void {
  const on = value === true
  service.combined_class = on
  if (on) {
    service.rows = [emptyRow('children', 'Combined class')]
    return
  }
  const elementaryClasses = ssClasses.value.filter(
    (c: { id: string; class_name: string; level?: string | null }) =>
      c.level === 'elementary',
  )
  service.rows =
    elementaryClasses.length > 0
      ? elementaryClasses.map((c: { id: string; class_name: string }) =>
          emptyRow(`class:${c.id}`, c.class_name),
        )
      : [emptyRow('children', 'Children'), emptyRow('adults', 'Adults')]
}
function syncCustomSsRows(): void {
  const ss = services.value.find(
    (svc: ServiceState) => svc.service_key === 'sunday_school',
  )
  if (!ss) return
  ss.rows = ss.rows.filter((r: SheetRow) => !r.category.startsWith('class:custom-'))
  const newcomersIdx = ss.rows.findIndex((r: SheetRow) => r.category === 'newcomers')
  const customs = customSsRows.value.map((meta: CustomSsRow) => ({
    category: `class:custom-${meta.uid}`,
    label: customSsLabel(meta),
    male: '',
    female: '',
    total: '',
  }))
  if (newcomersIdx >= 0) ss.rows.splice(newcomersIdx, 0, ...customs)
  else ss.rows.push(...customs)
}
function parseCustomSsLabel(label: string): Omit<CustomSsRow, 'uid'> {
  const parts = label.split(' · ').map((part) => part.trim())
  return {
    level: SS_LEVEL_OPTIONS.some((o) => o.value === parts[0])
      ? (parts[0] as string)
      : 'Elementary',
    ageGroup: parts[1] && parts[1] !== 'All ages' ? parts[1] : '',
    gender: SS_GENDER_OPTIONS.some((o) => o.value === parts[2])
      ? (parts[2] as string)
      : 'Male and Female',
    language: SS_LANGUAGE_OPTIONS.some((o) => o.value === parts[3])
      ? (parts[3] as string)
      : 'English',
  }
}

/** Extended Sunday School: Adults Devotional shares SS attendance. */
function setExtended(service: ServiceState, value: boolean): void {
  service.extended = value
  if (value) {
    service.held = false
    service.is_special = true
    service.special_note = 'Extended Sunday School'
  }
}

const totalNewcomers = computed(() => newcomers.value.length)

/** Bible Study per-centre sections (board Dec 2026): Church + every BSC,
 * Teachers/Adults/Children each. Previous Wednesday rides the Sunday sheet. */
interface BibleSection {
  centre_id: string | null
  label: string
  status?: string | null
  held: boolean
  rows: SheetRow[]
}
const bibleSections = ref<BibleSection[]>([])
const showInactiveBibleCentres = ref(false)
const inactiveBibleCentreCount = computed(
  () =>
    bibleStudyCentres.value.filter(
      (centre: { status?: string | null }) => centre.status && centre.status !== 'active',
    ).length,
)
const bibleLoadedId = ref<string | null>(null)
const bibleSnapshot = ref('')
const bibleDirty = ref(true)

function formatSheetDate(value: string): string {
  return formatFriendlyDate(value) || value
}
function previousWednesdayIso(fromIso: string): string {
  const d = new Date(`${fromIso}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 4) % 7))
  return d.toISOString().slice(0, 10)
}
function bibleDateForKind(): string {
  return kind.value === 'bible_study'
    ? serviceDate.value
    : previousWednesdayIso(serviceDate.value)
}
function bibleSectionRows(): SheetRow[] {
  return [emptyRow('adults', 'Adult'), emptyRow('children', 'Children')]
}
function dedupeBibleCentres(
  centres: Array<{ id: string; name: string; status?: string | null }>,
): Array<{ id: string; name: string; status?: string | null }> {
  const branch = accessBranches.value.find(
    (row: AccessBranch) => row.id === branchId.value,
  )
  const blocked = new Set(['church'])
  const branchName = String(branch?.name ?? '')
    .trim()
    .toLowerCase()
  if (branchName) blocked.add(branchName)
  const seen = new Set<string>()
  return centres.filter((centre) => {
    const key = String(centre.name ?? '')
      .trim()
      .toLowerCase()
    if (!key || blocked.has(key) || seen.has(key)) return false
    seen.add(key)
    return true
  })
}
function isInactiveBibleCentre(centre: { status?: string | null }): boolean {
  return Boolean(centre.status && centre.status !== 'active')
}
function defaultBibleSections(forceCentreIds?: Set<string>): BibleSection[] {
  return [
    {
      centre_id: null,
      label: 'Church',
      status: 'active',
      held: true,
      rows: bibleSectionRows(),
    },
    ...bibleStudyCentres.value
      .filter(
        (centre: { id: string; name: string; status?: string | null }) =>
          !isInactiveBibleCentre(centre) ||
          showInactiveBibleCentres.value ||
          forceCentreIds?.has(centre.id),
      )
      .map((centre: { id: string; name: string; status?: string | null }) => ({
        centre_id: centre.id,
        label: centre.name,
        status: centre.status ?? null,
        held: true,
        rows: bibleSectionRows(),
      })),
  ]
}
function setShowInactiveBibleCentres(value: boolean | 'indeterminate'): void {
  showInactiveBibleCentres.value = value === true
  const existing = new Map<string, BibleSection>(
    bibleSections.value.map((section: BibleSection) => [
      section.centre_id ?? '',
      section,
    ]),
  )
  const keepFilledInactive = new Set<string>(
    bibleSections.value
      .filter((section: BibleSection) => {
        if (!section.centre_id) return false
        const centre = bibleStudyCentres.value.find(
          (row: { id: string }) => row.id === section.centre_id,
        )
        return Boolean(
          centre && isInactiveBibleCentre(centre) && bibleSectionFilled(section),
        )
      })
      .map((section: BibleSection) => section.centre_id as string),
  )
  const next = defaultBibleSections(
    showInactiveBibleCentres.value ? undefined : keepFilledInactive,
  )
  bibleSections.value = next.map(
    (section: BibleSection) => existing.get(section.centre_id ?? '') ?? section,
  )
}
function bibleSectionFilled(section: BibleSection): boolean {
  return section.rows.some((r: SheetRow) => rowTotal(r) > 0)
}
const bibleCompletedCount = computed(
  () =>
    bibleSections.value.filter(
      (sec: BibleSection) => !sec.held || bibleSectionFilled(sec),
    ).length,
)
const bibleComplete = computed(
  () =>
    bibleSections.value.length > 0 &&
    bibleCompletedCount.value === bibleSections.value.length,
)
function markBibleWholeDayNotHeld(): void {
  for (const sec of bibleSections.value) sec.held = false
}
function biblePayloadServices() {
  return bibleSections.value.map((sec: BibleSection) => ({
    service_key: 'bible_study' as const,
    centre_id: sec.centre_id,
    centre_label: sec.label,
    held: sec.held,
    is_special: false,
    special_note: null,
    rows: sec.rows.map((r: SheetRow) => ({
      category: r.category,
      label: r.label,
      male: numOrNull(r.male),
      female: numOrNull(r.female),
      total: numOrNull(r.total),
    })),
  }))
}
async function loadBibleSections(): Promise<void> {
  bibleSections.value = defaultBibleSections()
  bibleLoadedId.value = null
  if (!branchId.value) return
  try {
    const res = await api.get<{ data: LoadedSheet | null }>('/api/attendance/sheets', {
      query: { branch: branchId.value, date: bibleDateForKind(), kind: 'bible_study' },
    })
    const sheet = res.data
    if (sheet) {
      bibleStudyCentres.value = dedupeBibleCentres(
        sheet.bibleStudyCentres ?? bibleStudyCentres.value,
      )
      ssClasses.value = sheet.ssClasses ?? ssClasses.value
      const savedCentreIds = new Set<string>(
        sheet.services
          .map((service: LoadedSheet['services'][number]) => service.centre_id)
          .filter((id: string | null | undefined): id is string => Boolean(id)),
      )
      // Rebuild defaults with fresh catalogues, then overlay saved values.
      bibleSections.value = defaultBibleSections(savedCentreIds)
      bibleLoadedId.value = sheet.id
      for (const saved of sheet.services) {
        const target = bibleSections.value.find(
          (sec: BibleSection) => (sec.centre_id ?? null) === (saved.centre_id ?? null),
        )
        if (!target) continue
        target.held = saved.held !== false
        for (const savedRow of saved.rows) {
          const row = target.rows.find((r: SheetRow) => r.category === savedRow.category)
          if (row) {
            row.male = savedRow.male != null ? String(savedRow.male) : ''
            row.female = savedRow.female != null ? String(savedRow.female) : ''
            row.total = savedRow.total != null ? String(savedRow.total) : ''
          }
        }
      }
    }
  } catch {
    // No Bible Study sheet yet — defaults stay editable.
  }
  bibleSnapshot.value = JSON.stringify(biblePayloadServices())
  bibleDirty.value = false
}
watch(
  bibleSections,
  () => {
    if (JSON.stringify(biblePayloadServices()) !== bibleSnapshot.value) {
      bibleDirty.value = true
    }
  },
  { deep: true },
)
async function saveBibleStudySheet(): Promise<void> {
  const res = await api.put<{ data: { id: string } }>('/api/attendance/sheets', {
    id: bibleLoadedId.value ?? undefined,
    branch: branchId.value,
    service_date: bibleDateForKind(),
    kind: 'bible_study',
    bible_study_submitted: bibleComplete.value,
    teachers_conference_submitted: false,
    services: biblePayloadServices(),
  })
  bibleLoadedId.value = res.data.id
  bibleSnapshot.value = JSON.stringify(biblePayloadServices())
  bibleDirty.value = false
}
function openBibleStudySheet(): void {
  kind.value = 'bible_study'
}

const loadingSheet = ref(false)
const saving = ref(false)
const saveError = ref('')
const saveMessage = ref('')
const loadedSheetId = ref<string | null>(null)
const loadedSheetDate = ref<string | null>(null)
const loadedApprovalStatus = ref<string>('approved')
const loadedApprovalNote = ref<string | null>(null)
const skipKindReset = ref(false)
const pendingDateMove = computed(
  () =>
    Boolean(loadedSheetId.value) &&
    Boolean(loadedSheetDate.value) &&
    loadedSheetDate.value !== serviceDate.value,
)

/**
 * Changing the date while an existing sheet is loaded moves that sheet on
 * save (preserving its id, counts and sessions). New special-program sheets
 * also keep their unsaved data when the program date is corrected.
 */
async function handleServiceDateChange(): Promise<void> {
  if (loadedSheetId.value || kind.value === 'special') return
  await loadSheet()
}

interface HistoryRow {
  id: string
  kind: SheetKind
  service_date: string
  special_program: string | null
  special_note: string | null
  source: string | null
  services_count: number
  total_attendance: number
  blessings_total: number
  newcomers_total: number
  anomaly_direction?: 'increase' | 'decrease' | null
  anomaly_percent?: number | null
  anomaly_average?: number | null
  updated_at: string | null
  approval_status?: string
  approval_note?: string | null
  is_quarterly_combined?: boolean
}
const historyRows = ref<HistoryRow[]>([])
const historyLoading = ref(false)
const historyError = ref('')
const lastAttendance = computed<HistoryRow | null>(() => historyRows.value[0] ?? null)
const latestAttendanceAnomaly = computed<HistoryRow | null>(
  () =>
    historyRows.value.find(
      (row: HistoryRow) => row.kind === 'sunday' && Boolean(row.anomaly_direction),
    ) ?? null,
)

interface RosterPerson {
  id: string
  person: string
  name: string
  gender: string | null
  branch: string | null
  branch_name: string | null
  worker_roles: string[]
  person_status: string
  disciplined: boolean
  transferred?: boolean
  unavailable_reason?: 'disciplined' | 'transferred' | null
  is_guest: boolean
  guest_centre: string | null
  mark_status: string
  mark_note: string
}
interface ConferenceRoster {
  branch: string
  centre_name: string | null
  is_conference_centre: boolean
  connected_branches: Array<{ id: string; name: string }>
  sheet_id: string | null
  people: RosterPerson[]
}
const conferenceRoster = ref<ConferenceRoster | null>(null)
const rosterRows = ref<RosterPerson[]>([])
const rosterLoading = ref(false)
const rosterError = ref('')
const conferenceCrosscheck = computed(() => {
  const manual = {
    teachersMale: 0,
    teachersFemale: 0,
    avsMale: 0,
    avsFemale: 0,
  }
  const service = services.value.find(
    (svc: ServiceState) => svc.service_key === 'conf_conference',
  )
  for (const row of service?.rows ?? []) {
    const male = Number(row.male) || 0
    const female = Number(row.female) || 0
    if (row.category === 'teachers') {
      manual.teachersMale += male
      manual.teachersFemale += female
    } else if (row.category === 'avs') {
      manual.avsMale += male
      manual.avsFemale += female
    }
  }
  const roster = {
    teachersMale: 0,
    teachersFemale: 0,
    avsMale: 0,
    avsFemale: 0,
  }
  for (const person of rosterRows.value) {
    if (person.mark_status !== 'present') continue
    const gender = String(person.gender ?? '').toLowerCase()
    const isMale = gender === 'male'
    const isFemale = gender === 'female'
    if (!isMale && !isFemale) continue
    const roles: string[] = (person.worker_roles ?? []).map((role: string) =>
      String(role).trim(),
    )
    const isAvs = roles.some((role: string) => /^avs(\s|$|\()/i.test(role))
    const isTeacher = roles.some((role: string) =>
      /^(teacher|minister|pastor)(\s|$|\()/i.test(role),
    )
    if (isAvs) {
      if (isMale) roster.avsMale += 1
      else roster.avsFemale += 1
    } else if (isTeacher) {
      if (isMale) roster.teachersMale += 1
      else roster.teachersFemale += 1
    }
  }
  return { manual, roster }
})
const rosterStatusOptions = CONFERENCE_ATTENDANCE_STATUSES.filter(
  (status: string) => status !== 'present',
).map((status: string) => ({
  label: CONFERENCE_ATTENDANCE_STATUS_LABELS[status] ?? status,
  value: status,
}))
const guestSearch = ref('')
const guestSearching = ref(false)
const guestResults = ref<RosterPerson[]>([])
const guestMessage = ref('')

async function loadConferenceRoster(): Promise<void> {
  rosterError.value = ''
  guestMessage.value = ''
  if (
    kind.value !== 'conference_centre' ||
    !branchId.value ||
    !selectedIsConferenceBranch.value
  ) {
    conferenceRoster.value = null
    rosterRows.value = []
    return
  }
  rosterLoading.value = true
  try {
    const res = await api.get<{ data: ConferenceRoster }>(
      '/api/attendance/sheets/conference-roster',
      { query: { branch: branchId.value, date: serviceDate.value } },
    )
    conferenceRoster.value = res.data
    rosterRows.value = (res.data.people ?? []).map((person: RosterPerson) => {
      const unavailableReason =
        person.unavailable_reason ??
        (person.disciplined ? 'disciplined' : person.transferred ? 'transferred' : null)
      return {
        ...person,
        disciplined: unavailableReason === 'disciplined',
        transferred: unavailableReason === 'transferred',
        unavailable_reason: unavailableReason,
        mark_note: person.mark_note ?? '',
        mark_status:
          unavailableReason && person.mark_status === 'present'
            ? 'absent'
            : (person.mark_status ?? 'absent'),
      }
    })
  } catch (cause) {
    rosterError.value =
      cause instanceof Error ? cause.message : 'Could not load the conference roster'
    rosterRows.value = []
  } finally {
    rosterLoading.value = false
  }
}

function rosterUnavailableReason(
  row: RosterPerson,
): 'disciplined' | 'transferred' | null {
  if (row.unavailable_reason) return row.unavailable_reason
  if (row.disciplined) return 'disciplined'
  if (row.transferred) return 'transferred'
  return null
}
function isRosterUnavailable(row: RosterPerson): boolean {
  return rosterUnavailableReason(row) !== null
}
const sortedRosterRows = computed(() => {
  const order = (row: RosterPerson) =>
    (row.is_guest ? 2 : 0) + (isRosterUnavailable(row) ? 1 : 0)
  return [...rosterRows.value].sort((a, b) => order(a) - order(b))
})
function setPresent(row: RosterPerson, checked: boolean): void {
  if (isRosterUnavailable(row)) return
  if (checked) {
    row.mark_status = 'present'
  } else if (row.mark_status === 'present') {
    row.mark_status = 'absent'
  }
}
function setPresentFromEvent(row: RosterPerson, event: Event): void {
  setPresent(row, (event.target as HTMLInputElement).checked)
}
function setRosterStatus(row: RosterPerson, value: string): void {
  if (isRosterUnavailable(row) || row.mark_status === 'present') return
  row.mark_status = value || 'absent'
}
function rosterRoles(row: RosterPerson): string {
  return (row.worker_roles ?? []).join(', ')
}
function rosterConnectedNames(): string {
  return (
    (conferenceRoster.value?.connected_branches ?? [])
      .map((branch: { id: string; name: string }) => branch.name)
      .join(', ') || '—'
  )
}
async function searchGuests(): Promise<void> {
  guestMessage.value = ''
  if (guestSearch.value.trim().length < 2) {
    guestMessage.value = 'Type at least two letters of the name.'
    return
  }
  guestSearching.value = true
  try {
    const res = await api.get<{ data: RosterPerson[] }>(
      '/api/attendance/sheets/conference-roster/people',
      {
        query: {
          branch: branchId.value,
          date: serviceDate.value,
          search: guestSearch.value.trim(),
        },
      },
    )
    guestResults.value = res.data ?? []
    if (guestResults.value.length === 0)
      guestMessage.value = 'No matching teacher, minister, pastor or AVS worker found.'
  } catch (cause) {
    guestMessage.value =
      cause instanceof Error ? cause.message : 'Could not search workers'
  } finally {
    guestSearching.value = false
  }
}
function addGuest(person: RosterPerson): void {
  if (rosterRows.value.some((row: RosterPerson) => row.person === person.person)) {
    guestMessage.value = `${person.name} is already in this conference list.`
    return
  }
  rosterRows.value = [
    ...rosterRows.value,
    { ...person, mark_status: 'absent', mark_note: '', is_guest: true },
  ]
  guestMessage.value = `${person.name} added as a guest from ${person.guest_centre ?? person.branch_name ?? 'another centre'}.`
  guestResults.value = []
  guestSearch.value = ''
}

function kindLabel(value: string): string {
  if (value === 'bible_study') return 'Bible Study'
  if (value === 'special') return 'Special program'
  if (value === 'conference_centre') return 'Conference centre'
  return 'Sunday services'
}
function historyDetail(row: HistoryRow): string {
  if (row.kind === 'special') {
    const program = row.special_program
      ? (ATTENDANCE_SPECIAL_PROGRAM_LABELS[row.special_program] ?? row.special_program)
      : 'Special program'
    return row.special_note ? `${program} — ${row.special_note}` : program
  }
  if (row.kind === 'conference_centre')
    return `Prayer / AVS / Conference (male & female)${
      row.is_quarterly_combined ? ' · Quarterly combined' : ''
    }`
  return `${row.services_count} service${row.services_count === 1 ? '' : 's'} saved`
}

async function loadHistory(): Promise<void> {
  historyError.value = ''
  if (!branchId.value) {
    historyRows.value = []
    return
  }
  historyLoading.value = true
  try {
    const res = await api.get<{ data: HistoryRow[] }>('/api/attendance/sheets/history', {
      query: { branch: branchId.value, limit: 24 },
    })
    historyRows.value = res.data ?? []
  } catch {
    historyRows.value = []
    historyError.value = 'Could not load past attendance.'
  } finally {
    historyLoading.value = false
  }
}

let specialReloadLock = false
function openHistoryRow(row: HistoryRow): void {
  void (async () => {
    editingHistory.value = true
    skipKindReset.value = true
    specialReloadLock = true
    kind.value = row.kind
    serviceDate.value = row.service_date
    if (row.kind === 'special') {
      specialProgram.value = row.special_program ?? 'wedding'
      specialNote.value = row.special_note ?? ''
    }
    await nextTick()
    skipKindReset.value = false
    specialReloadLock = false
    await loadSheet()
  })()
}

function askDeleteHistoryRow(row: HistoryRow): void {
  deleteSheetTarget.value = row
  deleteSheetError.value = ''
  showDeleteSheet.value = true
}
async function confirmDeleteHistoryRow(): Promise<void> {
  const target = deleteSheetTarget.value
  if (!target) return
  deletingSheet.value = true
  deleteSheetError.value = ''
  try {
    await api.remove(`/api/attendance/sheets/${target.id}`)
    showDeleteSheet.value = false
    const wasLoaded = loadedSheetId.value === target.id
    deleteSheetTarget.value = null
    await loadHistory()
    if (wasLoaded) await loadSheet()
  } catch (cause) {
    deleteSheetError.value =
      cause instanceof Error ? cause.message : 'Could not delete the attendance sheet.'
  } finally {
    deletingSheet.value = false
  }
}

async function approveHistoryRow(row: HistoryRow): Promise<void> {
  historyError.value = ''
  try {
    await api.post(`/api/attendance/sheets/${row.id}/approve`, {})
    await loadHistory()
    if (loadedSheetId.value === row.id) {
      loadedApprovalStatus.value = 'approved'
      loadedApprovalNote.value = null
    }
  } catch (cause) {
    historyError.value =
      cause instanceof Error ? cause.message : 'Could not approve attendance sheet.'
  }
}

async function loadSheet(): Promise<void> {
  clearTimeout(draftTimer)
  hydratingSheet.value = true
  draftSavedAt.value = null
  draftRestoredAt.value = null
  services.value = defaultServices(kind.value).map(normalizeServiceState)
  newcomers.value = []
  childDedications.value = []
  bibleStudySubmitted.value = false
  teachersConferenceSubmitted.value = false
  teachersConferenceManualSubmitted.value = false
  teachersConferencePresent.value = null
  teachersConferenceDate.value = null
  teachersConferenceId.value = null
  blessings.value = {
    salvation: '',
    sanctification: '',
    baptism_holy_ghost: '',
    healing: '',
    reanointing: '',
    other_count: '',
  }
  loadedSheetId.value = null
  loadedSheetDate.value = null
  loadedApprovalStatus.value = 'approved'
  loadedApprovalNote.value = null
  isQuarterlyCombined.value = false
  costBreakdown.value = Object.fromEntries(
    ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [key, '']),
  )
  specialPrimaryPerson.value = ''
  specialSecondaryPerson.value = ''
  specialPrimaryName.value = ''
  specialSecondaryName.value = ''
  specialPrimaryNotMember.value = false
  specialSecondaryNotMember.value = false
  specialHouseholdName.value = ''
  specialCreateHousehold.value = true
  specialMarkMarried.value = true
  specialMarkDeceased.value = true
  feedbackTemplateId.value = ''
  if (!branchId.value) {
    hydratingSheet.value = false
    return
  }
  loadingSheet.value = true
  try {
    const res = await api.get<{
      data: LoadedSheet | null
      teacher_conference?: {
        submitted: boolean
        present_count: number
        conference_date: string | null
        conference_id: string | null
      }
    }>('/api/attendance/sheets', {
      query: {
        branch: branchId.value,
        date: serviceDate.value,
        kind: kind.value,
        ...(kind.value === 'special' ? { special_program: specialProgram.value } : {}),
      },
    })
    const sheet = res.data
    if (res.teacher_conference) {
      teachersConferenceSubmitted.value = res.teacher_conference.submitted
      teachersConferenceManualSubmitted.value = false
      teachersConferencePresent.value = res.teacher_conference.present_count
      teachersConferenceDate.value = res.teacher_conference.conference_date
      teachersConferenceId.value = res.teacher_conference.conference_id
    }
    if (sheet) {
      loadedSheetId.value = sheet.id || null
      loadedSheetDate.value = sheet.service_date ?? serviceDate.value
      loadedApprovalStatus.value = sheet.approval_status ?? 'approved'
      loadedApprovalNote.value = sheet.approval_note ?? null
      if (sheet.ssClasses) ssClasses.value = sheet.ssClasses
      if (sheet.bibleStudyCentres)
        bibleStudyCentres.value = dedupeBibleCentres(sheet.bibleStudyCentres)
      if (Array.isArray(sheet.prayerRoomTimes) && sheet.prayerRoomTimes.length >= 2) {
        branchPrayerTimes.value = resolvePrayerRoomTimes(
          sheet.prayerRoomTimes[0],
          sheet.prayerRoomTimes[1],
        )
      }
      // Rebuild defaults with the catalogues, then merge saved values.
      specialProgram.value = sheet.special_program ?? specialProgram.value
      services.value = defaultServices(kind.value).map(normalizeServiceState)
      bibleStudySubmitted.value = sheet.bible_study_submitted === true
      teachersConferenceSubmitted.value = sheet.teachers_conference_submitted === true
      teachersConferenceManualSubmitted.value =
        sheet.teachers_conference_manual_submitted === true
      teachersConferencePresent.value = sheet.teachers_conference_present ?? null
      teachersConferenceDate.value = sheet.teachers_conference_date ?? null
      teachersConferenceId.value = sheet.teachers_conference_id ?? null
      specialNote.value = sheet.special_note ?? ''
      feedbackTemplateId.value = sheet.feedback_template_id ?? ''
      isQuarterlyCombined.value = sheet.is_quarterly_combined === true
      costBreakdown.value = Object.fromEntries(
        ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [
          key,
          sheet.cost_breakdown?.[key] != null ? String(sheet.cost_breakdown[key]) : '',
        ]),
      )
      specialPrimaryPerson.value = sheet.primary_person ?? ''
      specialSecondaryPerson.value = sheet.secondary_person ?? ''
      specialPrimaryName.value = sheet.primary_name ?? ''
      specialSecondaryName.value = sheet.secondary_name ?? ''
      specialPrimaryNotMember.value = !sheet.primary_person && Boolean(sheet.primary_name)
      specialSecondaryNotMember.value =
        !sheet.secondary_person && Boolean(sheet.secondary_name)
      specialCreateHousehold.value = true
      childDedications.value = (sheet.child_dedications ?? []).map((row) => ({
        id: row.id,
        date_of_birth: String(row.date_of_birth ?? '').slice(0, 10),
        father_not_member: row.father_is_member !== true,
        father_person: row.father_person ? String(row.father_person) : '',
        father_name: row.father_name ?? '',
        mother_not_member: row.mother_is_member !== true,
        mother_person: row.mother_person ? String(row.mother_person) : '',
        mother_name: row.mother_name ?? '',
        children:
          Array.isArray(row.children) && row.children.length > 0
            ? row.children.map((child) => ({
                name: child.name ?? '',
                gender: child.gender === 'female' ? 'female' : 'male',
              }))
            : [{ name: '', gender: 'male' }],
      }))
      blessings.value = {
        salvation: sheet.salvation != null ? String(sheet.salvation) : '',
        sanctification: sheet.sanctification != null ? String(sheet.sanctification) : '',
        baptism_holy_ghost:
          sheet.baptism_holy_ghost != null ? String(sheet.baptism_holy_ghost) : '',
        healing: sheet.healing != null ? String(sheet.healing) : '',
        reanointing: sheet.reanointing != null ? String(sheet.reanointing) : '',
        other_count: sheet.other_count != null ? String(sheet.other_count) : '',
      }
      sheetIsConferenceBranch.value = sheet.isConferenceCentreBranch === true
      newcomers.value = (sheet.newcomers ?? []).map((row) => ({
        id: String(row.id),
        visitor_first_name: row.visitor_first_name ?? '',
        visitor_last_name: row.visitor_last_name ?? '',
        phone: row.phone ?? '',
        email: row.email ?? '',
        age_group: row.age_group ?? 'unknown',
        address: row.address ?? '',
        notes: row.notes ?? '',
        saved: true,
      }))
      customSsRows.value = []
      for (const saved of sheet.services) {
        const target = services.value.find(
          (s: ServiceState) => s.service_key === saved.service_key,
        )
        if (!target) continue
        target.held = saved.held !== false
        target.is_special = saved.is_special === true
        target.young_people_service = saved.young_people_service === true
        target.preacher_name = saved.preacher_name ?? ''
        target.sermon_topic = saved.sermon_topic ?? ''
        target.lesson_number = saved.lesson_number ?? ''
        target.lesson_title = saved.lesson_title ?? ''
        target.youth_theme = saved.youth_theme ?? ''
        target.youth_anchor = saved.youth_anchor ?? ''
        target.special_note = saved.special_note ?? ''
        if (saved.extended_sunday_school) {
          target.extended = true
          target.held = false
        }
        if (saved.service_key === 'sunday_school') {
          const central =
            saved.central_class === true ||
            (!saved.rows.some((r) => r.category.startsWith('class:')) &&
              saved.rows.some(
                (r) => r.category === 'adults' || r.category === 'children',
              ))
          if (central) {
            target.central_class = true
            target.rows = [emptyRow('adults', 'Adults'), emptyRow('children', 'Children')]
            customSsRows.value = []
          }
        }
        if (saved.service_key === 'elementary') {
          const combined =
            saved.combined_class === true ||
            (saved.rows.length === 1 && saved.rows[0]?.label === 'Combined class')
          if (combined) {
            target.combined_class = true
            target.rows = [emptyRow('children', 'Combined class')]
          }
        }
        for (const savedRow of saved.rows) {
          const row =
            target.rows.find(
              (r: SheetRow) =>
                r.category === savedRow.category && r.label === savedRow.label,
            ) ?? target.rows.find((r: SheetRow) => r.category === savedRow.category)
          if (row) {
            row.male = savedRow.male != null ? String(savedRow.male) : ''
            row.female = savedRow.female != null ? String(savedRow.female) : ''
            row.total = savedRow.total != null ? String(savedRow.total) : ''
          } else {
            const restored = {
              category: savedRow.category,
              label: savedRow.label,
              male: savedRow.male != null ? String(savedRow.male) : '',
              female: savedRow.female != null ? String(savedRow.female) : '',
              total: savedRow.total != null ? String(savedRow.total) : '',
            }
            const newcomersAt = target.rows.findIndex(
              (r: SheetRow) => r.category === 'newcomers',
            )
            if (newcomersAt >= 0) target.rows.splice(newcomersAt, 0, restored)
            else target.rows.push(restored)
            if (savedRow.category.startsWith('class:custom-')) {
              customSsRows.value.push({
                uid: savedRow.category.replace('class:custom-', ''),
                ...parseCustomSsLabel(savedRow.label),
              })
            }
          }
        }
      }
    }
  } catch {
    // A missing sheet is the normal first-open state; keep defaults.
  } finally {
    try {
      await loadBibleSections()
    } catch {
      // Bible Study defaults stay editable.
    }
    restoreDraft()
    if (
      !feedbackTemplateId.value &&
      kind.value === 'special' &&
      specialIsRetreatRally.value
    ) {
      feedbackTemplateId.value = preferredFeedbackTemplateId()
    }
    await nextTick()
    hydratingSheet.value = false
    loadingSheet.value = false
  }
  if (kind.value === 'conference_centre' && selectedIsConferenceBranch.value) {
    void loadConferenceRoster()
  } else {
    conferenceRoster.value = null
    rosterRows.value = []
  }
}

async function refreshCataloguesAndLoad(): Promise<void> {
  if (!branchId.value) return
  rememberBranch(branchId.value)
  sheetIsConferenceBranch.value = false
  try {
    const cat = await api.get<{
      data: {
        ssClasses?: Array<{ id: string; class_name: string }>
        bibleStudyCentres?: Array<{ id: string; name: string; status?: string | null }>
        feedbackTemplates?: Array<{ id: string; name: string }>
        prayerRoomTimes?: string[]
        isConferenceCentreBranch?: boolean
        members?: Array<{ id: string; name: string }>
        areaMembers?: Array<{ id: string; name: string }>
      }
    }>('/api/attendance/sheets/catalogues', {
      query: { branch: branchId.value },
    })
    ssClasses.value = cat.data?.ssClasses ?? []
    bibleStudyCentres.value = dedupeBibleCentres(cat.data?.bibleStudyCentres ?? [])
    feedbackTemplates.value = cat.data?.feedbackTemplates ?? []
    branchMembers.value = cat.data?.members ?? []
    areaMembers.value =
      cat.data?.areaMembers && cat.data.areaMembers.length > 0
        ? cat.data.areaMembers
        : branchMembers.value
    if (
      Array.isArray(cat.data?.prayerRoomTimes) &&
      cat.data.prayerRoomTimes.length >= 2
    ) {
      branchPrayerTimes.value = resolvePrayerRoomTimes(
        cat.data.prayerRoomTimes[0],
        cat.data.prayerRoomTimes[1],
      )
    }
    if (cat.data?.isConferenceCentreBranch) sheetIsConferenceBranch.value = true
  } catch {
    // Catalogues are aids; the form still works with typed labels.
  }
  if (kind.value === 'conference_centre' && !selectedIsConferenceBranch.value) {
    skipKindReset.value = true
    kind.value = 'sunday'
    serviceDate.value = lastSundayIso()
    await nextTick()
    skipKindReset.value = false
  }
  await loadSheet()
  await loadHistory()
}

async function saveSheet(): Promise<void> {
  if (serviceDate.value > todayIsoDate) {
    saveError.value = 'Attendance cannot be recorded for a future date.'
    return
  }
  if (kind.value === 'sunday' && !isSundayDateKey(serviceDate.value)) {
    saveError.value = 'Sunday services must be recorded on a Sunday.'
    return
  }
  if (kind.value === 'special') {
    if (specialDateError.value) {
      saveError.value = specialDateError.value
      return
    }
    if (specialIsRetreatRally.value) {
      if (!costBreakdownComplete.value || costBreakdownTotal.value <= 0) {
        saveError.value =
          'Enter the full financial cost breakdown (Feeding, Transport, Publicity and Misc) for Retreats and Rally.'
        return
      }
      if (!feedbackTemplateId.value) {
        saveError.value = 'Attach a feedback form template for this Retreat/Rally.'
        return
      }
    }
  }
  saving.value = true
  saveError.value = ''
  saveMessage.value = ''
  hydratingSheet.value = true
  try {
    const res = await api.put<{
      data: { id: string; newcomers?: LoadedSheet['newcomers'] }
    }>('/api/attendance/sheets', {
      id: loadedSheetId.value ?? undefined,
      branch: branchId.value,
      service_date: serviceDate.value,
      kind: kind.value,
      special_program: kind.value === 'special' ? specialProgram.value : null,
      special_note: kind.value === 'special' ? specialNote.value || null : null,
      ...(kind.value === 'conference_centre'
        ? { is_quarterly_combined: isQuarterlyCombined.value === true }
        : {}),
      ...(kind.value === 'special'
        ? {
            feedback_template_id: feedbackTemplateId.value || null,
            cost_breakdown: Object.fromEntries(
              ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [
                key,
                numOrNull(costBreakdown.value[key]) ?? 0,
              ]),
            ),
            total_cost: costBreakdownTotal.value,
            ...(specialIsWedding.value || specialIsFuneral.value
              ? {
                  primary_person: specialPrimaryNotMember.value
                    ? null
                    : specialPrimaryPerson.value || null,
                  secondary_person: specialSecondaryNotMember.value
                    ? null
                    : specialSecondaryPerson.value || null,
                  primary_name: specialPrimaryNotMember.value
                    ? specialPrimaryName.value.trim() || null
                    : null,
                  secondary_name: specialSecondaryNotMember.value
                    ? specialSecondaryName.value.trim() || null
                    : null,
                  mark_married: specialIsWedding.value && specialMarkMarried.value,
                  create_household:
                    specialIsWedding.value && specialCreateHousehold.value,
                  household_name: specialHouseholdName.value.trim() || null,
                  mark_deceased: specialIsFuneral.value && specialMarkDeceased.value,
                }
              : {}),
          }
        : {}),
      ...(kind.value === 'sunday' ? { child_dedications: childDedicationPayload() } : {}),
      bible_study_submitted: bibleComplete.value,
      teachers_conference_submitted: selectedIsConferenceBranch.value
        ? teachersConferenceManualSubmitted.value
        : false,
      ...(showBlessings.value
        ? {
            blessings: {
              salvation: numOrNull(blessings.value.salvation),
              sanctification: numOrNull(blessings.value.sanctification),
              baptism_holy_ghost: numOrNull(blessings.value.baptism_holy_ghost),
              healing: numOrNull(blessings.value.healing),
              reanointing: numOrNull(blessings.value.reanointing),
              other_count: numOrNull(blessings.value.other_count),
            },
          }
        : {}),
      services: services.value.map((s: ServiceState) => ({
        service_key: s.service_key,
        held: s.extended ? false : s.held,
        is_special: s.extended ? true : s.is_special,
        young_people_service:
          s.service_key === 'revival' && s.young_people_service === true,
        preacher_name: s.preacher_name?.trim() || null,
        sermon_topic: s.sermon_topic?.trim() || null,
        lesson_number: s.lesson_number?.trim() || null,
        lesson_title: s.lesson_title?.trim() || null,
        youth_theme: s.service_key === 'youth' ? s.youth_theme?.trim() || null : null,
        youth_anchor: s.service_key === 'youth' ? s.youth_anchor?.trim() || null : null,
        extended_sunday_school: s.extended === true,
        central_class: s.service_key === 'sunday_school' && s.central_class === true,
        combined_class: s.service_key === 'elementary' && s.combined_class === true,
        special_note: s.extended
          ? 'Extended Sunday School'
          : s.special_note.trim() || null,
        rows: s.rows.map((r: SheetRow) => ({
          category: r.category,
          label: r.label,
          male: numOrNull(r.male),
          female: numOrNull(r.female),
          total: numOrNull(r.total),
        })),
      })),
      newcomers: newcomers.value
        .filter(
          (entry: NewcomerEntry) =>
            entry.visitor_first_name.trim() !== '' &&
            entry.visitor_last_name.trim() !== '',
        )
        .map((entry: NewcomerEntry) => ({
          ...(entry.id ? { id: entry.id } : {}),
          visitor_first_name: entry.visitor_first_name.trim(),
          visitor_last_name: entry.visitor_last_name.trim(),
          phone: entry.phone.trim() || null,
          email: entry.email.trim() || null,
          age_group: entry.age_group,
          address: entry.address.trim() || null,
          notes: entry.notes.trim() || null,
        })),
      ...(kind.value === 'conference_centre'
        ? {
            conference_marks: rosterRows.value
              .filter((row: RosterPerson) => !isRosterUnavailable(row))
              .map((row: RosterPerson) => ({
                person: row.person,
                status: row.mark_status,
                note: row.mark_note.trim() || null,
                guest_centre: row.is_guest ? (row.guest_centre ?? null) : null,
              })),
          }
        : {}),
    })
    loadedSheetId.value = res.data.id
    loadedSheetDate.value = serviceDate.value
    clearDraft()
    if (res.data.newcomers) {
      newcomers.value = res.data.newcomers.map((row) => ({
        id: String(row.id),
        visitor_first_name: row.visitor_first_name ?? '',
        visitor_last_name: row.visitor_last_name ?? '',
        phone: row.phone ?? '',
        email: row.email ?? '',
        age_group: row.age_group ?? 'unknown',
        address: row.address ?? '',
        notes: row.notes ?? '',
        saved: true,
      }))
    }
    if (kind.value === 'sunday' && bibleDirty.value) {
      await saveBibleStudySheet()
    }
    saveMessage.value = 'Attendance saved. Thank you!'
    if (embedded.value && typeof window !== 'undefined' && window.parent !== window) {
      window.parent.postMessage({ type: 'afc-attendance-saved' }, window.location.origin)
    }
    await loadHistory()
    if (kind.value === 'conference_centre') await loadConferenceRoster()
  } catch (error) {
    saveError.value = (error as Error).message
  } finally {
    await nextTick()
    hydratingSheet.value = false
    saving.value = false
  }
}

watch(specialProgram, async () => {
  if (
    specialReloadLock ||
    skipKindReset.value ||
    kind.value !== 'special' ||
    !accessVia.value
  ) {
    return
  }
  await loadSheet()
})

const blessingsTotal = computed(
  () =>
    (numOrNull(blessings.value.salvation) ?? 0) +
    (numOrNull(blessings.value.sanctification) ?? 0) +
    (numOrNull(blessings.value.baptism_holy_ghost) ?? 0) +
    (numOrNull(blessings.value.healing) ?? 0) +
    (numOrNull(blessings.value.reanointing) ?? 0) +
    (numOrNull(blessings.value.other_count) ?? 0),
)

/* ---- Offline-friendly auto-saved draft (localStorage) ---- */
const DRAFT_PREFIX = 'afc-attendance-draft:v2:'
const LAST_BRANCH_KEY = 'afc-attendance-last-branch:v1'
const draftSavedAt = ref<string | null>(null)
const draftRestoredAt = ref<string | null>(null)
const hydratingSheet = ref(false)
let draftTimer: ReturnType<typeof setTimeout> | undefined

function draftStorageKey(): string {
  const program = kind.value === 'special' ? specialProgram.value : ''
  return `${DRAFT_PREFIX}${branchId.value}:${kind.value}:${serviceDate.value}:${program}`
}
function canUseDraftStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
}
function rememberBranch(branchKey: string): void {
  if (!branchKey || !canUseDraftStorage()) return
  try {
    window.localStorage.setItem(LAST_BRANCH_KEY, branchKey)
  } catch {
    // Ignore storage failures.
  }
}
function readRememberedBranch(): string {
  if (!canUseDraftStorage()) return ''
  try {
    return window.localStorage.getItem(LAST_BRANCH_KEY) ?? ''
  } catch {
    return ''
  }
}
function draftPayload(): Record<string, unknown> {
  return {
    services: services.value,
    newcomers: newcomers.value,
    childDedications: childDedications.value,
    costBreakdown: costBreakdown.value,
    feedbackTemplateId: feedbackTemplateId.value,
    specialNote: specialNote.value,
    isQuarterlyCombined: isQuarterlyCombined.value,
    specialProgram: specialProgram.value,
    specialPrimaryPerson: specialPrimaryPerson.value,
    specialSecondaryPerson: specialSecondaryPerson.value,
    specialPrimaryName: specialPrimaryName.value,
    specialSecondaryName: specialSecondaryName.value,
    specialPrimaryNotMember: specialPrimaryNotMember.value,
    specialSecondaryNotMember: specialSecondaryNotMember.value,
    specialHouseholdName: specialHouseholdName.value,
    specialCreateHousehold: specialCreateHousehold.value,
    specialMarkMarried: specialMarkMarried.value,
    specialMarkDeceased: specialMarkDeceased.value,
    blessings: blessings.value,
    bibleSections: bibleSections.value,
    savedAt: new Date().toISOString(),
  }
}
function scheduleDraftSave(): void {
  if (!canUseDraftStorage() || hydratingSheet.value || !branchId.value) return
  clearTimeout(draftTimer)
  draftTimer = setTimeout(() => {
    if (!canUseDraftStorage() || !branchId.value) return
    try {
      const payload = draftPayload()
      window.localStorage.setItem(draftStorageKey(), JSON.stringify(payload))
      draftSavedAt.value = String(payload.savedAt)
    } catch {
      // Storage can be full or disabled (private mode); the form still works.
    }
  }, 600)
}
function restoreDraft(): boolean {
  if (!canUseDraftStorage() || !branchId.value) return false
  try {
    const raw = window.localStorage.getItem(draftStorageKey())
    if (!raw) return false
    const draft = JSON.parse(raw) as Record<string, unknown>
    if (!draft || typeof draft !== 'object') return false
    if (Array.isArray(draft.services)) {
      services.value = draft.services as ServiceState[]
    }
    if (Array.isArray(draft.newcomers)) {
      newcomers.value = draft.newcomers as NewcomerEntry[]
    }
    if (Array.isArray(draft.childDedications)) {
      childDedications.value = draft.childDedications as ChildDedicationEntry[]
    }
    if (draft.costBreakdown && typeof draft.costBreakdown === 'object') {
      costBreakdown.value = Object.fromEntries(
        ATTENDANCE_COST_BREAKDOWN_KEYS.map((key) => [
          key,
          String((draft.costBreakdown as Record<string, unknown>)[key] ?? ''),
        ]),
      )
    }
    if (typeof draft.feedbackTemplateId === 'string') {
      feedbackTemplateId.value = draft.feedbackTemplateId
    }
    if (typeof draft.specialNote === 'string') specialNote.value = draft.specialNote
    if (typeof draft.isQuarterlyCombined === 'boolean')
      isQuarterlyCombined.value = draft.isQuarterlyCombined
    if (typeof draft.specialProgram === 'string' && kind.value === 'special') {
      specialProgram.value = draft.specialProgram
    }
    if (typeof draft.specialPrimaryPerson === 'string') {
      specialPrimaryPerson.value = draft.specialPrimaryPerson
    }
    if (typeof draft.specialSecondaryPerson === 'string') {
      specialSecondaryPerson.value = draft.specialSecondaryPerson
    }
    if (typeof draft.specialPrimaryName === 'string') {
      specialPrimaryName.value = draft.specialPrimaryName
    }
    if (typeof draft.specialSecondaryName === 'string') {
      specialSecondaryName.value = draft.specialSecondaryName
    }
    if (typeof draft.specialPrimaryNotMember === 'boolean') {
      specialPrimaryNotMember.value = draft.specialPrimaryNotMember
    }
    if (typeof draft.specialSecondaryNotMember === 'boolean') {
      specialSecondaryNotMember.value = draft.specialSecondaryNotMember
    }
    if (typeof draft.specialHouseholdName === 'string') {
      specialHouseholdName.value = draft.specialHouseholdName
    }
    if (typeof draft.specialCreateHousehold === 'boolean') {
      specialCreateHousehold.value = draft.specialCreateHousehold
    }
    if (typeof draft.specialMarkMarried === 'boolean') {
      specialMarkMarried.value = draft.specialMarkMarried
    }
    if (typeof draft.specialMarkDeceased === 'boolean') {
      specialMarkDeceased.value = draft.specialMarkDeceased
    }
    if (draft.blessings && typeof draft.blessings === 'object') {
      blessings.value = {
        salvation: String((draft.blessings as Record<string, unknown>).salvation ?? ''),
        sanctification: String(
          (draft.blessings as Record<string, unknown>).sanctification ?? '',
        ),
        baptism_holy_ghost: String(
          (draft.blessings as Record<string, unknown>).baptism_holy_ghost ?? '',
        ),
        healing: String((draft.blessings as Record<string, unknown>).healing ?? ''),
        reanointing: String(
          (draft.blessings as Record<string, unknown>).reanointing ?? '',
        ),
        other_count: String(
          (draft.blessings as Record<string, unknown>).other_count ?? '',
        ),
      }
    }
    if (Array.isArray(draft.bibleSections)) {
      bibleSections.value = draft.bibleSections as BibleSection[]
    }
    if (typeof draft.savedAt === 'string') {
      draftRestoredAt.value = draft.savedAt
      draftSavedAt.value = draft.savedAt
    }
    return true
  } catch {
    return false
  }
}
function clearDraft(): void {
  if (!canUseDraftStorage()) return
  clearTimeout(draftTimer)
  try {
    window.localStorage.removeItem(draftStorageKey())
  } catch {
    // ignore storage failures
  }
  draftSavedAt.value = null
  draftRestoredAt.value = null
}
watch(
  [
    services,
    newcomers,
    childDedications,
    costBreakdown,
    specialNote,
    isQuarterlyCombined,
    specialProgram,
    specialPrimaryPerson,
    specialSecondaryPerson,
    specialPrimaryName,
    specialSecondaryName,
    specialPrimaryNotMember,
    specialSecondaryNotMember,
    specialHouseholdName,
    specialCreateHousehold,
    specialMarkMarried,
    specialMarkDeceased,
    blessings,
    bibleSections,
  ],
  () => scheduleDraftSave(),
  { deep: true },
)

// PIN gate (no staff session): branch picker + standing PIN.
const pinMode = ref<'branch' | 'zone'>('branch')
const pinBranch = ref('')
const pinBranchCode = ref('')
const pinZoneCode = ref('')
const pinValue = ref('')
const pinError = ref('')
const pinBusy = ref(false)
const publicBranches = ref<AccessBranch[]>([])
async function unlockWithPin(): Promise<void> {
  pinBusy.value = true
  pinError.value = ''
  try {
    await api.post('/api/attendance/sheets/branch-access', {
      pin: pinValue.value,
      ...(pinMode.value === 'zone'
        ? {
            zone_code: pinZoneCode.value.trim(),
          }
        : {
            ...(pinBranch.value ? { branch: pinBranch.value } : {}),
            ...(pinBranchCode.value.trim()
              ? { branch_code: pinBranchCode.value.trim() }
              : {}),
          }),
    })
    await probeAccess()
  } catch (error) {
    pinError.value = (error as Error).message
  } finally {
    pinBusy.value = false
  }
}

async function probeAccess(): Promise<void> {
  probing.value = true
  try {
    const res = await api.get<{
      data: {
        via: string | null
        pinKind?: string | null
        recordBranchId?: string | null
        branches: AccessBranch[]
      }
    }>('/api/attendance/sheets/access')
    accessVia.value = res.data.via
    accessPinKind.value = res.data.pinKind ?? null
    recordBranchId.value = res.data.recordBranchId ?? null
    accessBranches.value = res.data.branches
    const wanted = typeof route.query.branch === 'string' ? route.query.branch : ''
    const remembered = readRememberedBranch()
    const preferred =
      accessBranches.value.find((b: AccessBranch) => b.id === wanted) ??
      accessBranches.value.find((b: AccessBranch) => b.id === remembered)
    branchId.value = preferred?.id ?? accessBranches.value[0]?.id ?? ''
    const selected =
      accessBranches.value.find((b: AccessBranch) => b.id === branchId.value) ??
      accessBranches.value[0]
    if (
      Array.isArray(selected?.prayerRoomTimes) &&
      selected.prayerRoomTimes.length >= 2
    ) {
      branchPrayerTimes.value = resolvePrayerRoomTimes(
        selected.prayerRoomTimes[0],
        selected.prayerRoomTimes[1],
      )
    }
    if (accessVia.value) await refreshCataloguesAndLoad()
  } catch {
    accessVia.value = null
  } finally {
    probing.value = false
  }
}

onMounted(async () => {
  if (typeof route.query.zone_code === 'string' && route.query.zone_code.trim()) {
    pinMode.value = 'zone'
    pinZoneCode.value = route.query.zone_code.trim().toUpperCase()
  } else if (
    typeof route.query.branch_code === 'string' &&
    route.query.branch_code.trim()
  ) {
    pinMode.value = 'branch'
    pinBranchCode.value = route.query.branch_code.trim().toUpperCase()
  }
  try {
    const rows =
      await api.get<Array<{ id: string; name: string }>>('/api/public/branches')
    publicBranches.value = Array.isArray(rows) ? rows : []
  } catch {
    publicBranches.value = []
  }
  await probeAccess()
})

watch(kind, async (next: SheetKind) => {
  if (skipKindReset.value) return
  serviceDate.value =
    next === 'bible_study'
      ? lastWednesdayIso()
      : next === 'special'
        ? todayIso()
        : next === 'conference_centre'
          ? firstSaturdayIso()
          : lastSundayIso()
  if (accessVia.value) await loadSheet()
})

watch(
  () => [route.query.kind, route.query.special_program] as const,
  async ([nextKind, nextProgram]: readonly [unknown, unknown]) => {
    if (skipKindReset.value) return
    const kindChanged =
      typeof nextKind === 'string' &&
      ['sunday', 'bible_study', 'special', 'conference_centre'].includes(nextKind) &&
      nextKind !== kind.value
    const targetKind = kindChanged ? (nextKind as SheetKind) : kind.value
    const validProgram =
      typeof nextProgram === 'string' &&
      (ATTENDANCE_SPECIAL_PROGRAMS as readonly string[]).includes(nextProgram)
    const programChanged =
      targetKind === 'special' && validProgram && nextProgram !== specialProgram.value
    if (!kindChanged && !programChanged) return
    if (kindChanged && programChanged) {
      specialReloadLock = true
      kind.value = targetKind
      specialProgram.value = String(nextProgram)
      await nextTick()
      specialReloadLock = false
      return
    }
    if (kindChanged) kind.value = targetKind
    if (programChanged) specialProgram.value = String(nextProgram)
  },
)
</script>

<template>
  <div>
    <PageHeader
      v-if="!embedded"
      title="Weekly attendance"
      description="Weekly branch Sunday sheets, Bible Study, special programs and conference centre attendance (Prayer, AVS, Conference)."
    >
      <template #actions>
        <UButton
          :to="`/attendance/weekly/print?branch=${branchId}&from=${serviceDate}&to=${serviceDate}`"
          color="neutral"
          variant="outline"
          icon="i-lucide-printer"
          label="Print sheet"
          :disabled="!branchId"
        />
      </template>
    </PageHeader>

    <div v-if="!embedded" class="mb-4 space-y-3">
      <div class="flex gap-1" role="tablist" aria-label="Report or Record">
        <UButton
          to="/attendance?view=report"
          size="sm"
          color="neutral"
          variant="ghost"
          icon="i-lucide-chart-column"
          label="Report"
        />
        <UButton
          to="/attendance/weekly?kind=sunday&capture=1&locked=1"
          size="sm"
          color="primary"
          variant="solid"
          icon="i-lucide-clipboard-plus"
          label="Record"
        />
      </div>
      <nav aria-label="Record sections">
        <div
          class="flex gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
        >
          <NuxtLink
            v-for="entry in recordNavItems"
            :key="entry.id"
            :to="entry.to"
            :aria-current="activeRecordTab === entry.id ? 'page' : undefined"
            :class="[
              'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-sm',
              activeRecordTab === entry.id
                ? 'bg-primary-950 font-medium text-white'
                : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
            ]"
          >
            <UIcon :name="entry.icon" class="size-4" />{{ entry.label }}
          </NuxtLink>
        </div>
      </nav>
    </div>

    <UAlert
      v-if="latestAttendanceAnomaly && showHistory"
      class="mb-4"
      :color="
        latestAttendanceAnomaly.anomaly_direction === 'increase' ? 'warning' : 'error'
      "
      variant="subtle"
      icon="i-lucide-trending-up"
      :title="`Sudden ${latestAttendanceAnomaly.anomaly_direction} in Sunday attendance`"
      :description="`${formatSheetDate(latestAttendanceAnomaly.service_date)} recorded ${latestAttendanceAnomaly.total_attendance} against a recent Sunday average of ${latestAttendanceAnomaly.anomaly_average} (${latestAttendanceAnomaly.anomaly_percent && latestAttendanceAnomaly.anomaly_percent > 0 ? '+' : ''}${latestAttendanceAnomaly.anomaly_percent}%). Check the service breakdown before saving.`"
    />

    <div v-if="probing" class="flex justify-center py-10">
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <!-- PIN gate: no staff session -->
    <UCard v-else-if="!accessVia" class="mx-auto max-w-md">
      <template #header>
        <h2 class="font-semibold">Branch attendance</h2>
      </template>
      <p class="text-sm text-gray-500 dark:text-gray-400">
        Enter your branch/zone unique code and PIN to open the weekly attendance sheet —
        no new code each week. You can submit this week or view past records. A zone code
        can view and submit attendance for any branch in its zone.
      </p>
      <div class="mt-3 space-y-3">
        <div class="flex gap-2" role="tablist" aria-label="Code type">
          <UButton
            size="sm"
            :color="pinMode === 'branch' ? 'primary' : 'neutral'"
            :variant="pinMode === 'branch' ? 'solid' : 'outline'"
            label="Branch code"
            @click="pinMode = 'branch'"
          />
          <UButton
            size="sm"
            :color="pinMode === 'zone' ? 'primary' : 'neutral'"
            :variant="pinMode === 'zone' ? 'solid' : 'outline'"
            label="Zone code"
            @click="pinMode = 'zone'"
          />
        </div>
        <UFormField v-if="pinMode === 'branch'" label="Branch unique code">
          <UInput
            v-model="pinBranchCode"
            placeholder="e.g. OKE-ARO"
            class="w-full uppercase"
            aria-label="Branch unique code"
          />
          <p class="mt-1 text-xs text-gray-500">
            Or pick:
            <EntitySelect
              v-model="pinBranch"
              :items="
                publicBranches.map((b: AccessBranch) => ({ label: b.name, value: b.id }))
              "
              placeholder="Select branch…"
              class="mt-1 w-full"
              aria-label="Branch"
            />
          </p>
        </UFormField>
        <template v-else>
          <UFormField label="Zone unique code">
            <UInput
              v-model="pinZoneCode"
              placeholder="e.g. LAG-NORTH-Z1"
              class="w-full uppercase"
              aria-label="Zone unique code"
            />
            <p class="mt-1 text-xs text-gray-500">
              After unlocking, choose any branch in the zone and any Sunday/past date to
              view or submit attendance.
            </p>
          </UFormField>
        </template>
        <UFormField :label="pinMode === 'zone' ? 'Zone PIN' : 'Branch PIN'">
          <UInput
            v-model="pinValue"
            type="password"
            class="w-full"
            aria-label="Branch PIN"
            @keyup.enter="unlockWithPin"
          />
        </UFormField>
        <UAlert
          v-if="pinError"
          color="error"
          variant="subtle"
          title="Could not unlock"
          :description="pinError"
        />
        <UButton
          block
          icon="i-lucide-lock-open"
          label="Open attendance sheet"
          :loading="pinBusy"
          :disabled="
            (!pinBranch && !pinBranchCode.trim() && pinMode === 'branch') ||
            (pinMode === 'zone' && !pinZoneCode.trim()) ||
            !pinValue
          "
          @click="unlockWithPin"
        />
        <p class="text-xs text-gray-500">
          Staff with a church account can
          <NuxtLink to="/login" class="underline">sign in</NuxtLink> instead.
        </p>
      </div>
    </UCard>

    <template v-else>
      <UCard class="mb-4">
        <div class="flex flex-wrap items-end gap-3">
          <UFormField label="Branch" class="min-w-52 flex-1">
            <EntitySelect
              v-model="branchId"
              :items="
                accessBranches.map((b: AccessBranch) => ({ label: b.name, value: b.id }))
              "
              placeholder="Select branch…"
              class="w-full"
              aria-label="Branch"
              @update:model-value="
                () => {
                  rememberBranch(branchId)
                  refreshCataloguesAndLoad()
                }
              "
            />
          </UFormField>
          <UFormField v-if="!lockedKind && !pastOnly" label="Sheet">
            <USelect
              v-model="kind"
              :items="sheetKindOptions"
              class="w-80"
              aria-label="Sheet type"
            />
          </UFormField>
          <UFormField
            v-if="!pastOnly"
            :label="
              kind === 'bible_study'
                ? 'Wednesday'
                : kind === 'special'
                  ? 'Program date'
                  : kind === 'conference_centre'
                    ? 'Date'
                    : 'Sunday'
            "
          >
            <UInput
              v-model="serviceDate"
              type="date"
              :max="todayIsoDate"
              aria-label="Sheet date"
              @change="handleServiceDateChange"
            />
            <p
              v-if="kind === 'special' && specialDateError"
              class="mt-1 text-xs font-medium text-red-600"
              role="alert"
            >
              {{ specialDateError }}
            </p>
          </UFormField>
          <UFormField v-if="kind === 'special' && !pastOnly" label="Program">
            <USelect
              v-model="specialProgram"
              :items="specialProgramOptions"
              class="w-64"
              aria-label="Special program type"
            />
          </UFormField>
        </div>
        <UFormField
          v-if="kind === 'special' && !pastOnly"
          label="Program note"
          class="mt-3"
        >
          <UInput
            v-model="specialNote"
            placeholder="e.g. Easter Retreat — Ikeja"
            class="w-full"
            aria-label="Special program note"
          />
        </UFormField>
        <div
          v-if="kind === 'special' && !pastOnly"
          class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
        >
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold">
                Financial cost breakdown
                <span v-if="specialIsRetreatRally" class="text-red-600"> *</span>
              </h3>
              <p class="text-xs text-gray-500">
                {{
                  specialIsRetreatRally
                    ? 'Required for Retreats and Rally. Enter every cost bucket; the total is calculated and shown in reports.'
                    : 'Enter each cost submitted with attendance. Total is calculated and shown in programme reports; it can also be edited later.'
                }}
              </p>
            </div>
            <span class="text-sm font-semibold tabular-nums">
              Total cost: {{ costBreakdownTotal.toFixed(2) }}
            </span>
          </div>
          <div class="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            <UFormField
              v-for="key in ATTENDANCE_COST_BREAKDOWN_KEYS"
              :key="key"
              :label="ATTENDANCE_COST_BREAKDOWN_LABELS[key] ?? key"
            >
              <UInput
                v-model="costBreakdown[key]"
                type="number"
                min="0"
                step="0.01"
                class="w-full"
                :aria-label="`${ATTENDANCE_COST_BREAKDOWN_LABELS[key] ?? key} cost`"
              />
            </UFormField>
          </div>
          <p
            v-if="specialIsRetreatRally && costBreakdownTotal <= 0"
            class="mt-2 text-xs font-medium text-red-600"
          >
            Enter the financial cost breakdown (required for Retreats and Rally).
          </p>
        </div>
        <div
          v-if="kind === 'special' && !pastOnly && specialIsRetreatRally"
          class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
        >
          <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="text-sm font-semibold">
                Feedback form template <span class="text-red-600">*</span>
              </h3>
              <p class="text-xs text-gray-500">
                Attach the feedback form to be submitted with this Retreat/Rally record.
              </p>
            </div>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-layout-template"
              label="Manage templates"
              to="/events/feedback-templates"
              target="_blank"
            />
          </div>
          <UFormField label="Feedback template" required>
            <USelect
              v-model="feedbackTemplateId"
              :items="feedbackTemplateOptions"
              placeholder="Choose feedback template"
              class="w-full max-w-md"
            />
          </UFormField>
          <p v-if="!feedbackTemplateId" class="mt-1 text-xs font-medium text-red-600">
            Select a feedback form template.
          </p>
        </div>
        <div
          v-if="kind === 'special' && !pastOnly && (specialIsWedding || specialIsFuneral)"
          class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
        >
          <h3 class="text-sm font-semibold">People details</h3>
          <p class="mb-3 text-xs text-gray-500">
            Select from People or tick “Not a member” to type the name manually.
          </p>
          <div class="grid gap-3 sm:grid-cols-2">
            <div>
              <div class="mb-1 flex items-center justify-between gap-2">
                <span class="text-xs font-medium">{{ specialPrimaryLabel }}</span>
                <label class="flex items-center gap-1 text-xs">
                  <UCheckbox
                    v-model="specialPrimaryNotMember"
                    @update:model-value="
                      (v: boolean | 'indeterminate') => {
                        specialPrimaryNotMember = v === true
                        specialPrimaryPerson = ''
                      }
                    "
                  />
                  Not a member
                </label>
              </div>
              <USelect
                v-if="!specialPrimaryNotMember"
                v-model="specialPrimaryPerson"
                :items="areaMemberOptions"
                placeholder="Select from People"
                class="w-full"
                aria-label="Primary person"
              />
              <UInput
                v-else
                v-model="specialPrimaryName"
                class="w-full"
                placeholder="Type the full name"
                aria-label="Primary person name"
              />
            </div>
            <div>
              <div class="mb-1 flex items-center justify-between gap-2">
                <span class="text-xs font-medium">{{ specialSecondaryLabel }}</span>
                <label class="flex items-center gap-1 text-xs">
                  <UCheckbox
                    v-model="specialSecondaryNotMember"
                    @update:model-value="
                      (v: boolean | 'indeterminate') => {
                        specialSecondaryNotMember = v === true
                        specialSecondaryPerson = ''
                      }
                    "
                  />
                  Not a member
                </label>
              </div>
              <USelect
                v-if="!specialSecondaryNotMember"
                v-model="specialSecondaryPerson"
                :items="areaMemberOptions"
                placeholder="Select from People"
                class="w-full"
                aria-label="Secondary person"
              />
              <UInput
                v-else
                v-model="specialSecondaryName"
                class="w-full"
                placeholder="Type the full name"
                aria-label="Secondary person name"
              />
            </div>
          </div>
          <div
            v-if="specialIsWedding"
            class="mt-3 space-y-2 rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
          >
            <label class="flex items-center gap-2">
              <UCheckbox v-model="specialMarkMarried" />
              Mark linked people as married
            </label>
            <label class="flex items-center gap-2">
              <UCheckbox v-model="specialCreateHousehold" />
              Create / update household for the married couple
            </label>
            <UFormField v-if="specialCreateHousehold" label="Household name (optional)">
              <UInput
                v-model="specialHouseholdName"
                class="w-full"
                placeholder="Defaults to the couple’s names"
              />
            </UFormField>
          </div>
          <div
            v-if="specialIsFuneral"
            class="mt-3 rounded-lg border border-gray-200 p-3 text-sm dark:border-gray-800"
          >
            <label class="flex items-center gap-2">
              <UCheckbox v-model="specialMarkDeceased" />
              Mark linked deceased person as deceased
            </label>
          </div>
        </div>

        <div
          v-if="kind === 'conference_centre'"
          class="mt-3 rounded-lg bg-gray-50 p-3 text-xs text-gray-600 dark:bg-gray-900 dark:text-gray-300"
        >
          Conference centre attendance records <strong>Prayer</strong> (every first
          Saturday), <strong>AVS</strong> and <strong>Conference</strong> — male and
          female only. This is separate from the Teacher’s Conference kiosk check-in.
          <label
            class="mt-2 flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200"
          >
            <UCheckbox v-model="isQuarterlyCombined" aria-label="Quarterly combined" />
            Quarterly combined (area conference)
          </label>
        </div>
      </UCard>

      <div
        v-if="canEditSheet && !embedded"
        class="sticky top-16 z-20 -mx-1 mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-gray-200 bg-white/95 px-3 py-2 shadow-sm backdrop-blur dark:border-gray-800 dark:bg-gray-900/95"
      >
        <p class="text-xs text-gray-500 dark:text-gray-400" aria-live="polite">
          <template v-if="draftSavedAt">
            Draft saved {{ new Date(draftSavedAt).toLocaleTimeString() }}
          </template>
          <template v-else-if="draftRestoredAt">
            Draft restored {{ new Date(draftRestoredAt).toLocaleTimeString() }}
          </template>
          <template v-else>Unsaved changes</template>
        </p>
        <UButton
          icon="i-lucide-save"
          label="Save attendance"
          :loading="saving"
          :disabled="!canEditSheet || saving"
          @click="saveSheet"
        />
      </div>

      <div
        v-if="kind === 'sunday' && !pastOnly && canMarkSundayAllBranches"
        class="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/30"
      >
        <p class="text-xs text-amber-800 dark:text-amber-200">
          Annual camp meeting or area-wide cancellation? Mark this Sunday as not held for
          every active branch.
        </p>
        <UButton
          size="xs"
          color="warning"
          variant="outline"
          icon="i-lucide-calendar-x"
          label="Mark Sunday not held for all branches"
          :loading="markingSundayAllBranches"
          @click="markSundayNotHeldForAllBranches"
        />
      </div>
      <UAlert
        v-if="markSundayAllError"
        class="mb-4"
        color="error"
        variant="subtle"
        title="Could not mark Sunday not held"
        :description="markSundayAllError"
      />
      <UAlert
        v-if="markSundayAllMessage"
        class="mb-4"
        color="success"
        variant="subtle"
        :title="markSundayAllMessage"
      />
      <UAlert
        v-if="pendingDateMove"
        class="mb-4"
        color="info"
        variant="subtle"
        title="Date will move on save"
        :description="`This sheet is currently ${formatSheetDate(loadedSheetDate ?? '')}. Saving will move it to ${formatSheetDate(serviceDate)} and update its linked attendance sessions.`"
      />
      <UAlert
        v-if="saveError"
        class="mb-4"
        color="error"
        variant="subtle"
        title="Could not save"
        :description="saveError"
      />
      <UAlert
        v-if="saveMessage"
        class="mb-4"
        color="success"
        variant="subtle"
        :title="saveMessage"
      />
      <UAlert
        v-if="loadedApprovalStatus === 'pending'"
        class="mb-4"
        color="warning"
        variant="subtle"
        title="Pending admin approval"
        :description="
          loadedApprovalNote ||
          'This sheet is older than one week and is missing attendance or blessings, so an admin must approve it.'
        "
      />

      <UCard v-if="showHistory && lastAttendance" class="mb-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-semibold">Last attendance</h2>
              <p class="text-xs text-gray-500">
                {{ formatSheetDate(lastAttendance.service_date) }} ·
                {{ kindLabel(lastAttendance.kind) }}
              </p>
            </div>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              label="Open last sheet"
              @click="openHistoryRow(lastAttendance)"
            />
          </div>
        </template>
        <dl class="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">
              Total attendance
            </dt>
            <dd class="mt-0.5 text-lg font-semibold tabular-nums">
              {{ lastAttendance.total_attendance }}
            </dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Blessings</dt>
            <dd class="mt-0.5 text-lg font-semibold tabular-nums">
              {{ lastAttendance.blessings_total }}
            </dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Newcomers</dt>
            <dd class="mt-0.5 text-lg font-semibold tabular-nums">
              {{ lastAttendance.newcomers_total }}
            </dd>
          </div>
          <div>
            <dt class="text-xs uppercase tracking-wide text-gray-500">Services</dt>
            <dd class="mt-0.5 text-lg font-semibold tabular-nums">
              {{ lastAttendance.services_count }}
            </dd>
          </div>
        </dl>
      </UCard>

      <UCard v-if="showHistory" class="mb-4">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 class="font-semibold">Past attendance</h2>
              <p class="text-xs text-gray-500">
                Saved sheets for the selected branch. Open any record to view or update
                it.
              </p>
            </div>
            <UButton
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-refresh-cw"
              label="Refresh"
              :loading="historyLoading"
              @click="loadHistory"
            />
          </div>
        </template>
        <p
          v-if="historyLoading"
          role="status"
          aria-live="polite"
          class="text-sm text-gray-500"
        >
          Loading past records…
        </p>
        <p v-else-if="historyError" class="text-sm text-red-600">{{ historyError }}</p>
        <p v-else-if="historyRows.length === 0" class="text-sm text-gray-500">
          No saved attendance yet for this branch.
        </p>
        <div v-else class="overflow-x-auto">
          <table v-table-standard class="min-w-full text-left text-sm">
            <thead>
              <tr
                class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th class="px-2 py-1.5 font-medium">Date</th>
                <th class="px-2 py-1.5 font-medium">Sheet</th>
                <th class="px-2 py-1.5 font-medium">Total</th>
                <th class="px-2 py-1.5 font-medium">Blessings</th>
                <th class="px-2 py-1.5 font-medium">Newcomers</th>
                <th class="px-2 py-1.5 font-medium">Details</th>
                <th class="px-2 py-1.5 font-medium">Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in historyRows" :key="row.id">
                <td class="px-2 py-2 font-medium tabular-nums">
                  {{ formatSheetDate(row.service_date) }}
                  <UBadge
                    v-if="row.approval_status === 'pending'"
                    color="warning"
                    variant="subtle"
                    size="xs"
                    class="ml-1"
                  >
                    Pending approval
                  </UBadge>
                  <UBadge
                    v-if="row.is_quarterly_combined"
                    color="info"
                    variant="subtle"
                    size="xs"
                    class="ml-1"
                  >
                    Quarterly combined
                  </UBadge>
                </td>
                <td class="px-2 py-2">{{ kindLabel(row.kind) }}</td>
                <td class="px-2 py-2 tabular-nums">
                  {{ row.total_attendance }}
                  <UBadge
                    v-if="row.anomaly_direction"
                    :color="row.anomaly_direction === 'increase' ? 'warning' : 'error'"
                    variant="subtle"
                    size="xs"
                    class="ml-1"
                  >
                    {{ row.anomaly_direction === 'increase' ? '↑' : '↓' }}
                    {{ Math.abs(row.anomaly_percent ?? 0) }}%
                  </UBadge>
                </td>
                <td class="px-2 py-2 tabular-nums">{{ row.blessings_total }}</td>
                <td class="px-2 py-2 tabular-nums">{{ row.newcomers_total }}</td>
                <td class="px-2 py-2 text-xs text-gray-500">
                  {{ historyDetail(row) }}
                </td>
                <td class="px-2 py-2">
                  <div class="flex flex-wrap items-center gap-1">
                    <UButton
                      size="xs"
                      color="neutral"
                      variant="outline"
                      label="Open"
                      :aria-label="`Open ${kindLabel(row.kind)} for ${formatSheetDate(row.service_date)}`"
                      @click="openHistoryRow(row)"
                    />
                    <UButton
                      v-if="canApproveAttendance && row.approval_status === 'pending'"
                      size="xs"
                      color="primary"
                      variant="outline"
                      label="Approve"
                      :aria-label="`Approve ${kindLabel(row.kind)} for ${formatSheetDate(row.service_date)}`"
                      @click="approveHistoryRow(row)"
                    />
                    <UButton
                      v-if="canDeleteAttendance"
                      size="xs"
                      color="error"
                      variant="outline"
                      icon="i-lucide-trash-2"
                      label="Delete"
                      :aria-label="`Delete ${kindLabel(row.kind)} for ${formatSheetDate(row.service_date)}`"
                      @click="askDeleteHistoryRow(row)"
                    />
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <template v-if="!pastOnly || editingHistory">
        <div
          v-if="loadingSheet"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="flex justify-center py-8"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>

        <div v-else class="space-y-4">
          <UCard v-if="kind === 'conference_centre' && selectedIsConferenceBranch">
            <template #header>
              <div class="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 class="font-semibold">
                    Conference attendance list
                    <span v-if="conferenceRoster?.centre_name">
                      — {{ conferenceRoster.centre_name }} centre</span
                    >
                  </h2>
                  <p v-if="conferenceRoster" class="text-xs text-gray-500">
                    Teachers, ministers, pastors and AVS workers from connected branches:
                    <strong>{{ rosterConnectedNames() }}</strong
                    >. Add a worker from another centre below if they are joining this
                    conference.
                  </p>
                  <p class="mt-1 text-xs text-gray-600 dark:text-gray-300">
                    Manual usher: Teachers M/F
                    {{ conferenceCrosscheck.manual.teachersMale }}/{{
                      conferenceCrosscheck.manual.teachersFemale
                    }}
                    · AVS M/F {{ conferenceCrosscheck.manual.avsMale }}/{{
                      conferenceCrosscheck.manual.avsFemale
                    }}
                    — Roster present: Teachers M/F
                    {{ conferenceCrosscheck.roster.teachersMale }}/{{
                      conferenceCrosscheck.roster.teachersFemale
                    }}
                    · AVS M/F {{ conferenceCrosscheck.roster.avsMale }}/{{
                      conferenceCrosscheck.roster.avsFemale
                    }}
                  </p>
                </div>
                <UBadge color="info" variant="subtle">Person-level roster</UBadge>
              </div>
            </template>
            <p
              v-if="rosterLoading"
              role="status"
              aria-live="polite"
              class="text-sm text-gray-500"
            >
              Loading roster…
            </p>
            <UAlert
              v-else-if="rosterError"
              color="error"
              variant="subtle"
              title="Could not load roster"
              :description="rosterError"
            />
            <template v-else>
              <div class="mb-3 flex flex-wrap items-end gap-2">
                <UFormField
                  label="Add worker from another centre"
                  class="min-w-56 flex-1"
                >
                  <UInput
                    v-model="guestSearch"
                    placeholder="Search name…"
                    class="w-full"
                    aria-label="Search worker from another centre"
                    @keyup.enter="searchGuests"
                  />
                </UFormField>
                <UButton
                  icon="i-lucide-search"
                  label="Search"
                  :loading="guestSearching"
                  @click="searchGuests"
                />
              </div>
              <p v-if="guestMessage" class="mb-2 text-xs text-gray-500">
                {{ guestMessage }}
              </p>
              <div
                v-if="guestResults.length > 0"
                class="mb-3 rounded-lg border border-gray-200 p-2 text-sm dark:border-gray-800"
              >
                <p
                  class="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500"
                >
                  Search results — add as guest
                </p>
                <div
                  v-for="person in guestResults"
                  :key="person.person"
                  class="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 py-1.5 first:border-t-0 dark:border-gray-800"
                >
                  <span>
                    <strong>{{ person.name }}</strong>
                    <span class="text-xs text-gray-500">
                      · {{ person.branch_name ?? '—' }}
                      <span v-if="person.guest_centre">
                        · {{ person.guest_centre }} centre</span
                      >
                      · {{ rosterRoles(person) }}
                    </span>
                  </span>
                  <UButton
                    size="xs"
                    icon="i-lucide-user-plus"
                    label="Add guest"
                    @click="addGuest(person)"
                  />
                </div>
              </div>
              <p v-if="rosterRows.length === 0" class="text-sm text-gray-500">
                No teachers, ministers, pastors or AVS workers found for the connected
                branches. Use the search above to add a guest from another centre.
              </p>
              <div v-else class="overflow-x-auto">
                <table v-table-standard class="min-w-full text-left text-sm">
                  <thead>
                    <tr
                      class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
                    >
                      <th class="px-2 py-1.5 font-medium">Person</th>
                      <th class="px-2 py-1.5 font-medium">Home branch</th>
                      <th class="px-2 py-1.5 font-medium">Present</th>
                      <th class="px-2 py-1.5 font-medium">Absence reason</th>
                      <th class="px-2 py-1.5 font-medium">Note</th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
                    <tr v-for="row in sortedRosterRows" :key="row.person">
                      <td class="px-2 py-2">
                        <span class="font-medium">{{ row.name }}</span>
                        <UBadge
                          v-if="row.is_guest"
                          color="info"
                          variant="subtle"
                          size="xs"
                          class="ml-1"
                        >
                          Guest{{ row.guest_centre ? ` from ${row.guest_centre}` : '' }}
                        </UBadge>
                        <UBadge
                          v-if="rosterUnavailableReason(row) === 'disciplined'"
                          color="error"
                          variant="subtle"
                          size="xs"
                          class="ml-1"
                        >
                          On discipline
                        </UBadge>
                        <UBadge
                          v-else-if="rosterUnavailableReason(row) === 'transferred'"
                          color="warning"
                          variant="subtle"
                          size="xs"
                          class="ml-1"
                        >
                          Transferred out
                        </UBadge>
                        <p class="text-xs text-gray-500">{{ rosterRoles(row) }}</p>
                      </td>
                      <td class="px-2 py-2 text-xs text-gray-600 dark:text-gray-300">
                        {{ row.branch_name ?? '—' }}
                      </td>
                      <td class="px-2 py-2">
                        <input
                          type="checkbox"
                          class="size-5 accent-primary-600 disabled:cursor-not-allowed disabled:opacity-50"
                          :checked="row.mark_status === 'present'"
                          :disabled="isRosterUnavailable(row)"
                          :aria-label="`${row.name} present`"
                          :title="
                            rosterUnavailableReason(row) === 'disciplined'
                              ? 'On discipline — check-in is disabled'
                              : rosterUnavailableReason(row) === 'transferred'
                                ? 'Transferred out — check-in is disabled'
                                : 'Mark present'
                          "
                          @change="setPresentFromEvent(row, $event)"
                        />
                      </td>
                      <td class="px-2 py-2">
                        <USelect
                          v-if="
                            !isRosterUnavailable(row) && row.mark_status !== 'present'
                          "
                          :model-value="row.mark_status"
                          :items="rosterStatusOptions"
                          size="xs"
                          class="w-40"
                          :aria-label="`${row.name} absence reason`"
                          @update:model-value="
                            (value: string | number) =>
                              setRosterStatus(row, String(value))
                          "
                        />
                        <span
                          v-else-if="row.mark_status === 'present'"
                          class="text-xs text-green-700 dark:text-green-300"
                        >
                          Checked in
                        </span>
                        <span v-else class="text-xs text-amber-700 dark:text-amber-300">
                          {{
                            rosterUnavailableReason(row) === 'disciplined'
                              ? 'On discipline — no attendance'
                              : 'Transferred out — no attendance'
                          }}
                        </span>
                      </td>
                      <td class="px-2 py-2">
                        <UInput
                          v-if="!isRosterUnavailable(row)"
                          v-model="row.mark_note"
                          size="xs"
                          placeholder="Optional note"
                          class="w-44"
                          :aria-label="`${row.name} note`"
                        />
                        <span v-else class="text-xs text-gray-500">
                          {{ row.mark_note || '—' }}
                        </span>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </UCard>

          <UCard v-for="service in services" :key="service.service_key">
            <template #header>
              <div class="flex flex-wrap items-center gap-3">
                <h2 class="font-semibold">{{ service.label }}</h2>
                <span class="ms-auto flex flex-wrap items-center gap-4 text-sm">
                  <label
                    v-if="service.service_key === 'devotional_adults'"
                    class="flex items-center gap-1.5"
                  >
                    <UCheckbox
                      :model-value="service.extended === true"
                      aria-label="Extended Sunday School"
                      @update:model-value="
                        (v: boolean | 'indeterminate') => setExtended(service, v === true)
                      "
                    />
                    Extended Sunday School
                  </label>
                  <label
                    v-if="service.service_key === 'sunday_school'"
                    class="flex items-center gap-1.5"
                  >
                    <UCheckbox
                      :model-value="service.central_class === true"
                      aria-label="Central Sunday School class"
                      @update:model-value="
                        (v: boolean | 'indeterminate') =>
                          setCentralSundaySchool(service, v)
                      "
                    />
                    Central class (Adults &amp; Children)
                  </label>
                  <label
                    v-if="service.service_key === 'elementary'"
                    class="flex items-center gap-1.5"
                  >
                    <UCheckbox
                      :model-value="service.combined_class === true"
                      aria-label="Combined Elementary class"
                      @update:model-value="
                        (v: boolean | 'indeterminate') =>
                          setCombinedElementary(service, v)
                      "
                    />
                    Combined class
                  </label>
                  <label
                    v-if="service.service_key === 'revival'"
                    class="flex items-center gap-1.5"
                  >
                    <UCheckbox
                      v-model="service.young_people_service"
                      aria-label="Young People Service"
                    />
                    Young People Service
                  </label>
                  <label class="flex items-center gap-1.5">
                    <UCheckbox
                      v-model="service.held"
                      :disabled="service.extended === true"
                      aria-label="Service was held"
                    />
                    Held
                  </label>
                  <template v-if="kind !== 'conference_centre'">
                    <label class="flex items-center gap-1.5">
                      <UCheckbox
                        v-model="service.is_special"
                        aria-label="Mark as special service"
                      />
                      Special service
                    </label>
                    <UInput
                      v-if="service.is_special"
                      v-model="service.special_note"
                      placeholder="Topic / theme / names"
                      class="w-56"
                      :aria-label="`Topic, theme or names for ${service.label}`"
                    />
                  </template>
                  <span class="tabular-nums font-semibold">
                    Total {{ service.held ? serviceTotal(service) : '—' }}
                  </span>
                  <span
                    v-if="service.service_key === 'special' && specialIsRetreatRally"
                    class="text-xs text-gray-500"
                  >
                    Morning
                    {{ serviceCategoryTotal(service, MORNING_CATEGORIES) }} · Afternoon
                    {{ serviceCategoryTotal(service, AFTERNOON_CATEGORIES) }}
                  </span>
                </span>
              </div>
            </template>

            <div
              v-if="
                !service.extended &&
                ['devotional_children', 'devotional_adults', 'revival'].includes(
                  service.service_key,
                )
              "
              class="mb-3 grid gap-3 sm:grid-cols-2"
            >
              <UFormField label="Preacher's name">
                <UInput
                  v-model="service.preacher_name"
                  class="w-full"
                  placeholder="Who preached?"
                  :aria-label="`${service.label} preacher name`"
                />
              </UFormField>
              <UFormField label="Topic">
                <UInput
                  v-model="service.sermon_topic"
                  class="w-full"
                  placeholder="Topic / theme"
                  :aria-label="`${service.label} topic`"
                />
              </UFormField>
            </div>
            <div
              v-if="
                ['sunday_school', 'elementary', 'afternoon_sunday_school'].includes(
                  service.service_key,
                )
              "
              class="mb-3 grid gap-3 sm:grid-cols-2"
            >
              <UFormField label="Lesson number">
                <UInput
                  v-model="service.lesson_number"
                  class="w-full"
                  placeholder="e.g. Lesson 12"
                  :aria-label="`${service.label} lesson number`"
                />
              </UFormField>
              <UFormField label="Lesson title">
                <UInput
                  v-model="service.lesson_title"
                  class="w-full"
                  placeholder="Lesson title / theme"
                  :aria-label="`${service.label} lesson title`"
                />
              </UFormField>
            </div>
            <div
              v-if="service.service_key === 'youth'"
              class="mb-3 grid gap-3 sm:grid-cols-2"
            >
              <UFormField label="Theme">
                <UInput
                  v-model="service.youth_theme"
                  class="w-full"
                  placeholder="Youth service theme"
                  :aria-label="`${service.label} theme`"
                />
              </UFormField>
              <UFormField label="Anchor">
                <UInput
                  v-model="service.youth_anchor"
                  class="w-full"
                  placeholder="Anchor scripture / text"
                  :aria-label="`${service.label} anchor`"
                />
              </UFormField>
            </div>

            <p v-if="service.extended" class="text-sm text-gray-500">
              Extended Sunday School — this service shares the Sunday School attendance
              above; no separate Devotional counts.
            </p>
            <p v-else-if="!service.held" class="text-sm text-gray-500">
              Marked as not held this week — no counts needed.
            </p>
            <div v-else class="overflow-x-auto">
              <table v-table-standard class="min-w-full text-sm">
                <thead>
                  <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                    <th class="px-2 py-1.5 font-medium">
                      {{
                        service.service_key === 'prayer_room'
                          ? 'Time'
                          : service.service_key === 'bible_study'
                            ? 'Centre'
                            : service.service_key === 'sunday_school'
                              ? service.central_class
                                ? 'Group'
                                : 'Class'
                              : service.service_key === 'elementary'
                                ? service.combined_class
                                  ? 'Group'
                                  : 'Class'
                                : kind === 'conference_centre'
                                  ? 'Event'
                                  : 'Group'
                      }}
                    </th>
                    <th class="px-2 py-1.5 font-medium">Male</th>
                    <th class="px-2 py-1.5 font-medium">Female</th>
                    <th class="px-2 py-1.5 font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="row in service.rows"
                    :key="`${service.service_key}:${row.category}`"
                    class="border-t border-gray-100 dark:border-gray-800"
                  >
                    <td class="px-2 py-1.5 font-medium">{{ row.label }}</td>
                    <td class="px-2 py-1.5">
                      <UInput
                        :model-value="row.male"
                        type="number"
                        min="0"
                        class="w-24"
                        :disabled="row.total !== ''"
                        :aria-label="`${service.label} ${row.label} male`"
                        @update:model-value="
                          (v: string | number) => {
                            row.male = String(v ?? '')
                            if (row.male !== '') row.total = ''
                          }
                        "
                      />
                    </td>
                    <td class="px-2 py-1.5">
                      <UInput
                        :model-value="row.female"
                        type="number"
                        min="0"
                        class="w-24"
                        :disabled="row.total !== ''"
                        :aria-label="`${service.label} ${row.label} female`"
                        @update:model-value="
                          (v: string | number) => {
                            row.female = String(v ?? '')
                            if (row.female !== '') row.total = ''
                          }
                        "
                      />
                    </td>
                    <td class="px-2 py-1.5">
                      <UInput
                        :model-value="
                          row.male !== '' || row.female !== ''
                            ? String(rowTotal(row))
                            : row.total
                        "
                        type="number"
                        min="0"
                        class="w-24"
                        :readonly="row.male !== '' || row.female !== ''"
                        :aria-label="`${service.label} ${row.label} total`"
                        @update:model-value="
                          (v: string | number) => {
                            if (row.male === '' && row.female === '')
                              row.total = String(v ?? '')
                          }
                        "
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <!-- Custom Sunday School class rows -->
            <div
              v-if="
                service.service_key === 'sunday_school' &&
                service.held &&
                !service.central_class
              "
              class="mt-3 border-t border-gray-100 pt-3 dark:border-gray-800"
            >
              <p class="mb-2 text-xs font-bold uppercase tracking-wide text-gray-500">
                Custom class rows
              </p>
              <div
                v-for="custom in customSsRows"
                :key="custom.uid"
                class="mb-2 flex flex-wrap items-end gap-2"
              >
                <UFormField label="Level">
                  <USelect
                    v-model="custom.level"
                    :items="SS_LEVEL_OPTIONS"
                    class="w-32"
                    :aria-label="`Custom class level ${custom.uid}`"
                    @update:model-value="syncCustomSsRows"
                  />
                </UFormField>
                <UFormField label="Age group">
                  <UInput
                    v-model="custom.ageGroup"
                    placeholder="e.g. 2–4"
                    class="w-28"
                    :aria-label="`Custom class age group ${custom.uid}`"
                    @update:model-value="syncCustomSsRows"
                  />
                </UFormField>
                <UFormField label="Gender">
                  <USelect
                    v-model="custom.gender"
                    :items="SS_GENDER_OPTIONS"
                    class="w-40"
                    :aria-label="`Custom class gender ${custom.uid}`"
                    @update:model-value="syncCustomSsRows"
                  />
                </UFormField>
                <UFormField label="Language">
                  <USelect
                    v-model="custom.language"
                    :items="SS_LANGUAGE_OPTIONS"
                    class="w-36"
                    :aria-label="`Custom class language ${custom.uid}`"
                    @update:model-value="syncCustomSsRows"
                  />
                </UFormField>
                <span class="pb-2 text-xs text-gray-500">{{
                  customSsLabel(custom)
                }}</span>
                <UButton
                  size="xs"
                  color="error"
                  variant="ghost"
                  icon="i-lucide-trash-2"
                  :aria-label="`Remove custom class row ${customSsLabel(custom)}`"
                  @click="removeCustomSsRow(custom.uid)"
                />
              </div>
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-plus"
                label="Add class row"
                @click="addCustomSsRow"
              />
              <p class="mt-1 text-xs text-gray-500">
                Sunday School still needs at least one class row with figures, besides
                Teachers.
              </p>
            </div>
          </UCard>

          <UCard v-if="showBlessings">
            <template #header>
              <h2 class="font-semibold">Blessings</h2>
              <p class="text-xs text-gray-500">
                Record salvations, sanctification, Holy Ghost baptism, healing and
                re-anointing alongside this attendance.
              </p>
            </template>
            <div class="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-7">
              <UFormField label="Salvation">
                <UInput
                  v-model="blessings.salvation"
                  type="number"
                  min="0"
                  class="w-full"
                  aria-label="Salvation count"
                />
              </UFormField>
              <UFormField label="Sanctification">
                <UInput
                  v-model="blessings.sanctification"
                  type="number"
                  min="0"
                  class="w-full"
                  aria-label="Sanctification count"
                />
              </UFormField>
              <UFormField label="Baptism Holy Ghost">
                <UInput
                  v-model="blessings.baptism_holy_ghost"
                  type="number"
                  min="0"
                  class="w-full"
                  aria-label="Baptism of the Holy Ghost count"
                />
              </UFormField>
              <UFormField label="Healing">
                <UInput
                  v-model="blessings.healing"
                  type="number"
                  min="0"
                  class="w-full"
                  aria-label="Healing count"
                />
              </UFormField>
              <UFormField label="Re-anointing">
                <UInput
                  v-model="blessings.reanointing"
                  type="number"
                  min="0"
                  class="w-full"
                  aria-label="Re-anointing count"
                />
              </UFormField>
              <UFormField label="Others">
                <UInput
                  v-model="blessings.other_count"
                  type="number"
                  min="0"
                  class="w-full"
                  aria-label="Other blessings count"
                />
              </UFormField>
              <UFormField label="Total">
                <p class="py-2 text-lg font-bold tabular-nums">{{ blessingsTotal }}</p>
              </UFormField>
            </div>
          </UCard>

          <UCard v-if="kind === 'sunday'" data-testid="child-dedications">
            <template #header>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 class="font-semibold">Child dedications — Devotional Service</h2>
                  <p class="text-xs text-gray-500">
                    Record the child or children (twins/triplets), date of birth, gender
                    and parents. Select parents from People or tick “Not a member” to type
                    a name. Shown as an addition in Reports, never in headcounts.
                  </p>
                </div>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-plus"
                  label="Add dedication"
                  @click="addChildDedicationEntry"
                />
              </div>
            </template>
            <p v-if="childDedications.length === 0" class="text-sm text-gray-500">
              No child dedications recorded for this Sunday.
            </p>
            <div v-else class="space-y-4">
              <div
                v-for="(entry, dedIndex) in childDedications"
                :key="entry.id ?? `ded-${dedIndex}`"
                class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
              >
                <div class="grid gap-3 sm:grid-cols-3">
                  <UFormField label="Date of birth" required>
                    <UInput
                      v-model="entry.date_of_birth"
                      type="date"
                      class="w-full"
                      :aria-label="`Dedication ${dedIndex + 1} date of birth`"
                    />
                  </UFormField>
                  <div>
                    <div class="mb-1 flex items-center justify-between gap-2">
                      <span class="text-xs font-medium">Father</span>
                      <label class="flex items-center gap-1 text-xs">
                        <UCheckbox
                          :model-value="entry.father_not_member"
                          @update:model-value="
                            (v: boolean | 'indeterminate') => {
                              entry.father_not_member = v === true
                              entry.father_person = ''
                            }
                          "
                        />
                        Not a member
                      </label>
                    </div>
                    <USelect
                      v-if="!entry.father_not_member"
                      :model-value="entry.father_person"
                      :items="memberOptions"
                      placeholder="Select father from People"
                      class="w-full"
                      :aria-label="`Dedication ${dedIndex + 1} father`"
                      @update:model-value="
                        (v: string) =>
                          setDedicationParent(entry, 'father', String(v || ''))
                      "
                    />
                    <UInput
                      v-else
                      v-model="entry.father_name"
                      placeholder="Father’s full name"
                      class="w-full"
                      :aria-label="`Dedication ${dedIndex + 1} father name`"
                    />
                  </div>
                  <div>
                    <div class="mb-1 flex items-center justify-between gap-2">
                      <span class="text-xs font-medium">Mother</span>
                      <label class="flex items-center gap-1 text-xs">
                        <UCheckbox
                          :model-value="entry.mother_not_member"
                          @update:model-value="
                            (v: boolean | 'indeterminate') => {
                              entry.mother_not_member = v === true
                              entry.mother_person = ''
                            }
                          "
                        />
                        Not a member
                      </label>
                    </div>
                    <USelect
                      v-if="!entry.mother_not_member"
                      :model-value="entry.mother_person"
                      :items="memberOptions"
                      placeholder="Select mother from People"
                      class="w-full"
                      :aria-label="`Dedication ${dedIndex + 1} mother`"
                      @update:model-value="
                        (v: string) =>
                          setDedicationParent(entry, 'mother', String(v || ''))
                      "
                    />
                    <UInput
                      v-else
                      v-model="entry.mother_name"
                      placeholder="Mother’s full name"
                      class="w-full"
                      :aria-label="`Dedication ${dedIndex + 1} mother name`"
                    />
                  </div>
                </div>
                <div class="mt-3 space-y-2">
                  <div
                    v-for="(child, childIndex) in entry.children"
                    :key="childIndex"
                    class="grid gap-2 sm:grid-cols-[1fr_10rem_auto] sm:items-end"
                  >
                    <UFormField
                      :label="`Child ${childIndex + 1} name${entry.children.length > 1 ? ' (multiple birth)' : ''}`"
                      required
                    >
                      <UInput
                        v-model="child.name"
                        class="w-full"
                        :aria-label="`Dedication ${dedIndex + 1} child ${childIndex + 1} name`"
                      />
                    </UFormField>
                    <UFormField label="Gender" required>
                      <USelect
                        v-model="child.gender"
                        :items="[
                          { label: 'Male', value: 'male' },
                          { label: 'Female', value: 'female' },
                        ]"
                        class="w-full"
                        :aria-label="`Dedication ${dedIndex + 1} child ${childIndex + 1} gender`"
                      />
                    </UFormField>
                    <UButton
                      v-if="entry.children.length > 1"
                      size="xs"
                      color="error"
                      variant="ghost"
                      icon="i-lucide-trash-2"
                      :aria-label="`Remove child ${childIndex + 1}`"
                      @click="removeDedicationChild(entry, childIndex)"
                    />
                  </div>
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-plus"
                    label="Add twin / triplet"
                    @click="addDedicationChild(entry)"
                  />
                </div>
                <div class="mt-3 flex justify-end">
                  <UButton
                    size="xs"
                    color="error"
                    variant="ghost"
                    label="Remove dedication"
                    @click="removeChildDedicationEntry(dedIndex)"
                  />
                </div>
              </div>
            </div>
          </UCard>

          <UCard v-if="kind !== 'bible_study'" data-testid="newcomers-bio">
            <template #header>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 class="font-semibold">Newcomers — bio details</h2>
                  <p class="text-xs text-gray-500">
                    Capture each newcomer’s details for follow-up (saved to the visitors
                    register — not a manual count).
                  </p>
                </div>
                <UButton
                  size="xs"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-user-plus"
                  label="Add newcomer"
                  @click="addNewcomerEntry"
                />
              </div>
            </template>
            <p v-if="newcomers.length === 0" class="text-sm text-gray-500">
              No newcomers recorded for this date yet.
            </p>
            <div v-else class="space-y-3">
              <div
                v-for="(entry, index) in newcomers"
                :key="entry.id ?? `new-${index}`"
                class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
              >
                <div class="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <UFormField label="First name" required>
                    <UInput
                      v-model="entry.visitor_first_name"
                      class="w-full"
                      :aria-label="`Newcomer ${index + 1} first name`"
                    />
                  </UFormField>
                  <UFormField label="Last name" required>
                    <UInput
                      v-model="entry.visitor_last_name"
                      class="w-full"
                      :aria-label="`Newcomer ${index + 1} last name`"
                    />
                  </UFormField>
                  <UFormField label="Phone">
                    <UInput
                      v-model="entry.phone"
                      class="w-full"
                      :aria-label="`Newcomer ${index + 1} phone`"
                    />
                  </UFormField>
                  <UFormField label="Email">
                    <UInput
                      v-model="entry.email"
                      class="w-full"
                      :aria-label="`Newcomer ${index + 1} email`"
                    />
                  </UFormField>
                  <UFormField label="Age group">
                    <USelect
                      v-model="entry.age_group"
                      :items="newcomerAgeOptions"
                      class="w-full"
                      :aria-label="`Newcomer ${index + 1} age group`"
                    />
                  </UFormField>
                  <UFormField label="Address" class="sm:col-span-2 lg:col-span-2">
                    <UInput
                      v-model="entry.address"
                      class="w-full"
                      :aria-label="`Newcomer ${index + 1} address`"
                    />
                  </UFormField>
                  <UFormField label="Notes" class="sm:col-span-2 lg:col-span-4">
                    <UInput
                      v-model="entry.notes"
                      class="w-full"
                      :aria-label="`Newcomer ${index + 1} notes`"
                    />
                  </UFormField>
                </div>
                <div v-if="!entry.id" class="mt-2 flex justify-end">
                  <UButton
                    size="xs"
                    color="error"
                    variant="ghost"
                    label="Remove"
                    @click="removeNewcomerEntry(index)"
                  />
                </div>
              </div>
            </div>
            <p class="mt-2 text-xs text-gray-500">
              Total newcomers this date: <strong>{{ totalNewcomers }}</strong>
            </p>
          </UCard>

          <!-- Bible Study sections (previous Wednesday on Sunday sheets) -->
          <UCard v-if="kind === 'sunday' || kind === 'bible_study'">
            <template #header>
              <div class="flex flex-wrap items-center justify-between gap-2">
                <h2 class="font-semibold">
                  Bible Study —
                  {{
                    kind === 'bible_study'
                      ? formatSheetDate(serviceDate)
                      : formatSheetDate(previousWednesdayIso(serviceDate))
                  }}
                </h2>
                <span class="text-sm font-medium">
                  {{ bibleCompletedCount }}/{{ bibleSections.length }} centres completed
                </span>
              </div>
            </template>
            <div class="mb-3 flex flex-wrap items-center gap-2">
              <UButton
                v-if="kind === 'sunday'"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-external-link"
                label="Open Wednesday sheet"
                @click="openBibleStudySheet"
              />
              <UButton
                size="xs"
                color="neutral"
                variant="outline"
                label="Mark whole day not held"
                @click="markBibleWholeDayNotHeld"
              />
              <label
                v-if="inactiveBibleCentreCount > 0"
                class="flex items-center gap-1.5 text-sm"
              >
                <UCheckbox
                  :model-value="showInactiveBibleCentres"
                  aria-label="Show inactive Bible Study centres"
                  @update:model-value="setShowInactiveBibleCentres"
                />
                Show inactive centres ({{ inactiveBibleCentreCount }})
              </label>
              <span
                v-if="!bibleComplete"
                class="text-sm text-amber-600 dark:text-amber-400"
              >
                Fill each centre (or mark it not held) to complete the week’s Bible Study.
              </span>
            </div>
            <div
              v-for="section in bibleSections"
              :key="section.centre_id ?? 'church'"
              class="mb-4"
            >
              <div class="mb-1 flex items-center gap-3">
                <h3 class="text-sm font-bold">{{ section.label }}</h3>
                <UBadge
                  v-if="section.status && section.status !== 'active'"
                  color="neutral"
                  variant="subtle"
                  size="xs"
                >
                  Inactive
                </UBadge>
                <label class="flex items-center gap-1.5 text-sm">
                  <UCheckbox
                    v-model="section.held"
                    :aria-label="`${section.label} held`"
                  />
                  Held
                </label>
                <span v-if="!section.held" class="text-xs text-gray-500"
                  >Not held — no counts needed.</span
                >
              </div>
              <table v-table-standard v-if="section.held" class="min-w-full text-sm">
                <thead>
                  <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                    <th class="px-2 py-1.5 font-medium">Group</th>
                    <th class="px-2 py-1.5 font-medium">Male</th>
                    <th class="px-2 py-1.5 font-medium">Female</th>
                    <th class="px-2 py-1.5 font-medium">Total</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="row in section.rows"
                    :key="`${section.centre_id ?? 'church'}:${row.category}`"
                    class="border-t border-gray-100 dark:border-gray-800"
                  >
                    <td class="px-2 py-1.5 font-medium">{{ row.label }}</td>
                    <td class="px-2 py-1.5">
                      <UInput
                        :model-value="row.male"
                        type="number"
                        min="0"
                        class="w-24"
                        :disabled="row.total !== ''"
                        :aria-label="`${section.label} ${row.label} male`"
                        @update:model-value="
                          (v: string | number) => {
                            row.male = String(v ?? '')
                            if (row.male !== '') row.total = ''
                          }
                        "
                      />
                    </td>
                    <td class="px-2 py-1.5">
                      <UInput
                        :model-value="row.female"
                        type="number"
                        min="0"
                        class="w-24"
                        :disabled="row.total !== ''"
                        :aria-label="`${section.label} ${row.label} female`"
                        @update:model-value="
                          (v: string | number) => {
                            row.female = String(v ?? '')
                            if (row.female !== '') row.total = ''
                          }
                        "
                      />
                    </td>
                    <td class="px-2 py-1.5">
                      <UInput
                        :model-value="
                          row.male !== '' || row.female !== ''
                            ? String(rowTotal(row))
                            : row.total
                        "
                        type="number"
                        min="0"
                        class="w-24"
                        :readonly="row.male !== '' || row.female !== ''"
                        :aria-label="`${section.label} ${row.label} total`"
                        @update:model-value="
                          (v: string | number) => {
                            if (row.male === '' && row.female === '')
                              row.total = String(v ?? '')
                          }
                        "
                      />
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </UCard>

          <UCard v-if="kind === 'sunday'">
            <template #header>
              <h2 class="font-semibold">Before you save — weekly checks</h2>
            </template>
            <div class="space-y-2 text-sm">
              <p>
                Previous Wednesday Bible Study:
                <strong
                  >{{ bibleCompletedCount }}/{{ bibleSections.length }} centres
                  completed</strong
                >
                <span v-if="bibleComplete" class="text-green-700 dark:text-green-300"
                  >(submitted)</span
                >
                <span v-else class="text-amber-600 dark:text-amber-400"
                  >(not yet complete)</span
                >
              </p>
              <p>
                Total newcomers this Sunday:
                <strong class="tabular-nums">{{ totalNewcomers }}</strong>
              </p>
              <div
                v-if="selectedIsConferenceBranch"
                class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
              >
                <p class="font-medium">
                  Teacher’s Conference — official markers register
                </p>
                <p class="text-xs text-gray-500">
                  Manual conference attendance is kept alongside the register for
                  crosscheck.
                </p>
                <label class="mt-2 flex items-center gap-2 text-sm">
                  <UCheckbox
                    v-model="teachersConferenceManualSubmitted"
                    aria-label="Manual Teacher's Conference attendance submitted"
                  />
                  Manual conference attendance submitted (crosscheck)
                </label>
                <p
                  v-if="teachersConferenceSubmitted"
                  class="text-sm text-green-700 dark:text-green-300"
                >
                  Register:
                  <strong>{{ teachersConferencePresent ?? 0 }}</strong> marked present
                  <span v-if="teachersConferenceDate">
                    on {{ formatSheetDate(teachersConferenceDate) }}</span
                  >.
                </p>
                <p v-else class="text-sm text-amber-600 dark:text-amber-400">
                  Register: no Teacher’s Conference attendance marker found for this week.
                </p>
                <p class="mt-1 text-xs text-gray-500">
                  Manual attendance is kept alongside the register so both can be
                  crosschecked. Conference attendance is recorded as male/female for
                  Teachers and AVS members on the conference-centre sheet.
                </p>
                <UButton
                  size="xs"
                  class="mt-2"
                  color="neutral"
                  variant="outline"
                  icon="i-lucide-users"
                  label="Open Teacher’s Conference register"
                  :to="`/sunday-school/teachers-conference?branch=${branchId}`"
                />
              </div>
              <p v-else class="text-xs text-gray-500">
                Sunday School Teachers Conference applies only at conference-centre
                branches, so it is not required here.
              </p>
            </div>
          </UCard>

          <div
            v-if="draftRestoredAt"
            class="rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-800"
          >
            <strong>Unsaved draft restored.</strong>
            Your draft from {{ new Date(draftRestoredAt).toLocaleString() }} was restored
            — continue where you left off.
          </div>
          <p v-if="draftSavedAt" class="text-xs text-gray-500" aria-live="polite">
            Draft auto-saved locally at {{ new Date(draftSavedAt).toLocaleTimeString() }}.
            If the connection drops, this form will restore your entries.
          </p>

          <div class="flex flex-wrap items-center gap-2">
            <UButton
              icon="i-lucide-save"
              label="Save attendance"
              size="lg"
              :loading="saving"
              :disabled="!canEditSheet"
              @click="saveSheet"
            />
            <UButton
              v-if="!embedded"
              to="/attendance"
              color="neutral"
              variant="outline"
              label="Back to attendance"
            />
          </div>
        </div>
      </template>
    </template>

    <UModal
      :dismissible="false"
      v-model:open="showDeleteSheet"
      title="Delete attendance sheet"
    >
      <template #body>
        <div class="grid gap-4">
          <p class="text-sm text-gray-700 dark:text-gray-300">
            This permanently deletes the saved
            <strong>{{
              deleteSheetTarget ? kindLabel(deleteSheetTarget.kind) : ''
            }}</strong>
            attendance record for
            <strong>{{
              deleteSheetTarget ? formatSheetDate(deleteSheetTarget.service_date) : ''
            }}</strong
            >, including its service counts and check-in records. This cannot be undone.
          </p>
          <UAlert
            v-if="deleteSheetError"
            color="error"
            variant="subtle"
            :description="deleteSheetError"
          />
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="outline"
              label="Cancel"
              :disabled="deletingSheet"
              @click="showDeleteSheet = false"
            />
            <UButton
              color="error"
              icon="i-lucide-trash-2"
              label="Delete permanently"
              :loading="deletingSheet"
              @click="confirmDeleteHistoryRow"
            />
          </div>
        </div>
      </template>
    </UModal>
  </div>
</template>

<style>
body.attendance-weekly-embedded header,
body.attendance-weekly-embedded footer {
  display: none !important;
}
body.attendance-weekly-embedded main {
  max-width: none !important;
  padding: 0.75rem 1rem !important;
}
</style>
