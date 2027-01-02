<script setup lang="ts">
import YouthHubTabs from '~/components/YouthHubTabs.vue'
import YouthTrackerTabs from '~/components/YouthTrackerTabs.vue'
import {
  AFCF_JAMBITES_URL,
  UNDERGRADUATE_CONTACT_MODE_LABELS,
  UNDERGRADUATE_CONTACT_MODES,
  YOUTH_OFFICER_ROLE_LABELS,
  computeYearOnCampus,
} from '@afc/shared'

definePageMeta({ middleware: 'staff' })

const api = useApi()

interface UnderRow {
  id: string
  source?: 'campus' | 'people' | null
  campus_student_id?: string | null
  person: string
  person_name: string | null
  institution: string | null
  institution_name: string | null
  institution_town: string | null
  campus: string | null
  campus_match_status: string | null
  campus_match_note: string | null
  course: string | null
  level: string | null
  admission_year: number | null
  year_on_campus: number | null
  graduation_year: number | null
  afcf_handshake_status: string | null
  afcf_handshake_date: string | null
  school_branch: string | null
  checkin_date: string | null
  next_checkup_date: string | null
  branch: string | null
  branch_name: string | null
  zone: string | null
  zone_name: string | null
  home_officer: string | null
  home_officer_name: string | null
  home_officer_phone: string | null
  home_officer_role: string | null
  home_officer_role_label: string | null
  coordinator_name: string | null
  coordinator_phone: string | null
  afcf_portal_url: string
  status: string
  undergraduate_level?: string | null
  notes: string | null
  contact_count?: number
  last_contact_date?: string | null
  last_contact_mode?: string | null
}

interface OfficerLite {
  id: string
  person_name: string | null
  person_phone: string | null
  role: string
  scope_level: string
  branch: string | null
  branch_name: string | null
  status: string
}

const { data, pending, error, refresh } = await useAsyncData(
  'youth-trackers-undergraduate',
  () => api.get<{ data: UnderRow[] }>('/api/youth/trackers/undergraduate'),
)
const rows = computed<UnderRow[]>(() => data.value?.data ?? [])

const officersData = await useAsyncData('youth-undergraduate-officers', async () => {
  try {
    return await api.get<{ data: OfficerLite[] }>('/api/youth/officers', {
      query: { status: 'active' },
    })
  } catch {
    return { data: [] as OfficerLite[] }
  }
})
const officers = computed<OfficerLite[]>(() => officersData.data.value?.data ?? [])

interface CampusLocationOption {
  id: string
  name: string
  town?: string | null
  state?: string | null
}
interface InstitutionDirectory {
  id: string
  name: string
  town?: string | null
  state?: string | null
  campuses: CampusLocationOption[]
}
const { data: institutionsResponse } = await useAsyncData(
  'campus-institutions-directory',
  async () => {
    try {
      return await api.get<{ data: InstitutionDirectory[] }>('/api/campus/institutions')
    } catch {
      return { data: [] as InstitutionDirectory[] }
    }
  },
)
const institutions = computed<InstitutionDirectory[]>(
  () => institutionsResponse.value?.data ?? [],
)
const institutionOptions = computed(() =>
  institutions.value.map((row: InstitutionDirectory) => ({
    label: row.name,
    value: row.id,
  })),
)
function campusOptionsFor(
  institutionId: string,
  currentCampus?: string | null,
): Array<{ label: string; value: string }> {
  const institution = institutions.value.find(
    (row: InstitutionDirectory) => row.id === institutionId,
  )
  const options = (institution?.campuses ?? []).map((campus: CampusLocationOption) => ({
    label: campus.name,
    value: campus.name,
  }))
  if (
    currentCampus &&
    !options.some(
      (option: { label: string; value: string }) => option.value === currentCampus,
    )
  ) {
    options.unshift({ label: currentCampus, value: currentCampus })
  }
  return options
}

interface MatchRow {
  raw_institution: string
  student_count: number
  campus_student_count: number
  matched_count: number
  needs_call_count: number
  institution: string | null
  campus: string | null
  status: string
  note: string | null
  updated_at: string | null
}
const matchingOpen = ref(false)
const matchingPending = ref(false)
const matchingError = ref('')
const matchingNotice = ref('')
const matchingRows = ref<MatchRow[]>([])
const matchForms = ref<
  Record<string, { institution: string; campus: string; note: string }>
>({})
const matchSaving = ref<string | null>(null)

function ensureMatchForm(raw: string): {
  institution: string
  campus: string
  note: string
} {
  const existing = matchForms.value[raw]
  if (existing) return existing
  const created = { institution: '', campus: '', note: '' }
  matchForms.value = { ...matchForms.value, [raw]: created }
  return created
}
function matchFormFor(raw: string): {
  institution: string
  campus: string
  note: string
} {
  return matchForms.value[raw] ?? { institution: '', campus: '', note: '' }
}
function setMatchField(
  raw: string,
  field: 'institution' | 'campus' | 'note',
  value: string,
): void {
  const form = ensureMatchForm(raw)
  const next = { ...form, [field]: value }
  if (field === 'institution') next.campus = ''
  matchForms.value = { ...matchForms.value, [raw]: next }
}

async function loadMatching(): Promise<void> {
  matchingPending.value = true
  matchingError.value = ''
  try {
    const res = await api.get<{ data: { rows: MatchRow[] } }>(
      '/api/campus/institution-matching',
    )
    matchingRows.value = res.data.rows ?? []
    const forms: Record<string, { institution: string; campus: string; note: string }> =
      {}
    for (const row of matchingRows.value) {
      forms[row.raw_institution] = {
        institution: row.institution ?? '',
        campus: row.campus ?? '',
        note: '',
      }
    }
    matchForms.value = forms
  } catch (cause) {
    matchingError.value =
      cause instanceof Error ? cause.message : 'Could not load institution matching'
  } finally {
    matchingPending.value = false
  }
}

function openMatching(): void {
  matchingOpen.value = true
  matchingNotice.value = ''
  void loadMatching()
}

async function saveMatch(row: MatchRow, status: 'matched' | 'needs_call'): Promise<void> {
  const form = matchFormFor(row.raw_institution)
  if (status === 'matched' && !form.institution) {
    matchingError.value = 'Choose the institution before matching this record.'
    return
  }
  if (status === 'needs_call' && form.note.trim() === '') {
    matchingError.value = 'Add a call report / note before logging not sure.'
    return
  }
  matchSaving.value = `${row.raw_institution}:${status}`
  matchingError.value = ''
  matchingNotice.value = ''
  try {
    const res = await api.post<{ data: { matched_students: number } }>(
      '/api/campus/institution-matching',
      {
        raw_institution: row.raw_institution,
        institution: form.institution || null,
        campus: form.campus || null,
        status,
        note: form.note.trim() || null,
        apply: true,
      },
    )
    matchingNotice.value =
      status === 'matched'
        ? `Matched ${res.data.matched_students} student record(s) to ${form.institution ? (institutions.value.find((i: InstitutionDirectory) => i.id === form.institution)?.name ?? 'institution') : 'institution'}.`
        : `Call report logged for “${row.raw_institution}”.`
    await loadMatching()
    await refresh()
  } catch (cause) {
    matchingError.value =
      cause instanceof Error ? cause.message : 'Could not save the match report'
  } finally {
    matchSaving.value = null
  }
}

