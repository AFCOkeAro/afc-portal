<script setup lang="ts">
definePageMeta({ layout: 'public' })

const api = useApi()
const route = useRoute()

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
  centre_id?: string | null
  centre_label?: string | null
  extended?: boolean
  rows: SheetRow[]
}
interface LoadedSheet {
  id: string
  kind: string
  service_date: string
  special_program: string | null
  special_note: string | null
  bible_study_submitted: boolean
  teachers_conference_submitted: boolean
  salvation: number | null
  sanctification: number | null
  baptism_holy_ghost: number | null
  healing: number | null
  reanointing: number | null
  other_count: number | null
  ssClasses: Array<{ id: string; class_name: string }>
  bibleStudyCentres: Array<{ id: string; name: string }>
  isConferenceCentreBranch?: boolean
  services: Array<{
    service_key: string
    centre_id?: string | null
    centre_label?: string | null
    extended_sunday_school?: boolean
    held: boolean
    is_special: boolean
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
  const d = new Date()
  d.setDate(d.getDate() - d.getDay())
  return d.toISOString().slice(0, 10)
}
function lastWednesdayIso(): string {
  const d = new Date()
  const delta = (d.getDay() + 4) % 7
  d.setDate(d.getDate() - delta)
  return d.toISOString().slice(0, 10)
}
function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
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
const serviceDate = ref(defaultDateFor(kind.value))
const specialProgram = ref('wedding')
const specialNote = ref('')
const bibleStudySubmitted = ref(false)
const teachersConferenceSubmitted = ref(false)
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
const bibleStudyCentres = ref<Array<{ id: string; name: string }>>([])

function emptyRow(category: string, label: string): SheetRow {
  return { category, label, male: '', female: '', total: '' }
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
      rows: [emptyRow('other', 'Attendance')],
    })
    return [
      confService('conf_prayer', 'Prayer (First Saturday)'),
      confService('conf_avs', 'AVS'),
      confService('conf_conference', 'Conference'),
    ]
  }
  if (k === 'special') {
    return [
      {
        service_key: 'special',
        label: 'Special Program',
        held: true,
        is_special: true,
        special_note: '',
        rows: [
          emptyRow('adults', 'Adults'),
          emptyRow('children', 'Children'),
          emptyRow('newcomers', 'Newcomers'),
        ],
      },
    ]
  }
  const capability = (
    key: string,
    label: string,
    childLabel = 'Children',
    withNewcomers = true,
  ): ServiceState => ({
    service_key: key,
    label,
    held: true,
    is_special: false,
    special_note: '',
    rows: [
      emptyRow('adults', 'Adults'),
      emptyRow('children', childLabel),
      ...(withNewcomers ? [emptyRow('newcomers', 'Newcomers')] : []),
    ],
  })
  return [
    {
      service_key: 'prayer_room',
      label: 'Prayer Room',
      held: true,
      is_special: false,
      special_note: '',
      rows: [emptyRow('prayer_0730', '7:30 AM'), emptyRow('prayer_0830', '8:30 AM')],
    },
    {
      service_key: 'sunday_school',
      label: 'Sunday School Service',
      held: true,
      is_special: false,
      special_note: '',
      rows: [
        emptyRow('teachers', 'Teachers'),
        ...ssClasses.value.map((c: { id: string; class_name: string }) =>
          emptyRow(`class:${c.id}`, c.class_name),
        ),
        emptyRow('newcomers', 'Newcomers'),
      ],
    },
    capability('elementary', 'Elementary Service'),
    capability('devotional_adults', 'Adults Devotional Service'),
    capability('youth', 'Young People Service', 'Youths', false),
    capability('revival', 'Evening Revival and Evangelistic Service', 'Children', false),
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

const totalNewcomers = computed(() =>
  services.value
    .filter((svc: ServiceState) => svc.held && !svc.extended)
    .reduce(
      (sum: number, svc: ServiceState) =>
        sum +
        svc.rows
          .filter((r: SheetRow) => r.category === 'newcomers')
          .reduce((acc: number, r: SheetRow) => acc + rowTotal(r), 0),
      0,
    ),
)

/** Bible Study per-centre sections (board Dec 2026): Church + every BSC,
 * Teachers/Adults/Children each. Previous Wednesday rides the Sunday sheet. */
interface BibleSection {
  centre_id: string | null
  label: string
  held: boolean
  rows: SheetRow[]
}
const bibleSections = ref<BibleSection[]>([])
const bibleLoadedId = ref<string | null>(null)
const bibleSnapshot = ref('')
const bibleDirty = ref(true)

function formatSheetDate(value: string): string {
  const d = new Date(`${value}T00:00:00`)
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString()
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
  return [
    emptyRow('teachers', 'Teachers'),
    emptyRow('adults', 'Adults'),
    emptyRow('children', 'Children'),
  ]
}
function defaultBibleSections(): BibleSection[] {
  return [
    { centre_id: null, label: 'Church', held: true, rows: bibleSectionRows() },
    ...bibleStudyCentres.value.map((c: { id: string; name: string }) => ({
      centre_id: c.id,
      label: c.name,
      held: true,
      rows: bibleSectionRows(),
    })),
  ]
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
      bibleStudyCentres.value = sheet.bibleStudyCentres ?? bibleStudyCentres.value
      ssClasses.value = sheet.ssClasses ?? ssClasses.value
      // Rebuild defaults with fresh catalogues, then overlay saved values.
      bibleSections.value = defaultBibleSections()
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
const skipKindReset = ref(false)

interface HistoryRow {
  id: string
  kind: SheetKind
  service_date: string
  special_program: string | null
  special_note: string | null
  source: string | null
  services_count: number
  updated_at: string | null
}
const historyRows = ref<HistoryRow[]>([])
const historyLoading = ref(false)
const historyError = ref('')

function kindLabel(value: string): string {
  if (value === 'bible_study') return 'Bible Study'
  if (value === 'special') return 'Special program'
  if (value === 'conference_centre') return 'Conference centre'
  return 'Sunday services'
}
function historyDetail(row: HistoryRow): string {
  if (row.kind === 'special') {
    const labels: Record<string, string> = {
      wedding: 'Wedding',
      funeral: 'Funeral',
      concert: 'Concert / Night of Music',
      other: 'Other',
    }
    const program = row.special_program
      ? (labels[row.special_program] ?? row.special_program)
      : 'Special program'
    return row.special_note ? `${program} — ${row.special_note}` : program
  }
  if (row.kind === 'conference_centre') return 'Prayer / AVS / Conference (male & female)'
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

function openHistoryRow(row: HistoryRow): void {
  void (async () => {
    skipKindReset.value = true
    kind.value = row.kind
    serviceDate.value = row.service_date
    if (row.kind === 'special') {
      specialProgram.value = row.special_program ?? 'wedding'
      specialNote.value = row.special_note ?? ''
    }
    await nextTick()
    skipKindReset.value = false
    await loadSheet()
  })()
}

async function loadSheet(): Promise<void> {
  services.value = defaultServices(kind.value)
  bibleStudySubmitted.value = false
  teachersConferenceSubmitted.value = false
  blessings.value = {
    salvation: '',
    sanctification: '',
    baptism_holy_ghost: '',
    healing: '',
    reanointing: '',
    other_count: '',
  }
  loadedSheetId.value = null
  if (!branchId.value) return
  loadingSheet.value = true
  try {
    const res = await api.get<{ data: LoadedSheet | null }>('/api/attendance/sheets', {
      query: { branch: branchId.value, date: serviceDate.value, kind: kind.value },
    })
    const sheet = res.data
    if (sheet) {
      loadedSheetId.value = sheet.id
      if (sheet.ssClasses) ssClasses.value = sheet.ssClasses
      if (sheet.bibleStudyCentres) bibleStudyCentres.value = sheet.bibleStudyCentres
      // Rebuild defaults with the catalogues, then merge saved values.
      services.value = defaultServices(kind.value)
      bibleStudySubmitted.value = sheet.bible_study_submitted === true
      teachersConferenceSubmitted.value = sheet.teachers_conference_submitted === true
      specialProgram.value = sheet.special_program ?? specialProgram.value
      specialNote.value = sheet.special_note ?? ''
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
      customSsRows.value = []
      for (const saved of sheet.services) {
        const target = services.value.find(
          (s: ServiceState) => s.service_key === saved.service_key,
        )
        if (!target) continue
        target.held = saved.held !== false
        target.is_special = saved.is_special === true
        target.special_note = saved.special_note ?? ''
        if (saved.extended_sunday_school) {
          target.extended = true
          target.held = false
        }
        for (const savedRow of saved.rows) {
          const row = target.rows.find(
            (r: SheetRow) =>
              r.category === savedRow.category && r.label === savedRow.label,
          )
          if (row) {
            row.male = savedRow.male != null ? String(savedRow.male) : ''
            row.female = savedRow.female != null ? String(savedRow.female) : ''
            row.total = savedRow.total != null ? String(savedRow.total) : ''
          } else if (savedRow.category.startsWith('class:custom-')) {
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
            customSsRows.value.push({
              uid: savedRow.category.replace('class:custom-', ''),
              ...parseCustomSsLabel(savedRow.label),
            })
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
    loadingSheet.value = false
  }
}

async function refreshCataloguesAndLoad(): Promise<void> {
  if (!branchId.value) return
  sheetIsConferenceBranch.value = false
  try {
    const cat = await api.get<{
      data: {
        ssClasses?: Array<{ id: string; class_name: string }>
        bibleStudyCentres?: Array<{ id: string; name: string }>
        isConferenceCentreBranch?: boolean
      }
    }>('/api/attendance/sheets/catalogues', {
      query: { branch: branchId.value },
    })
    ssClasses.value = cat.data?.ssClasses ?? []
    bibleStudyCentres.value = cat.data?.bibleStudyCentres ?? []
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
  saving.value = true
  saveError.value = ''
  saveMessage.value = ''
  try {
    const res = await api.put<{ data: { id: string } }>('/api/attendance/sheets', {
      id: loadedSheetId.value ?? undefined,
      branch: branchId.value,
      service_date: serviceDate.value,
      kind: kind.value,
      special_program: kind.value === 'special' ? specialProgram.value : null,
      special_note: kind.value === 'special' ? specialNote.value || null : null,
      bible_study_submitted: bibleComplete.value,
      teachers_conference_submitted: selectedIsConferenceBranch.value
        ? teachersConferenceSubmitted.value
        : false,
      blessings: {
        salvation: numOrNull(blessings.value.salvation),
        sanctification: numOrNull(blessings.value.sanctification),
        baptism_holy_ghost: numOrNull(blessings.value.baptism_holy_ghost),
        healing: numOrNull(blessings.value.healing),
        reanointing: numOrNull(blessings.value.reanointing),
        other_count: numOrNull(blessings.value.other_count),
      },
      services: services.value.map((s: ServiceState) => ({
        service_key: s.service_key,
        held: s.extended ? false : s.held,
        is_special: s.extended ? true : s.is_special,
        extended_sunday_school: s.extended === true,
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
    })
    loadedSheetId.value = res.data.id
    if (kind.value === 'sunday' && bibleDirty.value) {
      await saveBibleStudySheet()
    }
    saveMessage.value = 'Attendance saved. Thank you!'
    await loadHistory()
  } catch (error) {
    saveError.value = (error as Error).message
  } finally {
    saving.value = false
  }
}

const blessingsTotal = computed(
  () =>
    (numOrNull(blessings.value.salvation) ?? 0) +
    (numOrNull(blessings.value.sanctification) ?? 0) +
    (numOrNull(blessings.value.baptism_holy_ghost) ?? 0) +
    (numOrNull(blessings.value.healing) ?? 0) +
    (numOrNull(blessings.value.reanointing) ?? 0) +
    (numOrNull(blessings.value.other_count) ?? 0),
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
    const preferred = accessBranches.value.find((b: AccessBranch) => b.id === wanted)
    branchId.value = preferred?.id ?? accessBranches.value[0]?.id ?? ''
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
</script>

<template>
  <div>
    <PageHeader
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
              @update:model-value="refreshCataloguesAndLoad"
            />
          </UFormField>
          <UFormField label="Sheet">
            <USelect
              v-model="kind"
              :items="sheetKindOptions"
              class="w-80"
              aria-label="Sheet type"
            />
          </UFormField>
          <UFormField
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
              aria-label="Sheet date"
              @change="loadSheet"
            />
          </UFormField>
          <UFormField v-if="kind === 'special'" label="Program">
            <USelect
              v-model="specialProgram"
              :items="[
                { label: 'Wedding', value: 'wedding' },
                { label: 'Funeral', value: 'funeral' },
                { label: 'Concert / Night of Music', value: 'concert' },
                { label: 'Other', value: 'other' },
              ]"
              class="w-48"
              aria-label="Special program type"
            />
          </UFormField>
        </div>
        <UFormField v-if="kind === 'special'" label="Program note" class="mt-3">
          <UInput
            v-model="specialNote"
            placeholder="e.g. Apostle’s wedding reception"
            class="w-full"
            aria-label="Special program note"
          />
        </UFormField>
        <div
          v-if="kind === 'conference_centre'"
          class="mt-3 rounded-lg bg-gray-50 p-3 text-xs text-gray-600 dark:bg-gray-900 dark:text-gray-300"
        >
          Conference centre attendance records <strong>Prayer</strong> (every first
          Saturday), <strong>AVS</strong> and <strong>Conference</strong> — male and
          female only. This is separate from the Teacher’s Conference kiosk check-in.
        </div>
      </UCard>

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

      <UCard class="mb-4">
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
        <p v-if="historyLoading" class="text-sm text-gray-500">Loading past records…</p>
        <p v-else-if="historyError" class="text-sm text-red-600">{{ historyError }}</p>
        <p v-else-if="historyRows.length === 0" class="text-sm text-gray-500">
          No saved attendance yet for this branch.
        </p>
        <div v-else class="overflow-x-auto">
          <table class="min-w-full text-left text-sm">
            <thead>
              <tr
                class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th class="px-2 py-1.5 font-medium">Date</th>
                <th class="px-2 py-1.5 font-medium">Sheet</th>
                <th class="px-2 py-1.5 font-medium">Details</th>
                <th class="px-2 py-1.5 font-medium">Action</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="row in historyRows" :key="row.id">
                <td class="px-2 py-2 font-medium tabular-nums">
                  {{ formatSheetDate(row.service_date) }}
                </td>
                <td class="px-2 py-2">{{ kindLabel(row.kind) }}</td>
                <td class="px-2 py-2 text-xs text-gray-500">
                  {{ historyDetail(row) }}
                </td>
                <td class="px-2 py-2">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    label="Open"
                    :aria-label="`Open ${kindLabel(row.kind)} for ${formatSheetDate(row.service_date)}`"
                    @click="openHistoryRow(row)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </UCard>

      <div v-if="loadingSheet" class="flex justify-center py-8">
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>

      <div v-else class="space-y-4">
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
                    placeholder="What makes it special?"
                    class="w-56"
                    :aria-label="`Special note for ${service.label}`"
                  />
                </template>
                <span class="tabular-nums font-semibold">
                  Total {{ service.held ? serviceTotal(service) : '—' }}
                </span>
              </span>
            </div>
          </template>

          <p v-if="service.extended" class="text-sm text-gray-500">
            Extended Sunday School — this service shares the Sunday School attendance
            above; no separate Devotional counts.
          </p>
          <p v-else-if="!service.held" class="text-sm text-gray-500">
            Marked as not held this week — no counts needed.
          </p>
          <div v-else class="overflow-x-auto">
            <table class="min-w-full text-sm">
              <thead>
                <tr class="text-left text-xs uppercase tracking-wide text-gray-500">
                  <th class="px-2 py-1.5 font-medium">
                    {{
                      service.service_key === 'prayer_room'
                        ? 'Time'
                        : service.service_key === 'bible_study'
                          ? 'Centre'
                          : service.service_key === 'sunday_school'
                            ? 'Class'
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
            v-if="service.service_key === 'sunday_school' && service.held"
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
              <span class="pb-2 text-xs text-gray-500">{{ customSsLabel(custom) }}</span>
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
              <label class="flex items-center gap-1.5 text-sm">
                <UCheckbox v-model="section.held" :aria-label="`${section.label} held`" />
                Held
              </label>
              <span v-if="!section.held" class="text-xs text-gray-500"
                >Not held — no counts needed.</span
              >
            </div>
            <table v-if="section.held" class="min-w-full text-sm">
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
            <template v-if="selectedIsConferenceBranch">
              <label class="flex items-center gap-2">
                <UCheckbox
                  v-model="teachersConferenceSubmitted"
                  aria-label="Sunday School Teachers Conference submitted"
                />
                Sunday School Teachers Conference attendance submitted
              </label>
              <p
                v-if="!teachersConferenceSubmitted"
                class="text-amber-600 dark:text-amber-400"
              >
                Not yet — confirm the Teachers Conference record was submitted this week.
              </p>
            </template>
            <p v-else class="text-xs text-gray-500">
              Sunday School Teachers Conference applies only at conference-centre
              branches, so it is not required here.
            </p>
          </div>
        </UCard>

        <UCard v-if="kind === 'sunday'">
          <template #header>
            <h2 class="font-semibold">Record of blessings</h2>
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
            to="/attendance"
            color="neutral"
            variant="outline"
            label="Back to attendance"
          />
        </div>
      </div>
    </template>
  </div>
</template>