const search = ref('')
const levelFilter = ref('all')
const afcfFilter = ref('all')
const zoneFilter = ref('all')
const branchFilter = ref('all')
const sortKey = ref<string | null>('person')
const sortDir = ref<'asc' | 'desc'>('asc')

const LEVEL_LABELS: Record<string, string> = {
  freshman: 'Freshman (100L)',
  sophomore: 'Sophomore (200L)',
  junior: 'Junior (300L)',
  senior: 'Senior (400L)',
  final_year: 'Final year',
  other: 'Other',
}
const AFCF_LABELS: Record<string, string> = {
  not_contacted: 'Not contacted',
  contacted: 'Contacted',
  connected: 'Connected',
  active: 'Active',
  declined: 'Declined',
}

const levelOptions = computed(() => {
  const set = new Set<string>()
  for (const r of rows.value) if (r.level) set.add(r.level)
  return [
    { label: 'Any level', value: 'all' },
    ...[...set].map((value) => ({ label: LEVEL_LABELS[value] ?? value, value })),
  ]
})
const afcfOptions = computed(() => {
  const set = new Set<string>()
  for (const r of rows.value)
    if (r.afcf_handshake_status) set.add(r.afcf_handshake_status)
  return [
    { label: 'Any AFCF handshake', value: 'all' },
    ...[...set].map((value) => ({ label: AFCF_LABELS[value] ?? value, value })),
  ]
})
const zoneOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const r of rows.value) if (r.zone) seen.set(r.zone, r.zone_name ?? r.zone)
  return [
    { label: 'All zones', value: 'all' },
    ...[...seen.entries()].map(([value, label]) => ({ label, value })),
  ]
})
const branchOptions = computed(() => {
  const seen = new Map<string, string>()
  for (const r of rows.value) if (r.branch) seen.set(r.branch, r.branch_name ?? r.branch)
  return [
    { label: 'All branches', value: 'all' },
    ...[...seen.entries()].map(([value, label]) => ({ label, value })),
  ]
})

const filtered = computed<UnderRow[]>(() => {
  const q = search.value.trim().toLowerCase()
  return rows.value.filter((r: UnderRow) => {
    if (levelFilter.value !== 'all' && r.level !== levelFilter.value) return false
    if (afcfFilter.value !== 'all' && r.afcf_handshake_status !== afcfFilter.value)
      return false
    if (zoneFilter.value !== 'all' && r.zone !== zoneFilter.value) return false
    if (branchFilter.value !== 'all' && r.branch !== branchFilter.value) return false
    if (q) {
      const hay =
        `${r.person_name ?? ''} ${r.institution_name ?? ''} ${r.course ?? ''} ${r.school_branch ?? ''} ${r.branch_name ?? ''} ${r.zone_name ?? ''} ${r.home_officer_name ?? ''}`.toLowerCase()
      if (!hay.includes(q)) return false
    }
    return true
  })
})

function sortValue(row: UnderRow, key: string): string | number {
  switch (key) {
    case 'person':
      return row.person_name ?? ''
    case 'institution':
      return row.institution_name ?? ''
    case 'campus':
      return row.campus ?? ''
    case 'course':
      return row.course ?? ''
    case 'level':
      return LEVEL_LABELS[row.level ?? ''] ?? row.level ?? ''
    case 'admission_year':
      return row.admission_year ?? 0
    case 'year_on_campus':
      return row.year_on_campus ?? 0
    case 'graduation_year':
      return row.graduation_year ?? 0
    case 'afcf':
      return (
        AFCF_LABELS[row.afcf_handshake_status ?? ''] ?? row.afcf_handshake_status ?? ''
      )
    case 'checkin':
      return row.checkin_date ?? ''
    case 'zone':
      return row.zone_name ?? ''
    case 'home_branch':
      return row.branch_name ?? ''
    case 'home_officer':
      return row.home_officer_name ?? ''
    case 'school_branch':
      return row.school_branch ?? ''
    case 'coordinator':
      return row.coordinator_name ?? ''
    case 'contact':
      return row.last_contact_date ?? ''
    default:
      return ''
  }
}
const sortedRows = computed(() => {
  if (!sortKey.value) return filtered.value
  const key = sortKey.value
  const dir = sortDir.value === 'asc' ? 1 : -1
  return [...filtered.value].sort((a, b) => {
    const av = sortValue(a, key)
    const bv = sortValue(b, key)
    if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir
    return String(av).localeCompare(String(bv)) * dir
  })
})
function toggleSort(key: string): void {
  if (sortKey.value === key) {
    sortDir.value = sortDir.value === 'asc' ? 'desc' : 'asc'
  } else {
    sortKey.value = key
    sortDir.value = 'asc'
  }
}

const columns: TableColumnDef<UnderRow>[] = [
  { key: 'person', label: 'Student', value: (r) => r.person_name ?? '' },
  { key: 'institution', label: 'Institution', value: (r) => r.institution_name ?? '' },
  { key: 'campus', label: 'Campus', value: (r) => r.campus ?? '' },
  { key: 'course', label: 'Course', value: (r) => r.course ?? '' },
  {
    key: 'level',
    label: 'Level',
    value: (r) => LEVEL_LABELS[r.level ?? ''] ?? r.level ?? '',
  },
  {
    key: 'admission_year',
    label: 'Admission year',
    value: (r) => r.admission_year ?? '',
  },
  {
    key: 'year_on_campus',
    label: 'Year on campus',
    value: (r) => r.year_on_campus ?? '',
  },
  {
    key: 'graduation_year',
    label: 'Expected graduation',
    value: (r) => r.graduation_year ?? '',
  },
  {
    key: 'afcf',
    label: 'AFCF handshake',
    value: (r) =>
      AFCF_LABELS[r.afcf_handshake_status ?? ''] ?? r.afcf_handshake_status ?? '',
  },
  { key: 'checkin', label: 'YDD check-in', value: (r) => r.checkin_date ?? '' },
  { key: 'zone', label: 'Zone', value: (r) => r.zone_name ?? '' },
  { key: 'home_branch', label: 'Home branch church', value: (r) => r.branch_name ?? '' },
  {
    key: 'home_officer',
    label: 'Home youth officer',
    value: (r) =>
      r.home_officer_name
        ? `${r.home_officer_name}${r.home_officer_role_label ? ` · ${r.home_officer_role_label}` : ''}`
        : '',
  },
  {
    key: 'school_branch',
    label: 'School branch church',
    value: (r) => r.school_branch ?? '',
  },
  {
    key: 'coordinator',
    label: 'Campus coordinator',
    value: (r) => [r.coordinator_name, r.coordinator_phone].filter(Boolean).join(' · '),
  },
  {
    key: 'contact',
    label: 'YDD contact log',
    value: (r) =>
      r.last_contact_date
        ? `${r.contact_count ?? 0} · last ${r.last_contact_date}`
        : 'No contact yet',
  },
]
const { visibleKeys, orderedVisibleColumns, isVisible } = useColumnVisibility(
  'youth-trackers-undergraduate',
  columns,
)

function exportCsv(): void {
  const cols: TableColumnDef<UnderRow>[] = orderedVisibleColumns.value
  downloadCsv(
    `youth-undergraduates-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    sortedRows.value.map((r: UnderRow) =>
      cols.map((c: TableColumnDef<UnderRow>) => c.value?.(r) ?? ''),
    ),
  )
}

const notice = ref('')
const actionError = ref('')
const selectedIds = ref<string[]>([])

function countByKey<T>(
  items: T[],
  keyFn: (item: T) => string | null,
): Record<string, number> {
  const counts: Record<string, number> = {}
  for (const item of items) {
    const key = keyFn(item)
    if (!key) continue
    counts[key] = (counts[key] ?? 0) + 1
  }
  return counts
}
const levelCounts = computed(() =>
  countByKey(rows.value, (row: UnderRow) => row.level ?? 'other'),
)
const admissionYearCounts = computed(() =>
  countByKey(rows.value, (row: UnderRow) =>
    row.admission_year == null ? null : String(row.admission_year),
  ),
)
const yearOnCampusCounts = computed(() =>
  countByKey(rows.value, (row: UnderRow) =>
    row.year_on_campus == null ? null : String(row.year_on_campus),
  ),
)
const campusMatchCounts = computed(() => {
  const counts = { unmatched: 0, matched: 0, needs_call: 0 }
  for (const row of rows.value) {
    const key = row.campus_match_status ?? 'unmatched'
    if (key === 'matched') counts.matched += 1
    else if (key === 'needs_call') counts.needs_call += 1
    else counts.unmatched += 1
  }
  return counts
})
function sortedCountEntries(
  counts: Record<string, number>,
  direction: 'asc' | 'desc' = 'desc',
): Array<{ key: string; count: number }> {
  return Object.entries(counts)
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) =>
      direction === 'asc'
        ? Number(a.key) - Number(b.key)
        : Number(b.key) - Number(a.key) || a.key.localeCompare(b.key),
    )
}
const bulkOfficer = ref('__none__')
const bulkAssigning = ref(false)
const allSelected = computed(
  () =>
    sortedRows.value.length > 0 &&
    sortedRows.value.every((row: UnderRow) => selectedIds.value.includes(row.id)),
)
function toggleAllSelected(checked: boolean | 'indeterminate'): void {
  if (checked === true)
    selectedIds.value = sortedRows.value.map((row: UnderRow) => row.id)
  else selectedIds.value = []
}
function toggleSelected(id: string, checked: boolean | 'indeterminate'): void {
  if (checked === true) {
    if (!selectedIds.value.includes(id)) selectedIds.value = [...selectedIds.value, id]
  } else {
    selectedIds.value = selectedIds.value.filter((value: string) => value !== id)
  }
}

const bulkOfficerOptions = computed(() => {
  const selectedRows = rows.value.filter((row: UnderRow) =>
    selectedIds.value.includes(row.id),
  )
  const branches = new Set(
    selectedRows.map((row: UnderRow) => row.branch).filter(Boolean),
  )
  const eligible = officers.value.filter((officer: OfficerLite) => {
    if (officer.scope_level !== 'branch' || officer.status !== 'active') return false
    if (branches.size > 0) return Boolean(officer.branch && branches.has(officer.branch))
    return true
  })
  return [
    { label: 'Choose home youth officer…', value: '__none__' },
    ...eligible.map((officer: OfficerLite) => ({
      label: `${officer.person_name ?? 'Officer'} · ${officer.branch_name ?? 'Branch'} · ${YOUTH_OFFICER_ROLE_LABELS[officer.role] ?? officer.role}`,
      value: officer.id,
    })),
  ]
})

async function assignBulkOfficer(): Promise<void> {
  if (bulkOfficer.value === '__none__' || selectedIds.value.length === 0) return
  bulkAssigning.value = true
  actionError.value = ''
  notice.value = ''
  try {
    const selected = rows.value.filter((row: UnderRow) =>
      selectedIds.value.includes(row.id),
    )
    const officer = officers.value.find(
      (row: OfficerLite) => row.id === bulkOfficer.value,
    )
    const matching = officer?.branch
      ? selected.filter((row: UnderRow) => row.branch === officer.branch)
      : selected
    if (matching.length === 0) {
      actionError.value = "Choose an officer from one of the selected students' branches."
      return
    }
    let assigned = 0
    for (const row of matching) {
      if (!row.campus_student_id) continue
      await api.patch(`/api/campus/students/${row.campus_student_id}`, {
        home_officer: bulkOfficer.value,
      })
      assigned += 1
    }
    const skipped = selected.length - matching.length
    notice.value = `Home youth officer assigned to ${assigned} student${assigned === 1 ? '' : 's'}.${skipped > 0 ? ` ${skipped} selected student${skipped === 1 ? ' was' : 's were'} from another branch and remain selected.` : ''}`
    selectedIds.value = selected
      .filter((row: UnderRow) => !matching.includes(row))
      .map((row: UnderRow) => row.id)
    bulkOfficer.value = '__none__'
    await refresh()
  } catch (cause) {
    actionError.value =
      cause instanceof Error ? cause.message : 'Could not assign the home officer'
  } finally {
    bulkAssigning.value = false
  }
}

const showEdit = ref(false)
const editing = ref<UnderRow | null>(null)
const editForm = ref({
  institution: '',
  campus: '',
  course: '',
  level: 'freshman',
  admission_year: '',
  graduation_year: '',
  afcf_handshake_status: 'not_contacted',
  afcf_handshake_date: '',
  school_branch: '',
  next_checkup_date: '',
  home_officer: '__none__',
  notes: '',
})
const editCampusOptions = computed(() =>
  campusOptionsFor(editForm.value.institution, editForm.value.campus),
)
const saving = ref(false)
const formError = ref('')

const editOfficerOptions = computed(() => {
  const branch = editing.value?.branch ?? null
  const list = officers.value.filter(
    (officer: OfficerLite) =>
      officer.scope_level === 'branch' &&
      officer.status === 'active' &&
      (!branch || officer.branch === branch),
  )
  return [
    { label: 'Unassigned', value: '__none__' },
    ...list.map((officer: OfficerLite) => ({
      label: `${officer.person_name ?? 'Officer'} · ${YOUTH_OFFICER_ROLE_LABELS[officer.role] ?? officer.role}`,
      value: officer.id,
    })),
  ]
})

function openEdit(row: UnderRow): void {
  if (!row.campus_student_id) return
  editing.value = row
  editForm.value = {
    institution: row.institution ?? '',
    campus: row.campus ?? '',
    course: row.course ?? '',
    level: row.level ?? 'freshman',
    admission_year: row.admission_year != null ? String(row.admission_year) : '',
    graduation_year: row.graduation_year != null ? String(row.graduation_year) : '',
    afcf_handshake_status: row.afcf_handshake_status ?? 'not_contacted',
    afcf_handshake_date: row.afcf_handshake_date ?? '',
    school_branch: row.school_branch ?? '',
    next_checkup_date: row.next_checkup_date ?? '',
    home_officer: row.home_officer ?? '__none__',
    notes: row.notes ?? '',
  }
  formError.value = ''
  showEdit.value = true
}

/* YDD call/chat records */
const showContact = ref(false)
const contactStudent = ref<UnderRow | null>(null)
const contactLogs = ref<Array<Record<string, unknown>>>([])
const contactPending = ref(false)
const contactSaving = ref(false)
const contactError = ref('')
const contactNotice = ref('')
const contactForm = ref({
  contact_date: todayIso(),
  contact_mode: 'call',
  summary_note: '',
  other_mode_detail: '',
  fellowship_attending: false,
  church_attending: false,
  spirituality_notes: '',
  welfare_food: false,
  welfare_health: false,
  welfare_finance: false,
  welfare_notes: '',
  current_gp: '',
  cgpa: '',
  academics_notes: '',
})
const contactModeOptions = UNDERGRADUATE_CONTACT_MODES.map((value: string) => ({
  label: UNDERGRADUATE_CONTACT_MODE_LABELS[value] ?? value,
  value,
}))

function todayIso(): string {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

async function loadContacts(): Promise<void> {
  if (!contactStudent.value?.campus_student_id) return
  contactPending.value = true
  contactError.value = ''
  try {
    const res = await api.get<{
      data: { logs: Array<Record<string, unknown>> }
    }>(`/api/campus/students/${contactStudent.value.campus_student_id}/contacts`)
    contactLogs.value = res.data.logs ?? []
  } catch (cause) {
    contactError.value =
      cause instanceof Error ? cause.message : 'Could not load contact logs'
  } finally {
    contactPending.value = false
  }
}

async function openContact(row: UnderRow): Promise<void> {
  if (!row.campus_student_id) return
  contactStudent.value = row
  contactNotice.value = ''
  contactError.value = ''
  contactForm.value = {
    contact_date: todayIso(),
    contact_mode: 'call',
    summary_note: '',
    other_mode_detail: '',
    fellowship_attending: false,
    church_attending: false,
    spirituality_notes: '',
    welfare_food: false,
    welfare_health: false,
    welfare_finance: false,
    welfare_notes: '',
    current_gp: '',
    cgpa: '',
    academics_notes: '',
  }
  showContact.value = true
  await loadContacts()
}

async function saveContact(): Promise<void> {
  if (!contactStudent.value?.campus_student_id) return
  contactError.value = ''
  contactNotice.value = ''
  if (!contactForm.value.summary_note.trim()) {
    contactError.value = 'Add a summary note for this call/chat record.'
    return
  }
  if (
    contactForm.value.contact_mode === 'other' &&
    !contactForm.value.other_mode_detail.trim()
  ) {
    contactError.value = "Describe what the 'Other' mode entails."
    return
  }
  contactSaving.value = true
  try {
    await api.post(
      `/api/campus/students/${contactStudent.value.campus_student_id}/contacts`,
      {
        contact_date: contactForm.value.contact_date,
        contact_mode: contactForm.value.contact_mode,
        summary_note: contactForm.value.summary_note.trim(),
        other_mode_detail:
          contactForm.value.contact_mode === 'other'
            ? contactForm.value.other_mode_detail.trim() || null
            : null,
        fellowship_attending: contactForm.value.fellowship_attending,
        church_attending: contactForm.value.church_attending,
        spirituality_notes: contactForm.value.spirituality_notes.trim() || null,
        welfare_food: contactForm.value.welfare_food,
        welfare_health: contactForm.value.welfare_health,
        welfare_finance: contactForm.value.welfare_finance,
        welfare_notes: contactForm.value.welfare_notes.trim() || null,
        current_gp:
          contactForm.value.current_gp.trim() === ''
            ? null
            : Number(contactForm.value.current_gp),
        cgpa:
          contactForm.value.cgpa.trim() === '' ? null : Number(contactForm.value.cgpa),
        academics_notes: contactForm.value.academics_notes.trim() || null,
      },
    )
    contactNotice.value = 'Call/chat record saved.'
    contactForm.value.summary_note = ''
    contactForm.value.other_mode_detail = ''
    await Promise.all([loadContacts(), refresh()])
  } catch (cause) {
    contactError.value =
      cause instanceof Error ? cause.message : 'Could not save contact record'
  } finally {
    contactSaving.value = false
  }
}

async function saveEdit(): Promise<void> {
  if (!editing.value?.campus_student_id) return
  saving.value = true
  formError.value = ''
  try {
    const campusName = editForm.value.campus.trim()
    await api.patch(`/api/campus/students/${editing.value.campus_student_id}`, {
      institution: editForm.value.institution || null,
      campus: campusName || null,
      campus_match_status:
        editForm.value.institution && campusName
          ? 'matched'
          : (editing.value.campus_match_status ?? 'unmatched'),
      course: editForm.value.course.trim() || null,
      level: editForm.value.level,
      admission_year: editForm.value.admission_year
        ? Number(editForm.value.admission_year)
        : null,
      graduation_year: editForm.value.graduation_year
        ? Number(editForm.value.graduation_year)
        : null,
      afcf_handshake_status: editForm.value.afcf_handshake_status,
      afcf_handshake_date: editForm.value.afcf_handshake_date || null,
      school_branch: editForm.value.school_branch.trim() || null,
      next_checkup_date: editForm.value.next_checkup_date || null,
      home_officer:
        editForm.value.home_officer === '__none__' ? null : editForm.value.home_officer,
      notes: editForm.value.notes.trim() || null,
    })
    showEdit.value = false
    await refresh()
  } catch (cause) {
    formError.value =
      cause instanceof Error ? cause.message : 'Could not save this student'
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <div>
    <PageHeader
      title="Undergraduate tracker"
      description="Institution, campus, course, level, admission year, year on campus, expected graduation, AFCF handshake, YDD check-in (via call/chat log), home & school branch churches, home youth officer and campus coordinator. People marked Undergraduate on their church profile are automatically enrolled as campus students on read."
    >
      <template #actions>
        <UButton
          :to="AFCF_JAMBITES_URL"
          target="_blank"
          external
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-lucide-external-link"
          label="AFCF portal"
        />
      </template>
    </PageHeader>
    <YouthHubTabs />
    <YouthTrackerTabs active="/youth/trackers/undergraduate" />
    <div class="mb-3 flex flex-wrap justify-end gap-2">
      <UButton
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-building-2"
        label="Institution & campus matching"
        @click="openMatching"
      />
      <UButton
        to="/youth/trackers/admissions"
        color="neutral"
        variant="outline"
        size="sm"
        icon="i-lucide-check-circle"
        label="Admission records"
      />
    </div>

    <UAlert
      v-if="error"
      color="error"
      variant="subtle"
      title="Could not load the undergraduate tracker"
      :description="error.message"
    />
    <UAlert
      v-if="actionError"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Action failed"
      :description="actionError"
    />
    <UAlert
      v-if="notice"
      class="mb-3"
      color="success"
      variant="subtle"
      title="Done"
      :description="notice"
    />

    <UCard v-if="!error" class="mb-4">
      <div class="grid gap-3 text-sm sm:grid-cols-2 xl:grid-cols-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
            By admission year
          </p>
          <div class="mt-1 flex flex-wrap gap-1.5">
            <UBadge
              v-for="entry in sortedCountEntries(admissionYearCounts, 'desc')"
              :key="entry.key"
              color="info"
              variant="subtle"
            >
              {{ entry.key }}: {{ entry.count }}
            </UBadge>
            <span
              v-if="Object.keys(admissionYearCounts).length === 0"
              class="text-xs text-gray-400"
            >
              No admission years recorded
            </span>
          </div>
        </div>
        <div>
          <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
            By level
          </p>
          <div class="mt-1 flex flex-wrap gap-1.5">
            <UBadge
              v-for="entry in Object.entries(levelCounts)"
              :key="entry[0]"
              color="neutral"
              variant="subtle"
            >
              {{ LEVEL_LABELS[entry[0]] ?? entry[0] }}: {{ entry[1] }}
            </UBadge>
            <span
              v-if="Object.keys(levelCounts).length === 0"
              class="text-xs text-gray-400"
            >
              No levels recorded
            </span>
          </div>
        </div>
        <div>
          <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Year on campus
          </p>
          <div class="mt-1 flex flex-wrap gap-1.5">
            <UBadge
              v-for="entry in sortedCountEntries(yearOnCampusCounts, 'asc')"
              :key="entry.key"
              color="success"
              variant="subtle"
            >
              Year {{ entry.key }}: {{ entry.count }}
            </UBadge>
            <span
              v-if="Object.keys(yearOnCampusCounts).length === 0"
              class="text-xs text-gray-400"
            >
              No year-on-campus counts
            </span>
          </div>
        </div>
        <div>
          <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Campus matching
          </p>
          <div class="mt-1 flex flex-wrap gap-1.5">
            <UBadge color="success" variant="subtle">
              Matched: {{ campusMatchCounts.matched }}
            </UBadge>
            <UBadge color="warning" variant="subtle">
              Needs call: {{ campusMatchCounts.needs_call }}
            </UBadge>
            <UBadge color="neutral" variant="subtle">
              Unmatched: {{ campusMatchCounts.unmatched }}
            </UBadge>
          </div>
        </div>
      </div>
    </UCard>

    <UCard v-if="!error">
      <div class="mb-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
        <UInput
          v-model="search"
          icon="i-lucide-search"
          placeholder="Search student, institution, officer…"
          aria-label="Search undergraduates"
          class="lg:col-span-2"
        />
        <USelect v-model="zoneFilter" :items="zoneOptions" aria-label="Filter by zone" />
        <USelect
          v-model="branchFilter"
          :items="branchOptions"
          aria-label="Filter by branch"
        />
        <USelect
          v-model="levelFilter"
          :items="levelOptions"
          aria-label="Filter by level"
        />
        <USelect
          v-model="afcfFilter"
          :items="afcfOptions"
          aria-label="Filter by AFCF handshake"
        />
      </div>
      <div class="mb-3 flex flex-wrap justify-end gap-2">
        <ColumnVisibilityMenu v-model="visibleKeys" :columns="columns" />
        <UButton
          color="neutral"
          variant="outline"
          size="sm"
          icon="i-lucide-download"
          label="Export CSV"
          @click="exportCsv"
        />
      </div>

      <div
        v-if="selectedIds.length > 0"
        class="mb-3 flex flex-wrap items-center gap-2 rounded-lg border border-primary-200 bg-primary-50 p-3 text-sm dark:border-primary-800 dark:bg-primary-950/40"
      >
        <span class="font-medium">{{ selectedIds.length }} selected</span>
        <USelect
          v-model="bulkOfficer"
          :items="bulkOfficerOptions"
          class="min-w-72"
          aria-label="Assign home youth officer"
        />
        <UButton
          size="sm"
          icon="i-lucide-user-check"
          label="Assign home youth officer"
          :loading="bulkAssigning"
          :disabled="bulkOfficer === '__none__'"
          @click="assignBulkOfficer"
        />
        <UButton
          size="sm"
          color="neutral"
          variant="ghost"
          label="Clear selection"
          @click="selectedIds = []"
        />
      </div>

      <div
        v-if="pending"
        role="status"
        aria-live="polite"
        aria-label="Loading"
        class="flex justify-center py-10"
      >
        <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
      </div>
      <div v-else-if="sortedRows.length === 0" class="py-6 text-sm text-gray-500">
        <p>
          No undergraduates match these filters. A person appears automatically when their
          church profile has Education level = Undergraduate, and their campus student
          record is created automatically once they show as on campus.
        </p>
      </div>
      <div v-else class="overflow-x-auto">
        <table class="min-w-full text-left text-sm">
          <thead>
            <tr class="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">
              <th class="w-9 px-2 py-2">
                <UCheckbox
                  :model-value="allSelected"
                  aria-label="Select all undergraduate rows"
                  @update:model-value="toggleAllSelected"
                />
              </th>
              <SortableTh
                v-if="isVisible('person')"
                label="Student"
                column-key="person"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('institution')"
                label="Institution"
                column-key="institution"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('campus')"
                label="Campus"
                column-key="campus"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('course')"
                label="Course"
                column-key="course"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('level')"
                label="Level"
                column-key="level"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('admission_year')"
                label="Adm. year"
                column-key="admission_year"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('year_on_campus')"
                label="Year on campus"
                column-key="year_on_campus"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('graduation_year')"
                label="Exp. graduation"
                column-key="graduation_year"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('afcf')"
                label="AFCF handshake"
                column-key="afcf"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('checkin')"
                label="YDD check-in"
                column-key="checkin"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('zone')"
                label="Zone"
                column-key="zone"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('home_branch')"
                label="Home branch"
                column-key="home_branch"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('home_officer')"
                label="Home youth officer"
                column-key="home_officer"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('school_branch')"
                label="School branch church"
                column-key="school_branch"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('coordinator')"
                label="Campus coordinator"
                column-key="coordinator"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <SortableTh
                v-if="isVisible('contact')"
                label="YDD contact log"
                column-key="contact"
                :sort-key="sortKey"
                :sort-dir="sortDir"
                @sort="toggleSort"
              />
              <th class="px-3 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
            <tr
              v-for="(r, index) in sortedRows"
              :key="r.id"
              :class="index % 2 === 1 ? 'bg-gray-50 dark:bg-gray-900/60' : ''"
            >
              <td class="px-2 py-2">
                <UCheckbox
                  :model-value="selectedIds.includes(r.id)"
                  :aria-label="`Select ${r.person_name ?? 'student'}`"
                  @update:model-value="
                    (value: boolean | 'indeterminate') => toggleSelected(r.id, value)
                  "
                />
              </td>
              <td v-if="isVisible('person')" class="px-3 py-2 font-medium">
                <span>{{ r.person_name ?? '—' }}</span>
                <UBadge
                  v-if="r.source === 'people'"
                  color="warning"
                  variant="subtle"
                  class="ml-1"
                >
                  Sync pending
                </UBadge>
              </td>
              <td v-if="isVisible('institution')" class="px-3 py-2">
                {{ r.institution_name ?? '—' }}
              </td>
              <td v-if="isVisible('campus')" class="px-3 py-2">
                <span v-if="r.campus">{{ r.campus }}</span>
                <UBadge
                  v-else-if="r.campus_match_status === 'needs_call'"
                  color="warning"
                  variant="subtle"
                  size="xs"
                >
                  Needs call
                </UBadge>
                <span v-else class="text-gray-400">—</span>
              </td>
              <td v-if="isVisible('course')" class="px-3 py-2">{{ r.course ?? '—' }}</td>
              <td v-if="isVisible('level')" class="px-3 py-2">
                {{ LEVEL_LABELS[r.level ?? ''] ?? r.level ?? '—' }}
              </td>
              <td v-if="isVisible('admission_year')" class="px-3 py-2">
                {{ r.admission_year ?? '—' }}
              </td>
              <td v-if="isVisible('year_on_campus')" class="px-3 py-2">
                {{ r.year_on_campus ?? '—' }}
              </td>
              <td v-if="isVisible('graduation_year')" class="px-3 py-2">
                {{ r.graduation_year ?? '—' }}
              </td>
              <td v-if="isVisible('afcf')" class="px-3 py-2">
                <UBadge
                  :color="
                    r.afcf_handshake_status === 'active' ||
                    r.afcf_handshake_status === 'connected'
                      ? 'success'
                      : 'neutral'
                  "
                  variant="subtle"
                >
                  {{
                    AFCF_LABELS[r.afcf_handshake_status ?? ''] ??
                    r.afcf_handshake_status ??
                    '—'
                  }}
                </UBadge>
              </td>
              <td v-if="isVisible('checkin')" class="px-3 py-2">
                {{ r.checkin_date ?? '—' }}
                <div v-if="r.next_checkup_date" class="text-[11px] text-gray-400">
                  next {{ r.next_checkup_date }}
                </div>
              </td>
              <td v-if="isVisible('zone')" class="px-3 py-2">{{ r.zone_name ?? '—' }}</td>
              <td v-if="isVisible('home_branch')" class="px-3 py-2">
                {{ r.branch_name ?? '—' }}
              </td>
              <td v-if="isVisible('home_officer')" class="px-3 py-2 text-xs">
                <template v-if="r.home_officer_name">
                  <span class="block font-medium text-gray-800 dark:text-gray-100">
                    {{ r.home_officer_name }}
                  </span>
                  <span class="text-gray-500">
                    {{ r.home_officer_role_label ?? r.home_officer_role ?? '' }}
                    <span v-if="r.home_officer_phone"> · {{ r.home_officer_phone }}</span>
                  </span>
                </template>
                <span v-else class="text-gray-400">Unassigned</span>
              </td>
              <td v-if="isVisible('school_branch')" class="px-3 py-2">
                {{ r.school_branch ?? '—' }}
              </td>
              <td v-if="isVisible('coordinator')" class="px-3 py-2">
                <template v-if="r.coordinator_name || r.coordinator_phone">
                  <span class="block">{{ r.coordinator_name ?? '—' }}</span>
                  <a
                    v-if="r.coordinator_phone"
                    :href="`tel:${r.coordinator_phone}`"
                    class="text-xs text-primary-600 hover:underline"
                  >
                    {{ r.coordinator_phone }}
                  </a>
                </template>
                <span v-else class="text-gray-400">—</span>
              </td>
              <td v-if="isVisible('contact')" class="px-3 py-2 text-xs">
                <template v-if="r.last_contact_date">
                  <span class="block">{{ r.last_contact_date }}</span>
                  <span class="text-gray-500">
                    {{ r.contact_count ?? 0 }} record{{
                      (r.contact_count ?? 0) === 1 ? '' : 's'
                    }}
                    ·
                    {{
                      UNDERGRADUATE_CONTACT_MODE_LABELS[r.last_contact_mode ?? ''] ??
                      r.last_contact_mode ??
                      ''
                    }}
                  </span>
                </template>
                <span v-else class="text-gray-400">No contact yet</span>
              </td>
              <td class="px-3 py-2">
                <div class="flex flex-wrap items-center gap-1">
                  <template v-if="r.campus_student_id">
                    <UButton
                      size="xs"
                      color="primary"
                      variant="soft"
                      icon="i-lucide-phone-call"
                      label="Log call/chat"
                      @click="openContact(r)"
                    />
                    <UTooltip text="Edit undergraduate record">
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-pencil"
                        aria-label="Edit undergraduate record"
                        @click="openEdit(r)"
                      />
                    </UTooltip>
                    <UTooltip text="Open campus care record">
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="ghost"
                        icon="i-lucide-building-2"
                        aria-label="Open campus care record"
                        :to="`/campus/students/${r.campus_student_id}`"
                      />
                    </UTooltip>
                  </template>
                  <UTooltip text="Open person profile">
                    <UButton
                      :to="`/people/${r.person}`"
                      size="xs"
                      color="neutral"
                      variant="ghost"
                      icon="i-lucide-user"
                      aria-label="Open person profile"
                    />
                  </UTooltip>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </UCard>

    <UModal v-model:open="showEdit" title="Undergraduate record" :dismissible="false">
      <template #body>
        <p class="mb-3 text-sm text-gray-600 dark:text-gray-300">
          <strong>{{ editing?.person_name ?? 'Student' }}</strong>
          <span v-if="editing?.institution_name"> · {{ editing.institution_name }}</span>
        </p>
        <div class="grid gap-3 sm:grid-cols-2">
          <UFormField label="Institution" class="sm:col-span-2">
            <USelect
              :model-value="editForm.institution"
              :items="institutionOptions"
              placeholder="Choose institution…"
              class="w-full"
              @update:model-value="
                (value: string) => {
                  editForm.institution = value
                  editForm.campus = ''
                }
              "
            />
          </UFormField>
          <UFormField label="Campus">
            <USelect
              v-model="editForm.campus"
              :items="editCampusOptions"
              placeholder="Choose campus…"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Year on campus (computed)">
            <UInput
              :model-value="
                editForm.admission_year
                  ? (computeYearOnCampus(Number(editForm.admission_year)) ?? '')
                  : ''
              "
              disabled
              class="w-full"
            />
          </UFormField>
          <UFormField label="Course">
            <UInput v-model="editForm.course" class="w-full" />
          </UFormField>
          <UFormField label="Level">
            <USelect
              v-model="editForm.level"
              :items="[
                { label: 'Freshman (100L)', value: 'freshman' },
                { label: 'Sophomore (200L)', value: 'sophomore' },
                { label: 'Junior (300L)', value: 'junior' },
                { label: 'Senior (400L)', value: 'senior' },
                { label: 'Final year', value: 'final_year' },
                { label: 'Other', value: 'other' },
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Admission year">
            <UInput v-model="editForm.admission_year" type="number" class="w-full" />
          </UFormField>
          <UFormField label="Expected graduation year">
            <UInput v-model="editForm.graduation_year" type="number" class="w-full" />
          </UFormField>
          <UFormField label="Home youth officer" class="sm:col-span-2">
            <USelect
              v-model="editForm.home_officer"
              :items="editOfficerOptions"
              class="w-full"
            />
            <p class="mt-1 text-xs text-gray-500">
              Branch youth officers for this student's home branch. Manage them under
              Youth officers.
            </p>
          </UFormField>
          <UFormField label="AFCF handshake">
            <USelect
              v-model="editForm.afcf_handshake_status"
              :items="[
                { label: 'Not contacted', value: 'not_contacted' },
                { label: 'Contacted', value: 'contacted' },
                { label: 'Connected', value: 'connected' },
                { label: 'Active', value: 'active' },
                { label: 'Declined', value: 'declined' },
              ]"
              class="w-full"
            />
          </UFormField>
          <UFormField label="AFCF handshake date">
            <UInput v-model="editForm.afcf_handshake_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Next check-up">
            <UInput v-model="editForm.next_checkup_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="School branch church" class="sm:col-span-2">
            <UInput
              v-model="editForm.school_branch"
              placeholder="Campus fellowship or school branch church"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Notes" class="sm:col-span-2">
            <UInput v-model="editForm.notes" class="w-full" />
          </UFormField>
        </div>
        <UAlert
          v-if="formError"
          class="mt-3"
          color="error"
          variant="subtle"
          title="Could not save"
          :description="formError"
        />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="showEdit = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save"
            :loading="saving"
            @click="saveEdit"
          />
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="showContact"
      :title="`YDD contact record — ${contactStudent?.person_name ?? 'Undergraduate'}`"
      :dismissible="false"
    >
      <template #body>
        <UAlert
          v-if="contactNotice"
          class="mb-3"
          color="success"
          variant="subtle"
          :title="contactNotice"
        />
        <UAlert
          v-if="contactError"
          class="mb-3"
          color="error"
          variant="subtle"
          title="Contact log error"
          :description="contactError"
        />
        <div class="grid gap-3 sm:grid-cols-3">
          <UFormField label="Date">
            <UInput v-model="contactForm.contact_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Mode">
            <USelect
              v-model="contactForm.contact_mode"
              :items="contactModeOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField
            v-if="contactForm.contact_mode === 'other'"
            label="What does 'Other' entail?"
            required
          >
            <UInput
              v-model="contactForm.other_mode_detail"
              placeholder="e.g. WhatsApp voice note, home visit by officer"
              class="w-full"
            />
          </UFormField>
        </div>
        <UFormField label="Summary note" class="mt-3" required>
          <UTextarea
            v-model="contactForm.summary_note"
            class="w-full"
            :rows="2"
            placeholder="Brief summary of this call/chat/contact"
          />
        </UFormField>
        <div class="mt-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <h3 class="text-sm font-semibold">Spirituality</h3>
          <div class="mt-2 flex flex-wrap gap-4">
            <UCheckbox
              v-model="contactForm.fellowship_attending"
              label="Attends fellowship"
            />
            <UCheckbox v-model="contactForm.church_attending" label="Attends church" />
          </div>
          <UTextarea
            v-model="contactForm.spirituality_notes"
            class="mt-2 w-full"
            :rows="2"
            placeholder="Fellowship / church notes"
          />
        </div>
        <div class="mt-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <h3 class="text-sm font-semibold">Welfare</h3>
          <div class="mt-2 flex flex-wrap gap-4">
            <UCheckbox v-model="contactForm.welfare_food" label="Food need" />
            <UCheckbox v-model="contactForm.welfare_health" label="Health need" />
            <UCheckbox v-model="contactForm.welfare_finance" label="Finance need" />
          </div>
          <UTextarea
            v-model="contactForm.welfare_notes"
            class="mt-2 w-full"
            :rows="2"
            placeholder="Welfare notes"
          />
        </div>
        <div class="mt-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800">
          <h3 class="text-sm font-semibold">Academics</h3>
          <div class="mt-2 grid gap-3 sm:grid-cols-2">
            <UFormField label="Current / last GP">
              <UInput
                v-model="contactForm.current_gp"
                type="number"
                step="0.01"
                min="0"
                class="w-full"
              />
            </UFormField>
            <UFormField label="CGPA">
              <UInput
                v-model="contactForm.cgpa"
                type="number"
                step="0.01"
                min="0"
                class="w-full"
              />
            </UFormField>
          </div>
          <UTextarea
            v-model="contactForm.academics_notes"
            class="mt-2 w-full"
            :rows="2"
            placeholder="Academic notes"
          />
        </div>

        <div class="mt-4">
          <h3 class="text-xs font-semibold uppercase tracking-wide text-gray-500">
            Previous contact records
          </h3>
          <p
            v-if="contactPending"
            role="status"
            aria-live="polite"
            class="mt-2 text-sm text-gray-500"
          >
            Loading…
          </p>
          <p v-else-if="contactLogs.length === 0" class="mt-2 text-sm text-gray-500">
            No call/chat records yet.
          </p>
          <ul v-else class="mt-2 max-h-56 space-y-2 overflow-y-auto text-xs">
            <li
              v-for="log in contactLogs"
              :key="String(log.id)"
              class="rounded-lg border border-gray-200 p-2 dark:border-gray-800"
            >
              <div class="flex flex-wrap items-center justify-between gap-2 font-medium">
                <span>
                  {{ String(log.contact_date ?? '') }} ·
                  {{
                    UNDERGRADUATE_CONTACT_MODE_LABELS[String(log.contact_mode ?? '')] ??
                    String(log.contact_mode ?? '')
                  }}
                  <span v-if="log.contact_mode === 'other' && log.other_mode_detail">
                    ({{ String(log.other_mode_detail) }})
                  </span>
                </span>
                <span class="text-gray-500">{{ String(log.officer_name ?? '') }}</span>
              </div>
              <p
                v-if="log.summary_note"
                class="mt-1 font-medium text-gray-800 dark:text-gray-100"
              >
                Summary: {{ String(log.summary_note) }}
              </p>
              <p class="mt-1 text-gray-600 dark:text-gray-300">
                Fellowship: {{ log.fellowship_attending ? 'yes' : 'no' }} · Church:
                {{ log.church_attending ? 'yes' : 'no' }} ·
                <span v-if="log.spirituality_notes">
                  {{ String(log.spirituality_notes) }}
                </span>
              </p>
              <p class="text-gray-600 dark:text-gray-300">
                Welfare: food {{ log.welfare_food ? 'yes' : 'no' }}, health
                {{ log.welfare_health ? 'yes' : 'no' }}, finance
                {{ log.welfare_finance ? 'yes' : 'no' }}
                <span v-if="log.welfare_notes"> · {{ String(log.welfare_notes) }}</span>
              </p>
              <p class="text-gray-600 dark:text-gray-300">
                Academics: GP {{ log.current_gp ?? '—' }} · CGPA
                {{ log.cgpa ?? '—' }}
                <span v-if="log.academics_notes">
                  · {{ String(log.academics_notes) }}</span
                >
              </p>
            </li>
          </ul>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Close"
            @click="showContact = false"
          />
          <UButton
            icon="i-lucide-save"
            label="Save contact record"
            :loading="contactSaving"
            @click="saveContact"
          />
        </div>
      </template>
    </UModal>
    <UModal
      v-model:open="matchingOpen"
      title="Institution & campus matching"
      description="Match the free-text institution names on people profiles to the campus directory. If you are not sure, log a call report instead of guessing."
      :dismissible="false"
    >
      <template #body>
        <UAlert
          v-if="matchingNotice"
          class="mb-3"
          color="success"
          variant="subtle"
          :title="matchingNotice"
        />
        <UAlert
          v-if="matchingError"
          class="mb-3"
          color="error"
          variant="subtle"
          title="Matching error"
          :description="matchingError"
        />
        <div
          v-if="matchingPending"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="flex justify-center py-6"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-5 animate-spin text-gray-400"
          />
        </div>
        <p v-else-if="matchingRows.length === 0" class="text-sm text-gray-500">
          No free-text institution records found.
        </p>
        <div v-else class="max-h-[60vh] space-y-3 overflow-y-auto pr-1">
          <div
            v-for="row in matchingRows"
            :key="row.raw_institution"
            class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          >
            <div class="flex flex-wrap items-center gap-2">
              <span class="font-medium">{{ row.raw_institution }}</span>
              <UBadge color="neutral" variant="subtle">
                {{ row.student_count }} student{{ row.student_count === 1 ? '' : 's' }}
              </UBadge>
              <UBadge
                :color="row.status === 'matched' ? 'success' : 'warning'"
                variant="subtle"
              >
                {{ row.status.replace(/_/g, ' ') }}
              </UBadge>
              <span v-if="row.matched_count > 0" class="text-xs text-gray-500">
                {{ row.matched_count }} matched
              </span>
            </div>
            <div class="mt-2 grid gap-2 sm:grid-cols-2">
              <USelect
                :model-value="matchFormFor(row.raw_institution).institution"
                :items="institutionOptions"
                placeholder="Choose institution…"
                class="w-full"
                aria-label="Match institution"
                @update:model-value="
                  (value: string) =>
                    setMatchField(row.raw_institution, 'institution', value)
                "
              />
              <USelect
                :model-value="matchFormFor(row.raw_institution).campus"
                :items="
                  campusOptionsFor(
                    matchFormFor(row.raw_institution).institution,
                    matchFormFor(row.raw_institution).campus,
                  )
                "
                placeholder="Choose campus…"
                class="w-full"
                aria-label="Match campus"
                @update:model-value="
                  (value: string) => setMatchField(row.raw_institution, 'campus', value)
                "
              />
              <UInput
                :model-value="matchFormFor(row.raw_institution).note"
                placeholder="Call report / reason not sure"
                class="w-full sm:col-span-2"
                @update:model-value="
                  (value: string) => setMatchField(row.raw_institution, 'note', value)
                "
              />
            </div>
            <div class="mt-2 flex flex-wrap gap-2">
              <UButton
                size="xs"
                color="primary"
                icon="i-lucide-check"
                label="Match students"
                :disabled="!matchFormFor(row.raw_institution).institution"
                :loading="matchSaving === `${row.raw_institution}:matched`"
                @click="saveMatch(row, 'matched')"
              />
              <UButton
                size="xs"
                color="warning"
                variant="outline"
                icon="i-lucide-phone-call"
                label="Not sure — log call"
                :loading="matchSaving === `${row.raw_institution}:needs_call`"
                @click="saveMatch(row, 'needs_call')"
              />
            </div>
            <p v-if="row.note" class="mt-1 text-xs text-gray-500">
              Last report: {{ row.note }}
              <span v-if="row.updated_at">
                · {{ new Date(row.updated_at).toLocaleString() }}
              </span>
            </p>
          </div>
        </div>
      </template>
      <template #footer>
        <div class="flex w-full justify-end">
          <UButton
            color="neutral"
            variant="ghost"
            label="Close"
            @click="matchingOpen = false"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
