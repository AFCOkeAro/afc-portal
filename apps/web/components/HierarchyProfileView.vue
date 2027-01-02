<script setup lang="ts">
import { COLLECTIONS } from '@afc/shared'
import type { HierarchyProfile } from '~/server/utils/hierarchy-profile'
import { formatInt, formatMoney } from '~/utils/format'

/**
 * Hierarchy profile (board request Dec 2026): the progress report for a
 * branch / zone / area on one page — overview, attendance with growth,
 * blessings, workers, departmental heads (with an add button when absent),
 * conference centres (zone/area), outreach, finance (role-gated), events +
 * expenses (role-gated), frontage, brief history and a timeline.
 *
 * Data: GET /api/profiles/:kind/:id — fail-closed scope; year defaults to
 * the latest data-bearing window on the server.
 */
definePageMeta({ middleware: 'staff' })

const route = useRoute()
const api = useApi()
const permissions = usePermissions()
const runtimeConfig = useRuntimeConfig()

const weeklyAttendanceBase = computed(() => {
  const configured = String(runtimeConfig.public?.siteUrl ?? '')
    .trim()
    .replace(/\/+$/, '')
  if (configured) return `${configured}/attendance/weekly`
  if (import.meta.client) return `${window.location.origin}/attendance/weekly`
  return '/attendance/weekly'
})
const branchWeeklyLink = computed(() =>
  profile.value?.code
    ? `${weeklyAttendanceBase.value}?branch_code=${encodeURIComponent(profile.value.code)}`
    : weeklyAttendanceBase.value,
)
const zoneWeeklyLink = computed(() =>
  profile.value?.code
    ? `${weeklyAttendanceBase.value}?zone_code=${encodeURIComponent(profile.value.code)}`
    : weeklyAttendanceBase.value,
)
const generatedAttendancePin = ref('')
const generatedZonePin = ref('')
async function copyAttendanceText(value: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(value)
    pinMessage.value = `${label} copied.`
  } catch {
    pinMessage.value = `${label}: ${value}`
  }
}

const kind = computed(() => {
  const path = route.path
  if (path.startsWith('/areas')) return 'area'
  if (path.startsWith('/zones')) return 'zone'
  return 'branch'
})
const id = computed(() => String(route.params.id))

const year = ref<number | undefined>(
  typeof route.query.year === 'string' && /^\d{4}$/.test(route.query.year)
    ? Number(route.query.year)
    : undefined,
)
/**
 * Shared filter bar (board Dec 2026): location (area/zone/branch) + period
 * (week/month/quarter/year/custom), preset to this unit once the profile
 * loads. The server intersects every pick with the unit's own branches.
 */
const pageScope = ref({ area: '', zone: '', branch: '' })
/**
 * Compare year (board Dec 2026): '__previous__' keeps the default
 * prior-period comparison; a calendar year compares the same dates in
 * that year (e.g. Jun 2025 vs Jun 2024, or 2025 vs 2023).
 */
const compareYear = ref('__previous__')
const compareOptions = [
  { label: 'Previous period (default)', value: '__previous__' },
  { label: '2026 (same dates)', value: '2026' },
  { label: '2025 (same dates)', value: '2025' },
  { label: '2024 (same dates)', value: '2024' },
  { label: '2023 (same dates)', value: '2023' },
]
function pickCompareYear(value: string): void {
  compareYear.value = value
}
const pageTime = ref({ preset: 'year' as const, from: '', to: '' })
const timeTouched = ref(false)
let scopePreset = false

function presetWindow(preset: string): { from: string; to: string } {
  const today = new Date()
  const iso = (d: Date) => d.toISOString().slice(0, 10)
  const start = new Date(today)
  if (preset === 'week') start.setDate(start.getDate() - start.getDay())
  else if (preset === 'month') start.setDate(1)
  else if (preset === 'quarter')
    start.setMonth(start.getMonth() - (start.getMonth() % 3), 1)
  else start.setFullYear(start.getFullYear(), 0, 1)
  return { from: iso(start), to: iso(today) }
}

const profileQuery = computed(() => {
  const query: Record<string, string> = {}
  if (year.value) query.year = String(year.value)
  if (timeTouched.value) {
    const window =
      pageTime.value.preset === 'custom'
        ? { from: pageTime.value.from, to: pageTime.value.to }
        : presetWindow(pageTime.value.preset)
    if (window.from) query.from = window.from
    if (window.to) query.to = window.to
  }
  if (compareYear.value !== '__previous__') query.compare_year = compareYear.value
  if (pageScope.value.area) query.area = pageScope.value.area
  if (pageScope.value.zone) query.zone = pageScope.value.zone
  if (pageScope.value.branch) query.branch = pageScope.value.branch
  return query
})

const {
  data: profile,
  pending,
  error: loadError,
  refresh: refreshProfile,
} = await useAsyncData(
  `profile-${kind.value}-${id.value}-${year.value ?? 'auto'}`,
  () =>
    api.get<HierarchyProfile>(`/api/profiles/${kind.value}/${id.value}`, {
      query: profileQuery.value,
    }),
  { watch: [id, profileQuery] },
)

/* ---- Leadership pointer (area overseer / zonal pastor / branch pastor) ---- */
const leadershipCollection = computed(() =>
  kind.value === 'area'
    ? COLLECTIONS.areas
    : kind.value === 'zone'
      ? COLLECTIONS.zones
      : COLLECTIONS.branches,
)
const canEditLeadership = computed(() =>
  permissions.can(leadershipCollection.value, 'update'),
)
const showLeadership = ref(false)
const leaderPick = ref('')
const leaderActing = ref(false)
const leaderExtraScopes = ref<string[]>([])
const leadershipSaving = ref(false)
const leadershipError = ref('')
const { personOptions, personPending, onPersonSearch } = usePersonSearch()
const leadershipItems = computed(() => {
  const items = [...personOptions.value]
  const current = profile.value?.leadership
  if (
    current?.personId &&
    current.personName &&
    !items.some((option) => option.value === current.personId)
  ) {
    items.unshift({ label: current.personName, value: current.personId })
  }
  return items
})
function openLeadership(): void {
  const current = profile.value?.leadership
  leaderPick.value = current?.personId ?? ''
  leaderActing.value = current?.acting === true
  leaderExtraScopes.value = []
  leadershipError.value = ''
  showLeadership.value = true
}
async function saveLeadership(): Promise<void> {
  leadershipSaving.value = true
  leadershipError.value = ''
  try {
    const personId = leaderPick.value.trim() || null
    const path =
      kind.value === 'area'
        ? `/api/areas/${id.value}`
        : kind.value === 'zone'
          ? `/api/zones/${id.value}`
          : `/api/branches/${id.value}`
    const payload =
      kind.value === 'area'
        ? { overseer: personId, overseer_acting: personId ? leaderActing.value : false }
        : kind.value === 'zone'
          ? { leader: personId, leader_acting: personId ? leaderActing.value : false }
          : { pastor: personId, pastor_acting: personId ? leaderActing.value : false }
    await api.patch(path, payload)
    if (personId) {
      for (const target of leaderExtraScopes.value) {
        const [scopeType, scopeId] = target.split(':')
        if (!scopeId) continue
        if (scopeType === 'zone') {
          await api.patch(`/api/zones/${scopeId}`, {
            leader: personId,
            leader_acting: leaderActing.value,
          })
        } else if (scopeType === 'area') {
          await api.patch(`/api/areas/${scopeId}`, {
            overseer: personId,
            overseer_acting: leaderActing.value,
          })
        }
      }
    }
    showLeadership.value = false
    await Promise.all([refreshProfile(), refreshLeadershipRoles()])
  } catch (cause) {
    leadershipError.value =
      cause instanceof Error ? cause.message : 'Could not update leadership'
  } finally {
    leadershipSaving.value = false
  }
}
async function clearLeadership(): Promise<void> {
  leaderPick.value = ''
  leaderActing.value = false
  leaderExtraScopes.value = []
  await saveLeadership()
}

/* ---- Configurable Branch / Zone / Area leadership roles (0238) ---- */
interface LeadershipRoleRow {
  id: string
  key: string
  name: string
  notes: string | null
  sort_order: number
  appointment_id: string | null
  person: string | null
  person_name: string | null
  assistant_person: string | null
  assistant_person_name: string | null
  acting: boolean
  started_at: string | null
  linked_departments?: Array<{ id: string; name: string }>
}
interface LeadershipRoleList {
  scope_type: 'branch' | 'zone' | 'area'
  scope_id: string
  roles: LeadershipRoleRow[]
  youth_leader_candidates: Array<{
    id: string
    person: string
    person_name: string
    role: string
    role_label: string
    status: string
    is_zone_officer?: boolean
  }>
  related_scopes?: Array<{
    scope_type: 'branch' | 'zone' | 'area'
    scope_id: string
    name: string
  }>
}
interface LeadershipPositionRow {
  id: string
  key: string
  name: string
  notes: string | null
  sort_order: number
  is_active: boolean
}
const {
  data: leadershipRolesData,
  pending: leadershipRolesPending,
  error: leadershipRolesError,
  refresh: refreshLeadershipRoles,
} = await useAsyncData(
  `profile-leadership-roles-${kind.value}-${id.value}`,
  () =>
    api
      .get<{ data: LeadershipRoleList }>('/api/leadership/roles', {
        query: { scope_type: kind.value, scope_id: id.value },
      })
      .then((response) => response.data),
  { watch: [kind, id] },
)
const canManagePositions = computed(() =>
  permissions.can(COLLECTIONS.leadershipPositions, 'update'),
)
const canAssignRoles = computed(
  () =>
    permissions.can(COLLECTIONS.leadershipAppointments, 'create') &&
    permissions.can(COLLECTIONS.leadershipAppointments, 'update'),
)

const showRoleModal = ref(false)
const roleTarget = ref<LeadershipRoleRow | null>(null)
const rolePersonPick = ref('')
const roleActing = ref(false)
const roleExtraScopes = ref<string[]>([])
const roleSaving = ref(false)
const roleError = ref('')
const showAssistantModal = ref(false)
const assistantTarget = ref<LeadershipRoleRow | null>(null)
const assistantPersonPick = ref('')
const assistantSaving = ref(false)
const assistantError = ref('')
const assistantNeedsHead = computed(() => !assistantTarget.value?.person)
const {
  personOptions: rolePersonOptions,
  personPending: rolePersonPending,
  onPersonSearch: onRolePersonSearch,
} = usePersonSearch()
const rolePersonItems = computed(() => {
  const items: Array<{ label: string; value: string }> = []
  if (roleTarget.value?.key === 'youth_leader') {
    for (const candidate of leadershipRolesData.value?.youth_leader_candidates ?? []) {
      items.push({
        label: `${candidate.person_name} · ${candidate.role_label}${
          candidate.status === 'acting' ? ' (Acting)' : ''
        }${candidate.is_zone_officer ? ' · zone double' : ''} — current Youth Official`,
        value: candidate.person,
      })
    }
  }
  for (const option of rolePersonOptions.value) {
    if (!items.some((item) => item.value === option.value)) items.push(option)
  }
  const current = roleTarget.value
  if (
    current?.person &&
    current.person_name &&
    !items.some((option) => option.value === current.person)
  ) {
    items.unshift({ label: current.person_name, value: current.person })
  }
  return items
})
const assistantPersonItems = computed(() => {
  const current = assistantTarget.value
  const items = rolePersonOptions.value.filter(
    (option) => option.value !== current?.person,
  )
  if (
    current?.assistant_person &&
    current.assistant_person_name &&
    !items.some((option) => option.value === current.assistant_person)
  ) {
    items.unshift({
      label: current.assistant_person_name,
      value: current.assistant_person,
    })
  }
  return items
})
function roleSupportsAssistant(role: LeadershipRoleRow): boolean {
  return /usher|treasurer/i.test(String(role.key ?? ''))
}
function onRoleSearch(term: string): void {
  onRolePersonSearch(term)
}
function openAssistantModal(role: LeadershipRoleRow): void {
  assistantTarget.value = role
  assistantPersonPick.value = role.assistant_person ?? ''
  assistantError.value = ''
  showAssistantModal.value = true
}
async function saveAssistant(): Promise<void> {
  if (!assistantTarget.value) return
  if (!assistantTarget.value.person) {
    assistantError.value = 'Assign the main role holder before adding an assistant'
    return
  }
  assistantSaving.value = true
  assistantError.value = ''
  try {
    await api.post('/api/leadership/roles/assistant', {
      scope_type: kind.value,
      scope_id: id.value,
      position_key: assistantTarget.value.key,
      person: assistantPersonPick.value.trim() || null,
    })
    showAssistantModal.value = false
    await refreshLeadershipRoles()
  } catch (cause) {
    assistantError.value =
      cause instanceof Error ? cause.message : 'Could not update that role assistant'
  } finally {
    assistantSaving.value = false
  }
}
async function clearAssistant(): Promise<void> {
  assistantPersonPick.value = ''
  await saveAssistant()
}
function openAssistantHeadRole(): void {
  const role = assistantTarget.value
  showAssistantModal.value = false
  if (role) openRoleModal(role)
}
function openRoleModal(role: LeadershipRoleRow): void {
  roleTarget.value = role
  rolePersonPick.value = role.person ?? ''
  roleActing.value = role.acting === true
  roleExtraScopes.value = []
  roleError.value = ''
  showRoleModal.value = true
}
async function saveRole(): Promise<void> {
  if (!roleTarget.value) return
  roleSaving.value = true
  roleError.value = ''
  try {
    await api.post('/api/leadership/roles', {
      scope_type: kind.value,
      scope_id: id.value,
      position_key: roleTarget.value.key,
      person: rolePersonPick.value.trim() || null,
      acting: rolePersonPick.value.trim() ? roleActing.value : false,
      extra_scopes: roleExtraScopes.value.flatMap(
        (
          target: string,
        ): Array<{ scope_type: 'branch' | 'zone' | 'area'; scope_id: string }> => {
          const [scopeType, scopeId] = target.split(':')
          if (
            (scopeType === 'branch' || scopeType === 'zone' || scopeType === 'area') &&
            scopeId
          ) {
            return [{ scope_type: scopeType, scope_id: scopeId }]
          }
          return []
        },
      ),
    })
    showRoleModal.value = false
    await refreshLeadershipRoles()
  } catch (cause) {
    roleError.value =
      cause instanceof Error ? cause.message : 'Could not update that leadership role'
  } finally {
    roleSaving.value = false
  }
}
async function clearRole(role: LeadershipRoleRow): Promise<void> {
  roleError.value = ''
  roleSaving.value = true
  try {
    await api.post('/api/leadership/roles', {
      scope_type: kind.value,
      scope_id: id.value,
      position_key: role.key,
      person: null,
      acting: false,
    })
    await refreshLeadershipRoles()
  } catch (cause) {
    roleError.value =
      cause instanceof Error ? cause.message : 'Could not clear that leadership role'
  } finally {
    roleSaving.value = false
  }
}

/* ---- Manage the configurable role list ---- */
const showManageRoles = ref(false)
const positionRows = ref<LeadershipPositionRow[]>([])
const positionPending = ref(false)
const positionSaving = ref(false)
const positionError = ref('')
const positionMessage = ref('')
const newPositionName = ref('')
const newPositionNotes = ref('')
const editingPositionId = ref<string | null>(null)
const editingPositionName = ref('')
const editingPositionNotes = ref('')
async function loadPositions(): Promise<void> {
  positionPending.value = true
  positionError.value = ''
  try {
    const response = await api.get<{ data: LeadershipPositionRow[] }>(
      '/api/leadership/positions',
    )
    positionRows.value = response.data ?? []
  } catch (cause) {
    positionError.value =
      cause instanceof Error ? cause.message : 'Could not load leadership roles'
  } finally {
    positionPending.value = false
  }
}
async function openManageRoles(): Promise<void> {
  positionError.value = ''
  positionMessage.value = ''
  editingPositionId.value = null
  showManageRoles.value = true
  await loadPositions()
}
function startEditPosition(position: LeadershipPositionRow): void {
  editingPositionId.value = position.id
  editingPositionName.value = position.name
  editingPositionNotes.value = position.notes ?? ''
}
async function addPosition(): Promise<void> {
  const name = newPositionName.value.trim()
  if (!name) return
  positionSaving.value = true
  positionError.value = ''
  positionMessage.value = ''
  try {
    await api.post('/api/leadership/positions', {
      name,
      notes: newPositionNotes.value.trim() || null,
    })
    newPositionName.value = ''
    newPositionNotes.value = ''
    positionMessage.value = 'Leadership role added.'
    await Promise.all([loadPositions(), refreshLeadershipRoles()])
  } catch (cause) {
    positionError.value =
      cause instanceof Error ? cause.message : 'Could not add that leadership role'
  } finally {
    positionSaving.value = false
  }
}
async function savePosition(position: LeadershipPositionRow): Promise<void> {
  const name = editingPositionName.value.trim()
  if (!name) return
  positionSaving.value = true
  positionError.value = ''
  positionMessage.value = ''
  try {
    await api.patch(`/api/leadership/positions/${position.id}`, {
      name,
      notes: editingPositionNotes.value.trim() || null,
    })
    editingPositionId.value = null
    positionMessage.value = 'Leadership role updated.'
    await refreshLeadershipRoles()
    await loadPositions()
  } catch (cause) {
    positionError.value =
      cause instanceof Error ? cause.message : 'Could not update that leadership role'
  } finally {
    positionSaving.value = false
  }
}
async function togglePosition(position: LeadershipPositionRow): Promise<void> {
  positionSaving.value = true
  positionError.value = ''
  positionMessage.value = ''
  try {
    await api.patch(`/api/leadership/positions/${position.id}`, {
      is_active: !position.is_active,
    })
    positionMessage.value = position.is_active
      ? 'Leadership role retired.'
      : 'Leadership role activated.'
    await refreshLeadershipRoles()
    await loadPositions()
  } catch (cause) {
    positionError.value =
      cause instanceof Error ? cause.message : 'Could not update that leadership role'
  } finally {
    positionSaving.value = false
  }
}

/** Preset the filter scope to this unit once (first profile load only).
 * immediate: the awaited fetch has already resolved by registration, so
 * without it the preset never fires and the bar opens on "All" scopes. */
watch(
  profile,
  (p: HierarchyProfile | null) => {
    if (!p || scopePreset) return
    scopePreset = true
    pageScope.value = {
      area: p.unitAreaId ?? '',
      zone: p.unitZoneId ?? '',
      branch: p.unitBranchId ?? '',
    }
  },
  { immediate: true },
)

const attendancePin = ref('')
const savingPin = ref(false)
const pinMessage = ref('')
const pinError = ref('')
async function saveAttendancePin(): Promise<void> {
  savingPin.value = true
  pinMessage.value = ''
  pinError.value = ''
  try {
    await api.post(`/api/branches/${id.value}/attendance-pin`, {
      pin: attendancePin.value,
    })
    pinMessage.value = 'Branch attendance PIN updated.'
    generatedAttendancePin.value = ''
    attendancePin.value = ''
  } catch (error) {
    pinError.value = (error as Error).message
  } finally {
    savingPin.value = false
  }
}

const generatingPin = ref(false)
async function generateAttendancePin(): Promise<void> {
  generatingPin.value = true
  pinError.value = ''
  try {
    const res = await api.post<{ data: { pin?: string } }>(
      `/api/branches/${id.value}/attendance-pin`,
      {},
    )
    generatedAttendancePin.value = res.data.pin ?? ''
    pinMessage.value = res.data.pin
      ? 'New branch code generated below — copy it now, shown once.'
      : 'Branch attendance code generated.'
  } catch (error) {
    pinError.value = (error as Error).message
  } finally {
    generatingPin.value = false
  }
}

const zonePin = ref('')
const savingZonePin = ref(false)
const generatingZonePin = ref(false)
const zonePinMessage = ref('')
const zonePinError = ref('')
async function saveZonePin(): Promise<void> {
  savingZonePin.value = true
  zonePinMessage.value = ''
  zonePinError.value = ''
  try {
    await api.post(`/api/zones/${id.value}/attendance-pin`, { pin: zonePin.value })
    zonePinMessage.value = 'Zone attendance code updated.'
    generatedZonePin.value = ''
    zonePin.value = ''
  } catch (error) {
    zonePinError.value = (error as Error).message
  } finally {
    savingZonePin.value = false
  }
}
async function generateZonePin(): Promise<void> {
  generatingZonePin.value = true
  zonePinError.value = ''
  try {
    const res = await api.post<{ data: { pin?: string } }>(
      `/api/zones/${id.value}/attendance-pin`,
      {},
    )
    generatedZonePin.value = res.data.pin ?? ''
    zonePinMessage.value = res.data.pin
      ? 'New zone code generated below — copy it now, shown once.'
      : 'Zone attendance code generated.'
  } catch (error) {
    zonePinError.value = (error as Error).message
  } finally {
    generatingZonePin.value = false
  }
}

const canFinance = computed(() => permissions.can('branch_financial_records', 'read'))
const canEvents = computed(() => permissions.can('events', 'read'))
const canExpenses = computed(() => permissions.can('event_expenses', 'read'))

const blessingsRows = computed(() => {
  const p = profile.value
  if (!p) return []
  return [
    { label: 'Salvation', value: p.blessings.salvation, key: 'Sal.' },
    { label: 'Sanctification', value: p.blessings.sanctification, key: 'Sanc.' },
    {
      label: 'Baptism of the Holy Ghost',
      value: p.blessings.baptismHolyGhost,
      key: 'Bap.',
    },
    { label: 'Re-anointing', value: p.blessings.reanointing, key: 'Rean.' },
    { label: 'Healing', value: p.blessings.healing, key: 'Heal.' },
    { label: 'Other blessings', value: p.blessings.other, key: 'Oth.' },
  ]
})

/** Quarters formatted once (template map callbacks cannot be typed). */
const quarterSummary = computed(() =>
  (profile.value?.attendance.quarters ?? []).map((q: number) => formatInt(q)).join(' · '),
)

const compareQuarterSummary = computed(() =>
  (profile.value?.attendance.compareQuarters ?? [])
    .map((q: number) => formatInt(q))
    .join(' · '),
)

function rowGrowth(row: {
  growthPct: number | null
  compareGrowthPct: number | null
}): number | null {
  return profile.value?.compare ? row.compareGrowthPct : row.growthPct
}

const growthLabel = computed(() => {
  const g = profile.value?.attendance.growthPct
  if (g === null || g === undefined) return null
  return g >= 0 ? `+${g}%` : `${g}%`
})

const quarterLabels = ['Q1', 'Q2', 'Q3', 'Q4']

/* ---- Report year selector + profile switcher + inline centre editing ---- */
const currentCalendarYear = new Date().getFullYear()
const yearChoices = computed(() => {
  const years = new Set<number>()
  for (let y = currentCalendarYear; y >= 2020; y -= 1) years.add(y)
  if (profile.value?.year) years.add(profile.value.year)
  if (profile.value?.priorYear) years.add(profile.value.priorYear)
  return [...years]
    .sort((a, b) => b - a)
    .map((y) => ({ label: String(y), value: String(y) }))
})
function pickYear(value: string): void {
  year.value = Number(value)
  timeTouched.value = false
}

type SwitchKind = 'area' | 'zone' | 'branch' | 'bsc' | 'conference'
const switchKind = ref<SwitchKind>(
  kind.value === 'area' ? 'area' : kind.value === 'zone' ? 'zone' : 'branch',
)
const switchTarget = ref('')
const switchOptions = computed<Array<{ label: string; value: string }>>(() => {
  const options = switchData.value
  if (!options) return []
  const list =
    switchKind.value === 'area'
      ? options.areas
      : switchKind.value === 'zone'
        ? options.zones
        : switchKind.value === 'branch'
          ? options.branches
          : switchKind.value === 'bsc'
            ? options.bscs
            : options.centres
  return list.map((row) => ({
    label: row.name + (row.code ? ` (${row.code})` : ''),
    value: row.id,
  }))
})
watch(switchKind, () => {
  switchTarget.value = ''
})
const { data: switchData } = await useAsyncData('profile-switcher-options', async () => {
  const safe = async <T,>(path: string): Promise<T[]> => {
    try {
      const res = await api.get<T[] | { data: T[] }>(path)
      return Array.isArray(res) ? res : (res.data ?? [])
    } catch {
      return []
    }
  }
  const [areas, zones, branches, bscs, centres] = await Promise.all([
    permissions.can(COLLECTIONS.areas, 'read')
      ? safe<{ id: string; name: string; code?: string | null }>('/api/areas')
      : Promise.resolve([]),
    permissions.can(COLLECTIONS.zones, 'read')
      ? safe<{ id: string; name: string; code?: string | null }>('/api/zones')
      : Promise.resolve([]),
    permissions.can(COLLECTIONS.branches, 'read')
      ? safe<{ id: string; name: string; code?: string | null }>('/api/branches')
      : Promise.resolve([]),
    permissions.can(COLLECTIONS.bibleStudyCentres, 'read')
      ? safe<{ id: string; name: string; code?: string | null }>('/api/bscs')
      : Promise.resolve([]),
    permissions.can(COLLECTIONS.conferenceCentres, 'read')
      ? safe<{ id: string; name: string; code?: string | null }>(
          '/api/conference-centres',
        )
      : Promise.resolve([]),
  ])
  return { areas, zones, branches, bscs, centres }
})
function goToSwitchedProfile(): void {
  if (!switchTarget.value) return
  const prefix =
    switchKind.value === 'area'
      ? '/areas'
      : switchKind.value === 'zone'
        ? '/zones'
        : switchKind.value === 'branch'
          ? '/branches'
          : switchKind.value === 'bsc'
            ? '/bscs'
            : '/conference-centres'
  void navigateTo(`${prefix}/${switchTarget.value}`)
}

const canEditCentres = computed(() =>
  permissions.can(COLLECTIONS.conferenceCentres, 'update'),
)
const canEditBranches = computed(() => permissions.can(COLLECTIONS.branches, 'update'))
const branchSelfLocation = computed(
  () =>
    profile.value?.branchesDetails.find((entry) => entry.id === profile.value?.id) ??
    profile.value?.branchesDetails[0] ??
    null,
)
const centreSort = ref<'name' | 'year_desc' | 'year_asc'>('name')
const sortedConferenceCentres = computed(() => {
  const list = [...(profile.value?.conferenceCentres ?? [])]
  if (centreSort.value === 'year_desc') {
    list.sort(
      (a, b) =>
        (b.yearStarted ?? 0) - (a.yearStarted ?? 0) || a.centre.localeCompare(b.centre),
    )
  } else if (centreSort.value === 'year_asc') {
    list.sort(
      (a, b) =>
        (a.yearStarted ?? 0) - (b.yearStarted ?? 0) || a.centre.localeCompare(b.centre),
    )
  } else {
    list.sort((a, b) => a.centre.localeCompare(b.centre))
  }
  return list
})

const showCentreEdit = ref(false)
const centreEditSaving = ref(false)
const centreEditError = ref('')
const centreEditTarget = ref<HierarchyProfile['conferenceCentres'][number] | null>(null)
const centreEditLeader = ref('')
const centreEditAvs = ref('')
const centreEditElem = ref('')
const centreEditAddress = ref('')
const centreEditLocation = ref('')
const centreEditYear = ref<number | null>(null)
const {
  personOptions: centreLeaderOptions,
  personPending: centreLeaderPending,
  onPersonSearch: onCentreLeaderSearch,
} = usePersonSearch()
const {
  personOptions: centreAvsOptions,
  personPending: centreAvsPending,
  onPersonSearch: onCentreAvsSearch,
} = usePersonSearch()
const {
  personOptions: centreElemOptions,
  personPending: centreElemPending,
  onPersonSearch: onCentreElemSearch,
} = usePersonSearch()
function mergeCentrePerson(
  options: Array<{ label: string; value: string }>,
  personId: string | null,
  personName: string | null,
): Array<{ label: string; value: string }> {
  const items = [...options]
  if (personId && personName && !items.some((item) => item.value === personId)) {
    items.unshift({ label: personName, value: personId })
  }
  return items
}
const centreLeaderItems = computed(() =>
  mergeCentrePerson(
    centreLeaderOptions.value,
    centreEditTarget.value?.leaderId ?? null,
    centreEditTarget.value?.leaderName ?? null,
  ),
)
const centreAvsItems = computed(() =>
  mergeCentrePerson(
    centreAvsOptions.value,
    centreEditTarget.value?.avsCoordinatorId ?? null,
    centreEditTarget.value?.avsCoordinatorName ?? null,
  ),
)
const centreElemItems = computed(() =>
  mergeCentrePerson(
    centreElemOptions.value,
    centreEditTarget.value?.elementarySuperintendentId ?? null,
    centreEditTarget.value?.elementarySuptName ?? null,
  ),
)
function openCentreEdit(centre: HierarchyProfile['conferenceCentres'][number]): void {
  centreEditTarget.value = centre
  centreEditLeader.value = centre.leaderId ?? ''
  centreEditAvs.value = centre.avsCoordinatorId ?? ''
  centreEditElem.value = centre.elementarySuperintendentId ?? ''
  centreEditAddress.value = centre.address ?? ''
  centreEditLocation.value = centre.location ?? ''
  centreEditYear.value = centre.yearStarted ?? null
  centreEditError.value = ''
  showCentreEdit.value = true
}
async function saveCentreEdit(): Promise<void> {
  const centre = centreEditTarget.value
  if (!centre) return
  centreEditSaving.value = true
  centreEditError.value = ''
  try {
    await api.patch(`/api/conference-centres/${centre.id}`, {
      leader: centreEditLeader.value || null,
      avs_coordinator: centreEditAvs.value || null,
      elementary_superintendent: centreEditElem.value || null,
      address: centreEditAddress.value.trim() || null,
      location: centreEditLocation.value.trim() || null,
      year_started:
        centreEditYear.value == null || Number.isNaN(Number(centreEditYear.value))
          ? null
          : Number(centreEditYear.value),
    })
    showCentreEdit.value = false
    await refreshProfile()
  } catch (cause) {
    centreEditError.value =
      cause instanceof Error ? cause.message : 'Could not update the conference centre'
  } finally {
    centreEditSaving.value = false
  }
}

/* ---- Inline branch detail edit (zone/area branches table) ---- */
const showBranchEdit = ref(false)
const branchEditSaving = ref(false)
const branchEditError = ref('')
const branchEditTarget = ref<HierarchyProfile['branchesDetails'][number] | null>(null)
const branchEditName = ref('')
const branchEditPastor = ref('')
const branchEditActing = ref(false)
const branchEditType = ref('full_fledged')
const branchEditLabel = ref('')
const branchEditAddress = ref('')
const branchEditCity = ref('')
const branchEditState = ref('')
const branchEditPhone = ref('')
const branchEditEmail = ref('')
const branchEditYear = ref<number | null>(null)
const branchEditPrayerTime1 = ref('7:30 AM')
const branchEditPrayerTime2 = ref('8:30 AM')
const {
  personOptions: branchPastorOptions,
  personPending: branchPastorPending,
  onPersonSearch: onBranchPastorSearch,
} = usePersonSearch()
const branchPastorItems = computed(() =>
  mergeCentrePerson(
    branchPastorOptions.value,
    branchEditTarget.value?.pastorId ?? null,
    branchEditTarget.value?.pastorName ?? null,
  ),
)
async function onBranchLocationSaved(payload: {
  latitude: number
  longitude: number
}): Promise<void> {
  if (branchEditTarget.value) {
    branchEditTarget.value.geoLat = payload.latitude
    branchEditTarget.value.geoLng = payload.longitude
  }
  await refreshProfile()
}
const branchTypeOptions = [
  { label: 'FFC — Full-fledged church', value: 'full_fledged' },
  { label: 'Semi-formed church', value: 'semi_formed' },
  { label: 'AFWC — Worship centre', value: 'afwc' },
  { label: 'Worship centre', value: 'worship_centre' },
  { label: 'Satellite', value: 'satellite' },
  { label: 'Other', value: 'other' },
]
const branchTypeLabelOptions = [
  { label: 'None', value: '' },
  { label: 'FFC', value: 'FFC' },
  { label: 'AFWC', value: 'AFWC' },
]
function openBranchEdit(row: HierarchyProfile['branchesDetails'][number]): void {
  branchEditTarget.value = row
  branchEditName.value = row.name
  branchEditPastor.value = row.pastorId ?? ''
  branchEditActing.value = row.pastorActing === true
  branchEditType.value = row.branchType || 'full_fledged'
  branchEditLabel.value = row.typeLabelRaw ?? ''
  branchEditAddress.value = row.address ?? ''
  branchEditCity.value = row.city ?? ''
  branchEditState.value = row.state ?? ''
  branchEditPhone.value = row.phone ?? ''
  branchEditEmail.value = row.email ?? ''
  branchEditYear.value = row.yearFounded ?? null
  branchEditPrayerTime1.value = row.prayerRoomTime1 || '7:30 AM'
  branchEditPrayerTime2.value = row.prayerRoomTime2 || '8:30 AM'
  branchEditError.value = ''
  showBranchEdit.value = true
}
async function saveBranchEdit(): Promise<void> {
  const branch = branchEditTarget.value
  if (!branch) return
  branchEditSaving.value = true
  branchEditError.value = ''
  try {
    await api.patch(`/api/branches/${branch.id}`, {
      name: branchEditName.value.trim(),
      pastor: branchEditPastor.value || null,
      pastor_acting: branchEditPastor.value ? branchEditActing.value : false,
      branch_type: branchEditType.value,
      type_label: branchEditLabel.value || null,
      address: branchEditAddress.value.trim() || null,
      city: branchEditCity.value.trim() || null,
      state: branchEditState.value.trim() || null,
      phone: branchEditPhone.value.trim() || null,
      email: branchEditEmail.value.trim() || null,
      year_founded:
        branchEditYear.value == null || Number.isNaN(Number(branchEditYear.value))
          ? null
          : Number(branchEditYear.value),
      prayer_room_time_1: branchEditPrayerTime1.value.trim() || '7:30 AM',
      prayer_room_time_2: branchEditPrayerTime2.value.trim() || '8:30 AM',
    })
    showBranchEdit.value = false
    await refreshProfile()
  } catch (cause) {
    branchEditError.value =
      cause instanceof Error ? cause.message : 'Could not update the branch details'
  } finally {
    branchEditSaving.value = false
  }
}

const branchTotals = computed(() => {
  const quarters = [0, 0, 0, 0]
  const compareQuarters = [0, 0, 0, 0]
  let newcomers = 0
  let compareNewcomers = 0
  for (const row of profile.value?.branchesDetails ?? []) {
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
const blessingBranchTotals = computed(() => {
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
  for (const row of profile.value?.blessings.perBranch ?? []) {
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
const workerBranchTotals = computed(() => {
  const totals = {
    ministers: 0,
    teachers: 0,
    ushers: 0,
    choristers: 0,
    altarWorkers: 0,
    pastors: 0,
    total: 0,
  }
  for (const row of profile.value?.workers.perBranch ?? []) {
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
const outreachBranchTotals = computed(() => {
  const totals = { primary: 0, secondary: 0, other: 0, total: 0 }
  for (const row of profile.value?.outreach.perBranch ?? []) {
    totals.primary += Number(row.primary ?? 0)
    totals.secondary += Number(row.secondary ?? 0)
    totals.other += Number(row.other ?? 0)
    totals.total += Number(row.total ?? 0)
  }
  return totals
})
const eventBranchTotals = computed(() => {
  const totals = {
    count: 0,
    upcoming: 0,
    recent: 0,
    expensesTotal: 0,
    compareCount: 0,
  }
  for (const row of profile.value?.events.perBranch ?? []) {
    totals.count += Number(row.count ?? 0)
    totals.upcoming += Number(row.upcoming ?? 0)
    totals.recent += Number(row.recent ?? 0)
    totals.expensesTotal += Number(row.expensesTotal ?? 0)
    totals.compareCount += Number(row.compareCount ?? 0)
  }
  return totals
})
const financeBranchTotals = computed(() => {
  let income = 0
  let compareIncome = 0
  for (const row of profile.value?.finance.perBranch ?? []) {
    income += Number(row.income ?? 0)
    compareIncome += Number(row.compareIncome ?? 0)
  }
  return { income, compareIncome }
})

/* ---- Zone/branch grouping + collapsible subtotals (board Dec 2026) ---- */
interface ProfileGroupRow {
  branchId?: string | null
  zoneId?: string | null
  zoneName?: string | null
  branch?: string | null
}
interface ProfileRowGroup<T> {
  key: string
  label: string
  rows: T[]
}
const collapsedGroups = ref<Record<string, boolean>>({})
function isGroupCollapsed(section: string, groupKey: string): boolean {
  return collapsedGroups.value[`${section}:${groupKey}`] === true
}
function toggleGroup(section: string, groupKey: string): void {
  const key = `${section}:${groupKey}`
  collapsedGroups.value = {
    ...collapsedGroups.value,
    [key]: !collapsedGroups.value[key],
  }
}
function groupProfileRows<T extends ProfileGroupRow>(rows: T[]): ProfileRowGroup<T>[] {
  const profileKind = profile.value?.kind ?? kind.value
  if (profileKind === 'branch') {
    return [{ key: 'all', label: profile.value?.name ?? 'Branch', rows }]
  }
  const groups = new Map<string, ProfileRowGroup<T>>()
  for (const row of rows) {
    let groupKey: string
    let groupLabel: string
    if (profileKind === 'area') {
      groupKey = row.zoneId ?? row.zoneName ?? 'unassigned'
      groupLabel = row.zoneName ?? row.zoneId ?? 'Unassigned zone'
    } else {
      groupKey = row.branchId ?? row.branch ?? 'all'
      groupLabel = row.branch ?? row.branchId ?? profile.value?.name ?? 'Zone'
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
function sumGroupQuarter(
  rows: ReadonlyArray<{
    quarters?: number[]
    compareQuarters?: number[] | null
  }>,
  field: 'quarters' | 'compareQuarters',
  index: number,
): number {
  return rows.reduce((sum, row) => {
    const list = field === 'quarters' ? row.quarters : row.compareQuarters
    return sum + Number(list?.[index] ?? 0)
  }, 0)
}
const showProfileGroups = computed(
  () => profile.value?.kind === 'area' || profile.value?.kind === 'zone',
)
const branchGroups = computed(() =>
  groupProfileRows(profile.value?.branchesDetails ?? []),
)
const centreGroups = computed(() =>
  groupProfileRows(
    sortedConferenceCentres.value as Array<
      HierarchyProfile['conferenceCentres'][number] & ProfileGroupRow
    >,
  ),
)
const avsGroups = computed(() => groupProfileRows(profile.value?.avs.perBranch ?? []))
const outreachGroups = computed(() =>
  groupProfileRows(profile.value?.outreach.perBranch ?? []),
)
const workerGroups = computed(() =>
  groupProfileRows(profile.value?.workers.perBranch ?? []),
)
const blessingGroups = computed(() =>
  groupProfileRows(profile.value?.blessings.perBranch ?? []),
)
const eventGroups = computed(() =>
  groupProfileRows(profile.value?.events.perBranch ?? []),
)
const financeGroups = computed(() =>
  groupProfileRows(profile.value?.finance.perBranch ?? []),
)
const bscGroups = computed(() => groupProfileRows(profile.value?.bibleStudyCentres ?? []))
const branchColSpan = computed(
  () =>
    3 +
    quarterLabels.length +
    (profile.value?.compare ? quarterLabels.length : 0) +
    1 +
    1 +
    (profile.value?.compare ? 1 : 0) +
    (canEditBranches.value ? 1 : 0),
)
</script>

<template>
  <div class="print-live">
    <PageHeader
      :title="
        profile?.name ??
        (kind === 'area'
          ? 'Area profile'
          : kind === 'zone'
            ? 'Zone profile'
            : 'Branch profile')
      "
      :description="profile?.subtitle ?? 'Progress report'"
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-printer"
          label="Print"
          @click="() => window.print()"
        />
      </template>
    </PageHeader>

    <UAlert
      v-if="loadError"
      class="mt-3"
      color="error"
      variant="subtle"
      title="Could not load the profile"
      :description="loadError.message"
    />

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="mt-8 flex justify-center py-10"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else-if="profile">
      <!-- Hero band: identity + headline figures on the AFC navy system. -->
      <div
        class="relative mt-2 overflow-hidden rounded-2xl bg-gradient-to-br from-afc-900 via-afc-800 to-afc-700 text-white shadow-md"
      >
        <div class="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:gap-6 sm:p-6">
          <img
            v-if="profile.frontagePhoto"
            :src="`/api/files/${profile.frontagePhoto}`"
            :alt="`${profile.name} frontage`"
            class="h-28 w-40 shrink-0 rounded-xl border-2 border-afc-gold-500/70 object-cover"
          />
          <div class="min-w-0 flex-1">
            <p class="text-xs font-bold uppercase tracking-[0.2em] text-afc-gold-300">
              {{ profile.year }} Progress Report
            </p>
            <h2 class="mt-1 text-2xl font-bold tracking-wide sm:text-3xl">
              {{ profile.name }}
            </h2>
            <p v-if="profile.subtitle" class="mt-1 text-sm text-afc-100">
              {{ profile.subtitle }}
            </p>
            <div class="mt-4 flex flex-wrap gap-2">
              <span
                class="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold ring-1 ring-white/20"
              >
                {{ formatInt(profile.overview.people) }} people
              </span>
              <span
                class="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold ring-1 ring-white/20"
              >
                {{ formatInt(profile.overview.branches) }}
                {{ profile.kind === 'branch' ? 'branch' : 'branches' }}
              </span>
              <span
                class="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold ring-1 ring-white/20"
              >
                {{ formatInt(profile.overview.bscs) }} Bible Study Centres
              </span>
              <span
                class="rounded-full bg-afc-gold-500/20 px-3 py-1 text-xs font-semibold text-afc-gold-200 ring-1 ring-afc-gold-400/40"
              >
                {{ formatInt(profile.overview.newcomers) }} newcomers in
                {{ profile.year }}
              </span>
              <span
                class="rounded-full bg-white/10 px-3 py-1 text-xs font-semibold ring-1 ring-white/20"
              >
                {{
                  profile.attendance.devotionalAvg === null
                    ? 'No devotional attendance'
                    : `${formatInt(profile.attendance.devotionalAvg)} avg devotional`
                }}
              </span>
            </div>
          </div>
        </div>
      </div>

      <UCard class="mt-4 print:hidden">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <h3 class="font-semibold">{{ profile.leadership.roleLabel }}</h3>
            <UButton
              v-if="canEditLeadership"
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-user-round-cog"
              :label="profile.leadership.personId ? 'Change' : 'Assign'"
              @click="openLeadership"
            />
          </div>
        </template>
        <div class="flex flex-wrap items-center gap-2 text-sm">
          <NuxtLink
            v-if="profile.leadership.personId"
            :to="`/people/${profile.leadership.personId}`"
            class="font-medium text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
          >
            {{ profile.leadership.personName || 'Linked person' }}
          </NuxtLink>
          <span v-else class="text-gray-500 dark:text-gray-400">Not assigned yet</span>
          <UBadge
            v-if="profile.leadership.acting"
            color="warning"
            variant="subtle"
            size="xs"
          >
            Acting
          </UBadge>
        </div>
      </UCard>

      <UCard v-if="kind === 'branch' && canEditBranches" class="mt-4 print:hidden">
        <template #header>
          <h3 class="font-semibold">Branch map location</h3>
        </template>
        <p class="text-sm text-gray-500 dark:text-gray-400">
          <template
            v-if="
              branchSelfLocation?.geoLat != null && branchSelfLocation?.geoLng != null
            "
          >
            Map pin: {{ branchSelfLocation.geoLat }}, {{ branchSelfLocation.geoLng }}
          </template>
          <template v-else>No map pin set yet.</template>
        </p>
        <PhoneLocationButton
          v-if="profile"
          class="mt-2"
          kind="branch"
          :id="profile.id"
          :overwrite="true"
          label="Set branch location from my phone"
          @saved="refreshProfile()"
        />
      </UCard>

      <UCard class="mt-4 print:hidden">
        <template #header>
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 class="font-semibold">Leadership roles</h3>
              <p class="text-xs text-gray-500 dark:text-gray-400">
                Configurable offices for this {{ kind }} — role list applies at branch,
                zone and area level.
              </p>
            </div>
            <UButton
              v-if="canManagePositions"
              size="xs"
              color="neutral"
              variant="outline"
              icon="i-lucide-settings-2"
              label="Manage roles"
              @click="openManageRoles"
            />
          </div>
        </template>
        <UAlert
          v-if="roleError"
          class="mb-3"
          color="error"
          variant="subtle"
          :description="roleError"
        />
        <UAlert
          v-if="leadershipRolesError"
          color="error"
          variant="subtle"
          title="Could not load leadership roles"
          :description="leadershipRolesError.message"
        />
        <div v-else-if="leadershipRolesPending" class="flex justify-center py-4">
          <UIcon
            name="i-lucide-loader-circle"
            class="size-5 animate-spin text-gray-400"
          />
        </div>
        <p
          v-else-if="(leadershipRolesData?.roles ?? []).length === 0"
          class="text-sm text-gray-500 dark:text-gray-400"
        >
          No leadership roles are configured yet.
        </p>
        <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
          <li
            v-for="role in leadershipRolesData?.roles ?? []"
            :key="role.key"
            class="flex flex-wrap items-center justify-between gap-2 py-2.5"
          >
            <div class="min-w-0">
              <p class="text-sm font-medium text-gray-900 dark:text-white">
                {{ role.name }}
              </p>
              <p
                v-if="role.key === 'youth_leader'"
                class="text-xs text-gray-500 dark:text-gray-400"
              >
                Syncs to Youth Officials when changed
              </p>
              <p
                v-if="(role.linked_departments ?? []).length > 0"
                class="text-xs text-gray-500 dark:text-gray-400"
              >
                Linked department:
                <NuxtLink
                  v-for="(department, index) in role.linked_departments ?? []"
                  :key="department.id"
                  :to="`/departments/${department.id}`"
                  class="text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                >
                  {{ index > 0 ? ', ' : '' }}{{ department.name }}
                </NuxtLink>
              </p>
              <p
                v-if="roleSupportsAssistant(role)"
                class="text-xs text-gray-500 dark:text-gray-400"
              >
                Assistant:
                <span
                  v-if="role.assistant_person"
                  class="font-medium text-gray-700 dark:text-gray-200"
                >
                  {{ role.assistant_person_name || 'Linked person' }}
                </span>
                <span v-else>Not assigned</span>
              </p>
            </div>
            <div class="flex flex-wrap items-center gap-2">
              <NuxtLink
                v-if="role.person"
                :to="`/people/${role.person}`"
                class="text-sm font-medium text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
              >
                {{ role.person_name || 'Linked person' }}
              </NuxtLink>
              <span v-else class="text-sm text-gray-500 dark:text-gray-400">
                Not assigned yet
              </span>
              <UBadge v-if="role.acting" color="warning" variant="subtle" size="xs">
                Acting
              </UBadge>
              <UButton
                v-if="canAssignRoles && roleSupportsAssistant(role)"
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-user-plus"
                :label="role.assistant_person ? 'Assistant' : 'Add assistant'"
                :title="
                  role.person
                    ? 'Add or change the assistant for this role'
                    : 'Open assistant assignment — assign the main role holder first'
                "
                @click="openAssistantModal(role)"
              />
              <UButton
                v-if="canAssignRoles"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-user-round-cog"
                :label="role.person ? 'Change' : 'Assign'"
                @click="openRoleModal(role)"
              />
              <UButton
                v-if="canAssignRoles && role.person"
                size="xs"
                color="error"
                variant="ghost"
                label="Clear"
                :loading="roleSaving"
                @click="clearRole(role)"
              />
            </div>
          </li>
        </ul>
      </UCard>

      <!-- Filter bar (board Dec 2026): the shared location + period filters,
           preset to this unit; the server intersects every pick. -->
      <PageFilterBar
        v-model:scope="pageScope"
        v-model:time="pageTime"
        show-time
        class="mt-4 print:hidden"
        @update:time="timeTouched = true"
      />
      <UCard
        v-if="kind === 'branch' && permissions.can('branches', 'update')"
        class="mt-4 print:hidden"
      >
        <template #header>
          <h3 class="font-semibold">Branch attendance PIN</h3>
        </template>
        <p class="text-sm text-gray-500 dark:text-gray-400">
          Ushers open the public weekly attendance page with this branch code and standing
          PIN — no new code each week. They can submit this week or view past records.
          Share only with branch ushers.
        </p>
        <div
          class="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 p-2 text-sm dark:bg-gray-900"
        >
          <span class="text-gray-500">Public link:</span>
          <a
            :href="branchWeeklyLink"
            target="_blank"
            rel="noopener"
            class="text-primary-700 underline dark:text-afc-300"
            >{{ branchWeeklyLink }}</a
          >
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-copy"
            label="Copy link"
            @click="copyAttendanceText(branchWeeklyLink, 'Public link')"
          />
          <span class="text-gray-500">Branch code:</span>
          <code class="font-mono text-xs font-semibold">{{ profile.code || '—' }}</code>
        </div>
        <div class="mt-3 flex max-w-md flex-wrap items-end gap-2">
          <UFormField label="New PIN" class="flex-1">
            <UInput
              v-model="attendancePin"
              type="password"
              placeholder="At least 4 characters"
              class="w-full"
              aria-label="New attendance PIN"
            />
          </UFormField>
          <UButton
            label="Set PIN"
            icon="i-lucide-key-round"
            :loading="savingPin"
            :disabled="attendancePin.length < 4"
            @click="saveAttendancePin"
          />
          <UButton
            color="neutral"
            variant="outline"
            label="Generate code"
            icon="i-lucide-dices"
            :loading="generatingPin"
            @click="generateAttendancePin"
          />
        </div>
        <div
          v-if="generatedAttendancePin"
          class="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-green-300 bg-green-50 p-3 text-sm dark:border-green-800 dark:bg-green-950/40"
        >
          <span class="font-medium">Branch PIN (shown once):</span>
          <code class="font-mono font-bold">{{ generatedAttendancePin }}</code>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-copy"
            label="Copy PIN"
            @click="copyAttendanceText(generatedAttendancePin, 'PIN')"
          />
        </div>
        <p v-if="pinMessage" class="mt-2 text-sm text-green-700 dark:text-green-300">
          {{ pinMessage }}
        </p>
        <p v-if="pinError" class="mt-2 text-sm text-red-600 dark:text-red-400">
          {{ pinError }}
        </p>
      </UCard>

      <UCard
        v-if="kind === 'zone' && permissions.can('zones', 'update')"
        class="mt-4 print:hidden"
      >
        <template #header>
          <h3 class="font-semibold">Zone attendance code</h3>
        </template>
        <p class="text-sm text-gray-500 dark:text-gray-400">
          A zone code lets the zone team monitor every branch in the zone and view past
          records, and it can submit weekly attendance for any branch in the zone if a
          branch needs help. Share the public link, zone code and PIN with the zone team.
        </p>
        <div
          class="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 p-2 text-sm dark:bg-gray-900"
        >
          <span class="text-gray-500">Public link:</span>
          <a
            :href="zoneWeeklyLink"
            target="_blank"
            rel="noopener"
            class="text-primary-700 underline dark:text-afc-300"
            >{{ zoneWeeklyLink }}</a
          >
          <UButton
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-copy"
            label="Copy link"
            @click="copyAttendanceText(zoneWeeklyLink, 'Public link')"
          />
          <span class="text-gray-500">Zone code:</span>
          <code class="font-mono text-xs font-semibold">{{ profile.code || '—' }}</code>
        </div>
        <div class="mt-3 flex max-w-md flex-wrap items-end gap-2">
          <UFormField label="New code" class="flex-1">
            <UInput
              v-model="zonePin"
              type="password"
              placeholder="At least 4 characters"
              class="w-full"
              aria-label="New zone attendance code"
            />
          </UFormField>
          <UButton
            label="Set code"
            icon="i-lucide-key-round"
            :loading="savingZonePin"
            :disabled="zonePin.length < 4"
            @click="saveZonePin"
          />
          <UButton
            color="neutral"
            variant="outline"
            label="Generate code"
            icon="i-lucide-dices"
            :loading="generatingZonePin"
            @click="generateZonePin"
          />
        </div>
        <div
          v-if="generatedZonePin"
          class="mt-3 flex flex-wrap items-center gap-2 rounded-lg border border-green-300 bg-green-50 p-3 text-sm dark:border-green-800 dark:bg-green-950/40"
        >
          <span class="font-medium">Zone PIN (shown once):</span>
          <code class="font-mono font-bold">{{ generatedZonePin }}</code>
          <UButton
            size="xs"
            color="neutral"
            variant="outline"
            icon="i-lucide-copy"
            label="Copy PIN"
            @click="copyAttendanceText(generatedZonePin, 'PIN')"
          />
        </div>
        <p v-if="zonePinMessage" class="mt-2 text-sm text-green-700 dark:text-green-300">
          {{ zonePinMessage }}
        </p>
        <p v-if="zonePinError" class="mt-2 text-sm text-red-600 dark:text-red-400">
          {{ zonePinError }}
        </p>
      </UCard>

      <UCard class="mt-4 print:hidden">
        <template #header>
          <h3 class="font-semibold">Switch profile</h3>
        </template>
        <div class="flex flex-wrap items-end gap-3">
          <UFormField label="Profile type" class="w-44">
            <USelect
              v-model="switchKind"
              :items="[
                { label: 'Area', value: 'area' },
                { label: 'Zone', value: 'zone' },
                { label: 'Branch', value: 'branch' },
                { label: 'Bible Study Centre', value: 'bsc' },
                { label: 'Conference Centre', value: 'conference' },
              ]"
              class="w-full"
              aria-label="Profile type"
            />
          </UFormField>
          <UFormField label="Open profile" class="min-w-64 flex-1">
            <USelect
              v-model="switchTarget"
              :items="switchOptions"
              placeholder="Choose…"
              class="w-full"
              aria-label="Choose profile to open"
            />
          </UFormField>
          <UButton
            icon="i-lucide-arrow-right"
            label="Open"
            :disabled="!switchTarget"
            @click="goToSwitchedProfile"
          />
        </div>
      </UCard>

      <div class="mt-2 flex flex-wrap items-end gap-3">
        <UFormField label="Report year" class="w-36">
          <USelect
            :items="yearChoices"
            :model-value="String(profile.year)"
            class="w-full"
            aria-label="Report year"
            @update:model-value="pickYear(String($event))"
          />
        </UFormField>
        <UFormField label="Compare with" class="w-56">
          <USelect
            :items="compareOptions"
            value-key="value"
            label-key="label"
            :model-value="compareYear"
            class="w-full"
            aria-label="Compare with year"
            @update:model-value="pickCompareYear"
          />
        </UFormField>
        <p v-if="profile.compare" class="pb-2 text-xs text-gray-500 dark:text-gray-400">
          Comparing {{ profile.from }} – {{ profile.to }} against
          {{ profile.compare.from }} – {{ profile.compare.to }}
        </p>
      </div>

      <!-- Overview + attendance + blessings + workers -->
      <div class="mt-6 grid gap-6 lg:grid-cols-3">
        <section
          class="rounded-xl border border-afc-100 bg-white p-5 shadow-sm dark:border-afc-900 dark:bg-gray-900"
        >
          <h3
            class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
          >
            Overview
          </h3>
          <dl class="space-y-1 text-sm">
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Branches</dt>
              <dd class="font-semibold">{{ formatInt(profile.overview.branches) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">FFC (full-fledged)</dt>
              <dd class="font-semibold">{{ formatInt(profile.overview.fullyFormed) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Semi-formed churches</dt>
              <dd class="font-semibold">{{ formatInt(profile.overview.semiFormed) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Worship centres (AFWC)</dt>
              <dd class="font-semibold">
                {{ formatInt(profile.overview.worshipCentres) }}
              </dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Bible Study Centres</dt>
              <dd class="font-semibold">{{ formatInt(profile.overview.bscs) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Conference centres</dt>
              <dd class="font-semibold">
                {{ formatInt(profile.overview.conferenceCentres) }}
              </dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">People (active)</dt>
              <dd class="font-semibold">{{ formatInt(profile.overview.people) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Youth</dt>
              <dd class="font-semibold">{{ formatInt(profile.overview.youth) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Newcomers {{ profile.year }}</dt>
              <dd class="font-semibold">{{ formatInt(profile.overview.newcomers) }}</dd>
            </div>
            <div
              v-if="profile.compare && profile.overview.compareNewcomers !== null"
              class="flex justify-between gap-2"
            >
              <dt class="text-gray-500">Newcomers {{ profile.compare.year }}</dt>
              <dd class="font-semibold">
                {{ formatInt(profile.overview.compareNewcomers ?? 0) }}
              </dd>
            </div>
          </dl>
        </section>

        <section
          class="rounded-xl border border-afc-100 bg-white p-5 shadow-sm dark:border-afc-900 dark:bg-gray-900"
        >
          <h3
            class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
          >
            {{
              profile.kind === 'zone'
                ? 'Zonal'
                : profile.kind === 'area'
                  ? 'Area'
                  : 'Branch'
            }}
            attendance
          </h3>
          <dl class="space-y-1 text-sm">
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">{{ profile.year }} average attendance</dt>
              <dd class="font-semibold">
                {{
                  profile.attendance.avg === null
                    ? '—'
                    : formatInt(profile.attendance.avg)
                }}
              </dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">{{ profile.priorYear }} average attendance</dt>
              <dd class="font-semibold">
                {{
                  profile.attendance.priorAvg === null
                    ? '—'
                    : formatInt(profile.attendance.priorAvg)
                }}
              </dd>
            </div>
            <div v-if="profile.compare" class="flex justify-between gap-2">
              <dt class="text-gray-500">{{ profile.compare.year }} average attendance</dt>
              <dd class="font-semibold">
                {{
                  profile.attendance.compareAvg === null
                    ? '—'
                    : formatInt(profile.attendance.compareAvg)
                }}
              </dd>
            </div>
            <div v-if="profile.compare" class="flex justify-between gap-2">
              <dt class="text-gray-500">Growth vs {{ profile.compare.year }}</dt>
              <dd
                class="font-semibold"
                :class="
                  (profile.attendance.compareGrowthPct ?? 0) >= 0
                    ? 'text-green-700'
                    : 'text-red-600'
                "
              >
                {{
                  profile.attendance.compareGrowthPct === null
                    ? '—'
                    : profile.attendance.compareGrowthPct >= 0
                      ? `+${profile.attendance.compareGrowthPct}%`
                      : `${profile.attendance.compareGrowthPct}%`
                }}
              </dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Growth / decline</dt>
              <dd
                class="font-semibold"
                :class="
                  (profile.attendance.growthPct ?? 0) >= 0
                    ? 'text-green-700'
                    : 'text-red-600'
                "
              >
                {{ growthLabel ?? '—' }}
              </dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Frequency count</dt>
              <dd class="font-semibold">{{ formatInt(profile.attendance.frequency) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Quarters</dt>
              <dd class="tabular-nums">{{ quarterSummary }}</dd>
            </div>
            <div v-if="profile.compare" class="flex justify-between gap-2">
              <dt class="text-gray-500">{{ profile.compare.year }} quarters</dt>
              <dd class="tabular-nums">{{ compareQuarterSummary }}</dd>
            </div>
          </dl>
        </section>

        <section
          class="rounded-xl border border-afc-100 bg-white p-5 shadow-sm dark:border-afc-900 dark:bg-gray-900"
        >
          <h3
            class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
          >
            Blessings
          </h3>
          <dl class="space-y-1 text-sm">
            <div
              v-for="row in blessingsRows"
              :key="row.key"
              class="flex justify-between gap-2"
            >
              <dt class="text-gray-500">{{ row.label }}</dt>
              <dd class="font-semibold">{{ formatInt(row.value) }}</dd>
            </div>
            <div class="flex justify-between gap-2 border-t pt-1 font-semibold">
              <dt>Total blessings recorded</dt>
              <dd>{{ formatInt(profile.blessings.total) }}</dd>
            </div>
            <div
              v-if="profile.compare && profile.blessings.compareTotal !== null"
              class="flex justify-between gap-2 text-xs text-gray-500"
            >
              <dt>{{ profile.compare.year }} total blessings</dt>
              <dd class="tabular-nums">
                {{ formatInt(profile.blessings.compareTotal ?? 0) }}
              </dd>
            </div>
          </dl>
        </section>

        <section
          class="rounded-xl border border-afc-100 bg-white p-5 shadow-sm dark:border-afc-900 dark:bg-gray-900"
        >
          <h3
            class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
          >
            Workers
          </h3>
          <dl class="space-y-1 text-sm">
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Ministers</dt>
              <dd class="font-semibold">{{ formatInt(profile.workers.ministers) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Teachers</dt>
              <dd class="font-semibold">{{ formatInt(profile.workers.teachers) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Choristers</dt>
              <dd class="font-semibold">{{ formatInt(profile.workers.choristers) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Ushers</dt>
              <dd class="font-semibold">{{ formatInt(profile.workers.ushers) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Altar Workers</dt>
              <dd class="font-semibold">{{ formatInt(profile.workers.altarWorkers) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Pastors</dt>
              <dd class="font-semibold">{{ formatInt(profile.workers.pastors) }}</dd>
            </div>
            <div class="flex justify-between gap-2 font-semibold">
              <dt>Total</dt>
              <dd>{{ formatInt(profile.workers.total) }}</dd>
            </div>
          </dl>
        </section>

        <section
          class="rounded-xl border border-afc-100 bg-white p-5 shadow-sm dark:border-afc-900 dark:bg-gray-900"
        >
          <h3
            class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
          >
            Outreach
          </h3>
          <dl class="space-y-1 text-sm">
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Primary School</dt>
              <dd class="font-semibold">{{ formatInt(profile.outreach.primary) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Secondary School</dt>
              <dd class="font-semibold">{{ formatInt(profile.outreach.secondary) }}</dd>
            </div>
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Other centres</dt>
              <dd class="font-semibold">{{ formatInt(profile.outreach.other) }}</dd>
            </div>
            <div class="flex justify-between gap-2 font-semibold">
              <dt>Total centres</dt>
              <dd>
                {{
                  formatInt(
                    profile.outreach.primary +
                      profile.outreach.secondary +
                      profile.outreach.other,
                  )
                }}
              </dd>
            </div>
          </dl>
        </section>

        <section
          v-if="canFinance && profile.finance.visible"
          class="rounded-xl border border-afc-100 bg-white p-5 shadow-sm dark:border-afc-900 dark:bg-gray-900"
        >
          <h3
            class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
          >
            Tithe &amp; offering {{ profile.year }}
          </h3>
          <dl class="space-y-1 text-sm">
            <div class="flex justify-between gap-2">
              <dt class="text-gray-500">Total</dt>
              <dd class="font-semibold">
                {{
                  profile.finance.incomeTotal === null
                    ? '—'
                    : formatMoney(profile.finance.incomeTotal)
                }}
              </dd>
            </div>
            <div
              v-if="
                profile.compare &&
                profile.finance.compareIncomeTotal !== null &&
                profile.finance.compareIncomeTotal !== undefined
              "
              class="flex justify-between gap-2 text-xs text-gray-500"
            >
              <dt>Total {{ profile.compare.year }}</dt>
              <dd class="tabular-nums">
                {{ formatMoney(profile.finance.compareIncomeTotal ?? 0) }}
              </dd>
            </div>
            <div
              v-for="m in profile.finance.monthly"
              :key="m.month"
              class="flex justify-between gap-2"
            >
              <dt class="text-gray-500">{{ m.month }}</dt>
              <dd class="tabular-nums">{{ formatMoney(m.income) }}</dd>
            </div>
          </dl>
        </section>

        <section
          v-if="canEvents && profile.events.visible"
          class="rounded-xl border border-afc-100 bg-white p-5 shadow-sm dark:border-afc-900 dark:bg-gray-900"
        >
          <h3
            class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
          >
            Events
          </h3>
          <dl class="space-y-1 text-sm">
            <div
              v-if="canExpenses && profile.events.expensesTotal !== null"
              class="flex justify-between gap-2"
            >
              <dt class="text-gray-500">Expenses {{ profile.year }}</dt>
              <dd class="font-semibold">
                {{ formatMoney(profile.events.expensesTotal) }}
              </dd>
            </div>
          </dl>
          <p class="mt-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Upcoming
          </p>
          <ul class="mt-1 space-y-1 text-sm">
            <li v-for="e in profile.events.upcoming" :key="e.id">
              <NuxtLink
                :to="`/events/${e.id}`"
                class="text-primary-700 underline dark:text-afc-300"
              >
                {{ e.title }}
              </NuxtLink>
              <span class="text-xs text-gray-500"> · {{ e.startAt.slice(0, 10) }}</span>
            </li>
            <li v-if="profile.events.upcoming.length === 0" class="text-gray-500">
              None.
            </li>
          </ul>
          <p class="mt-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
            Recent
          </p>
          <ul class="mt-1 space-y-1 text-sm">
            <li v-for="e in profile.events.recent" :key="e.id">
              <NuxtLink
                :to="`/events/${e.id}`"
                class="text-primary-700 underline dark:text-afc-300"
              >
                {{ e.title }}
              </NuxtLink>
              <span class="text-xs text-gray-500"> · {{ e.startAt.slice(0, 10) }}</span>
            </li>
            <li v-if="profile.events.recent.length === 0" class="text-gray-500">None.</li>
          </ul>
        </section>
      </div>

      <!-- Branches details (zone/area) -->
      <section
        v-if="profile.kind !== 'branch' && profile.branchesDetails.length > 0"
        class="mt-8"
      >
        <h3
          class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
        >
          Branches details
        </h3>
        <div class="overflow-x-auto rounded-lg border">
          <table v-table-standard class="min-w-full text-sm">
            <thead class="bg-afc-800 dark:bg-afc-900">
              <tr class="text-left text-xs uppercase tracking-wide text-white">
                <th class="px-3 py-2 font-semibold">Branch</th>
                <th class="px-3 py-2 font-semibold">Pastor</th>
                <th class="px-3 py-2 font-semibold">Type</th>
                <th
                  v-for="q in quarterLabels"
                  :key="q"
                  class="px-2 py-2 text-center font-semibold"
                >
                  {{ q }}
                </th>
                <template v-if="profile.compare">
                  <th
                    v-for="q in quarterLabels"
                    :key="`${q}-cmp`"
                    class="px-2 py-2 text-center font-semibold text-afc-gold-300"
                  >
                    {{ q }} {{ profile.compare.year }}
                  </th>
                </template>
                <th class="px-2 py-2 text-center font-semibold">
                  {{ profile.compare ? `vs ${profile.compare.year}` : 'Growth' }}
                </th>
                <th class="px-3 py-2 text-center font-semibold">Newcomers</th>
                <th
                  v-if="profile.compare"
                  class="px-3 py-2 text-center font-semibold text-afc-gold-300"
                >
                  Newcomers {{ profile.compare.year }}
                </th>
                <th v-if="canEditBranches" class="px-3 py-2 font-semibold print:hidden">
                  Edit
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <template v-for="group in branchGroups" :key="group.key">
                <tr
                  v-if="showProfileGroups && group.rows.length > 1"
                  class="bg-gray-100 dark:bg-gray-900"
                >
                  <td :colspan="branchColSpan" class="px-3 py-2">
                    <button
                      type="button"
                      class="inline-flex items-center gap-2 text-left font-semibold"
                      :aria-expanded="!isGroupCollapsed('branches', group.key)"
                      @click="toggleGroup('branches', group.key)"
                    >
                      <UIcon
                        :name="
                          isGroupCollapsed('branches', group.key)
                            ? 'i-lucide-chevron-right'
                            : 'i-lucide-chevron-down'
                        "
                        class="size-4"
                      />
                      {{ group.label }}
                      <span class="text-xs font-normal text-gray-500">
                        {{ group.rows.length }} branch{{
                          group.rows.length === 1 ? '' : 'es'
                        }}
                      </span>
                    </button>
                  </td>
                </tr>
                <template v-if="!isGroupCollapsed('branches', group.key)">
                  <tr v-for="row in group.rows" :key="row.id">
                    <td class="px-3 py-2 font-medium">
                      <NuxtLink
                        :to="`/branches/${row.id}`"
                        class="text-primary-700 underline dark:text-afc-300"
                      >
                        {{ row.name }}
                      </NuxtLink>
                    </td>
                    <td class="px-3 py-2">{{ row.pastorName ?? '—' }}</td>
                    <td class="px-3 py-2">{{ row.typeLabel }}</td>
                    <td
                      v-for="(q, i) in row.quarters"
                      :key="i"
                      class="px-2 py-2 text-center tabular-nums"
                    >
                      {{ formatInt(q) }}
                    </td>
                    <td
                      v-for="(q, i) in row.compareQuarters ?? []"
                      :key="`cmp-${i}`"
                      class="px-2 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{ formatInt(q) }}
                    </td>
                    <td
                      class="px-2 py-2 text-center font-semibold"
                      :class="
                        (rowGrowth(row) ?? 0) >= 0 ? 'text-green-700' : 'text-red-600'
                      "
                    >
                      {{
                        rowGrowth(row) === null
                          ? '—'
                          : (rowGrowth(row) ?? 0) >= 0
                            ? `+${rowGrowth(row)}%`
                            : `${rowGrowth(row)}%`
                      }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ formatInt(row.newcomers) }}
                    </td>
                    <td
                      v-if="profile.compare"
                      class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{ formatInt(row.compareNewcomers ?? 0) }}
                    </td>
                    <td v-if="canEditBranches" class="px-3 py-2 print:hidden">
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="outline"
                        icon="i-lucide-pencil"
                        label="Edit"
                        @click="openBranchEdit(row)"
                      />
                    </td>
                  </tr>
                  <tr
                    v-if="showProfileGroups && group.rows.length > 1"
                    class="bg-gray-50/80 font-semibold dark:bg-gray-900/70"
                  >
                    <td class="px-3 py-2">Subtotal — {{ group.label }}</td>
                    <td class="px-3 py-2">—</td>
                    <td class="px-3 py-2">—</td>
                    <td
                      v-for="(q, i) in quarterLabels"
                      :key="`sub-q-${group.key}-${i}`"
                      class="px-2 py-2 text-center tabular-nums"
                    >
                      {{ formatInt(sumGroupQuarter(group.rows, 'quarters', i)) }}
                    </td>
                    <template v-if="profile.compare">
                      <td
                        v-for="(q, i) in quarterLabels"
                        :key="`sub-cmp-${group.key}-${i}`"
                        class="px-2 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                      >
                        {{ formatInt(sumGroupQuarter(group.rows, 'compareQuarters', i)) }}
                      </td>
                    </template>
                    <td class="px-2 py-2 text-center">—</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ formatInt(sumGroupField(group.rows, 'newcomers')) }}
                    </td>
                    <td
                      v-if="profile.compare"
                      class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{ formatInt(sumGroupField(group.rows, 'compareNewcomers')) }}
                    </td>
                    <td v-if="canEditBranches" class="px-3 py-2 print:hidden" />
                  </tr>
                </template>
              </template>
              <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                <td class="px-3 py-2">Total</td>
                <td class="px-3 py-2">—</td>
                <td class="px-3 py-2">—</td>
                <td
                  v-for="(q, i) in branchTotals.quarters"
                  :key="`total-q-${i}`"
                  class="px-2 py-2 text-center tabular-nums"
                >
                  {{ formatInt(q) }}
                </td>
                <template v-if="profile.compare">
                  <td
                    v-for="(q, i) in branchTotals.compareQuarters"
                    :key="`total-cmp-${i}`"
                    class="px-2 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                  >
                    {{ formatInt(q) }}
                  </td>
                </template>
                <td class="px-2 py-2 text-center">—</td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ formatInt(branchTotals.newcomers) }}
                </td>
                <td
                  v-if="profile.compare"
                  class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                >
                  {{ formatInt(branchTotals.compareNewcomers) }}
                </td>
                <td v-if="canEditBranches" class="px-3 py-2 print:hidden" />
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Conference centres (zone/area) -->
      <section v-if="profile.conferenceCentres.length > 0" class="mt-8">
        <div class="mb-3 flex flex-wrap items-end justify-between gap-2">
          <h3
            class="border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
          >
            Conference centres
          </h3>
          <UFormField label="Sort by" class="w-48 print:hidden">
            <USelect
              v-model="centreSort"
              :items="[
                { label: 'Name', value: 'name' },
                { label: 'Year started (newest)', value: 'year_desc' },
                { label: 'Year started (oldest)', value: 'year_asc' },
              ]"
              class="w-full"
              aria-label="Sort conference centres"
            />
          </UFormField>
        </div>
        <div class="overflow-x-auto rounded-lg border">
          <table v-table-standard class="min-w-full text-sm">
            <thead class="bg-afc-800 dark:bg-afc-900">
              <tr class="text-left text-xs uppercase tracking-wide text-white">
                <th class="px-3 py-2 font-semibold">Centre</th>
                <th class="px-3 py-2 font-semibold">Main location</th>
                <th class="px-3 py-2 font-semibold">Branches</th>
                <th class="px-3 py-2 font-semibold">Leader</th>
                <th class="px-3 py-2 font-semibold">AVS Coordinator</th>
                <th class="px-3 py-2 font-semibold">Elementary Supt.</th>
                <th class="px-3 py-2 font-semibold">Started</th>
                <th class="px-3 py-2 font-semibold">Address</th>
                <th class="px-3 py-2 font-semibold">Avg attendance</th>
                <th v-if="canEditCentres" class="px-3 py-2 font-semibold print:hidden">
                  Edit
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <template v-for="group in centreGroups" :key="group.key">
                <tr
                  v-if="showProfileGroups && group.rows.length > 1"
                  class="bg-gray-100 dark:bg-gray-900"
                >
                  <td :colspan="canEditCentres ? 10 : 9" class="px-3 py-2">
                    <button
                      type="button"
                      class="inline-flex items-center gap-2 text-left font-semibold"
                      :aria-expanded="!isGroupCollapsed('centres', group.key)"
                      @click="toggleGroup('centres', group.key)"
                    >
                      <UIcon
                        :name="
                          isGroupCollapsed('centres', group.key)
                            ? 'i-lucide-chevron-right'
                            : 'i-lucide-chevron-down'
                        "
                        class="size-4"
                      />
                      {{ group.label }}
                      <span class="text-xs font-normal text-gray-500">
                        {{ group.rows.length }} centre{{
                          group.rows.length === 1 ? '' : 's'
                        }}
                      </span>
                    </button>
                  </td>
                </tr>
                <template v-if="!isGroupCollapsed('centres', group.key)">
                  <tr v-for="c in group.rows" :key="c.id">
                    <td class="px-3 py-2 font-medium">
                      <NuxtLink
                        :to="`/conference-centres/${c.id}`"
                        class="text-primary-700 underline dark:text-afc-300"
                      >
                        {{ c.centre }}
                      </NuxtLink>
                    </td>
                    <td class="px-3 py-2 font-medium">
                      {{ c.mainLocation ?? c.centre }}
                    </td>
                    <td class="px-3 py-2">{{ c.branches.join(', ') || '—' }}</td>
                    <td class="px-3 py-2">{{ c.leaderName ?? '—' }}</td>
                    <td class="px-3 py-2">{{ c.avsCoordinatorName ?? '—' }}</td>
                    <td class="px-3 py-2">{{ c.elementarySuptName ?? '—' }}</td>
                    <td class="px-3 py-2 tabular-nums">{{ c.yearStarted ?? '—' }}</td>
                    <td class="px-3 py-2">{{ c.address ?? '—' }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{
                        c.avgAttendance === null
                          ? 'No recorded attendance yet'
                          : formatInt(c.avgAttendance)
                      }}
                    </td>
                    <td v-if="canEditCentres" class="px-3 py-2 print:hidden">
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="outline"
                        icon="i-lucide-pencil"
                        label="Edit"
                        @click="openCentreEdit(c)"
                      />
                    </td>
                  </tr>
                  <tr
                    v-if="showProfileGroups && group.rows.length > 1"
                    class="bg-gray-50/80 font-semibold dark:bg-gray-900/70"
                  >
                    <td class="px-3 py-2">
                      Subtotal — {{ group.label }} ({{ group.rows.length }})
                    </td>
                    <td class="px-3 py-2">—</td>
                    <td class="px-3 py-2">—</td>
                    <td class="px-3 py-2">—</td>
                    <td class="px-3 py-2">—</td>
                    <td class="px-3 py-2">—</td>
                    <td class="px-3 py-2">—</td>
                    <td class="px-3 py-2">—</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{
                        averageGroupField(group.rows, 'avgAttendance') === null
                          ? '—'
                          : formatInt(averageGroupField(group.rows, 'avgAttendance'))
                      }}
                    </td>
                    <td v-if="canEditCentres" class="px-3 py-2 print:hidden" />
                  </tr>
                </template>
              </template>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Bible Study Centres (grouped by zone/branch, collapsible) -->
      <section v-if="profile.bibleStudyCentres.length > 0" class="mt-8">
        <h3
          class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
        >
          Bible Study Centres
        </h3>
        <div class="overflow-x-auto rounded-lg border">
          <table v-table-standard class="min-w-full text-sm">
            <thead class="bg-afc-800 dark:bg-afc-900">
              <tr class="text-left text-xs uppercase tracking-wide text-white">
                <th class="px-3 py-2 font-semibold">Branch</th>
                <th class="px-3 py-2 font-semibold">Centre</th>
                <th class="px-3 py-2 font-semibold">Code</th>
                <th class="px-3 py-2 font-semibold">Leader</th>
                <th class="px-3 py-2 font-semibold">Address / location</th>
                <th class="px-3 py-2 font-semibold">Status</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <template v-for="group in bscGroups" :key="group.key">
                <tr
                  v-if="showProfileGroups && group.rows.length > 1"
                  class="bg-gray-100 dark:bg-gray-900"
                >
                  <td colspan="6" class="px-3 py-2">
                    <button
                      type="button"
                      class="inline-flex items-center gap-2 text-left font-semibold"
                      :aria-expanded="!isGroupCollapsed('bscs', group.key)"
                      @click="toggleGroup('bscs', group.key)"
                    >
                      <UIcon
                        :name="
                          isGroupCollapsed('bscs', group.key)
                            ? 'i-lucide-chevron-right'
                            : 'i-lucide-chevron-down'
                        "
                        class="size-4"
                      />
                      {{ group.label }}
                      <span class="text-xs font-normal text-gray-500">
                        {{ group.rows.length }} centre{{
                          group.rows.length === 1 ? '' : 's'
                        }}
                      </span>
                    </button>
                  </td>
                </tr>
                <template v-if="!isGroupCollapsed('bscs', group.key)">
                  <tr v-for="bsc in group.rows" :key="bsc.id">
                    <td class="px-3 py-2 font-medium">{{ bsc.branch ?? 'Area-wide' }}</td>
                    <td class="px-3 py-2">
                      <NuxtLink
                        :to="`/bscs/${bsc.id}`"
                        class="text-primary-700 underline dark:text-afc-300"
                      >
                        {{ bsc.name }}
                      </NuxtLink>
                    </td>
                    <td class="px-3 py-2">{{ bsc.code ?? '—' }}</td>
                    <td class="px-3 py-2">{{ bsc.leaderName ?? '—' }}</td>
                    <td class="px-3 py-2">
                      {{ bsc.address || bsc.location || '—' }}
                    </td>
                    <td class="px-3 py-2 capitalize">{{ bsc.status ?? 'active' }}</td>
                  </tr>
                  <tr
                    v-if="showProfileGroups && group.rows.length > 1"
                    class="bg-gray-50/80 font-semibold dark:bg-gray-900/70"
                  >
                    <td colspan="6" class="px-3 py-2">
                      Subtotal — {{ group.label }}: {{ group.rows.length }} Bible Study
                      Centre{{ group.rows.length === 1 ? '' : 's' }}
                    </td>
                  </tr>
                </template>
              </template>
            </tbody>
          </table>
        </div>
      </section>

      <!-- AVS details -->
      <section v-if="profile.avs.perBranch.length > 0" class="mt-8">
        <h3
          class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
        >
          AVS details
        </h3>
        <div class="overflow-x-auto rounded-lg border">
          <table v-table-standard class="min-w-full text-sm">
            <thead class="bg-afc-800 dark:bg-afc-900">
              <tr class="text-left text-xs uppercase tracking-wide text-white">
                <th class="px-3 py-2 font-semibold">Branch</th>
                <th class="px-3 py-2 font-semibold">AVS Leader</th>
                <th class="px-3 py-2 text-center font-semibold">Pry</th>
                <th class="px-3 py-2 text-center font-semibold">Sec</th>
                <th class="px-3 py-2 text-center font-semibold">Other</th>
                <th class="px-3 py-2 text-center font-semibold">Total</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <template v-for="group in avsGroups" :key="group.key">
                <tr
                  v-if="showProfileGroups && group.rows.length > 1"
                  class="bg-gray-100 dark:bg-gray-900"
                >
                  <td colspan="6" class="px-3 py-2">
                    <button
                      type="button"
                      class="inline-flex items-center gap-2 text-left font-semibold"
                      :aria-expanded="!isGroupCollapsed('avs', group.key)"
                      @click="toggleGroup('avs', group.key)"
                    >
                      <UIcon
                        :name="
                          isGroupCollapsed('avs', group.key)
                            ? 'i-lucide-chevron-right'
                            : 'i-lucide-chevron-down'
                        "
                        class="size-4"
                      />
                      {{ group.label }}
                    </button>
                  </td>
                </tr>
                <template v-if="!isGroupCollapsed('avs', group.key)">
                  <tr v-for="row in group.rows" :key="row.branch">
                    <td class="px-3 py-2 font-medium">{{ row.branch }}</td>
                    <td class="px-3 py-2">{{ row.avsLeader ?? '—' }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.primary }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ row.secondary }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.other }}</td>
                    <td class="px-3 py-2 text-center font-semibold tabular-nums">
                      {{ row.total }}
                    </td>
                  </tr>
                  <tr
                    v-if="showProfileGroups && group.rows.length > 1"
                    class="bg-gray-50/80 font-semibold dark:bg-gray-900/70"
                  >
                    <td class="px-3 py-2">Subtotal — {{ group.label }}</td>
                    <td class="px-3 py-2">—</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'primary') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'secondary') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'other') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'total') }}
                    </td>
                  </tr>
                </template>
              </template>
              <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                <td class="px-3 py-2">Total</td>
                <td class="px-3 py-2">—</td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ outreachBranchTotals.primary }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ outreachBranchTotals.secondary }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ outreachBranchTotals.other }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ outreachBranchTotals.total }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Outreach per branch -->
      <section
        v-if="profile.outreach.perBranch.length > 0"
        class="mt-8"
        data-testid="outreach-by-branch"
      >
        <h3
          class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
        >
          Outreach by branch
        </h3>
        <div class="overflow-x-auto rounded-lg border">
          <table v-table-standard class="min-w-full text-sm">
            <thead class="bg-afc-800 dark:bg-afc-900">
              <tr class="text-left text-xs uppercase tracking-wide text-white">
                <th class="px-3 py-2 font-semibold">Branch</th>
                <th class="px-3 py-2 text-center font-semibold">Primary</th>
                <th class="px-3 py-2 text-center font-semibold">Secondary</th>
                <th class="px-3 py-2 text-center font-semibold">Other</th>
                <th class="px-3 py-2 text-center font-semibold">Total</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <template v-for="group in outreachGroups" :key="group.key">
                <tr
                  v-if="showProfileGroups && group.rows.length > 1"
                  class="bg-gray-100 dark:bg-gray-900"
                >
                  <td colspan="5" class="px-3 py-2">
                    <button
                      type="button"
                      class="inline-flex items-center gap-2 text-left font-semibold"
                      :aria-expanded="!isGroupCollapsed('outreach', group.key)"
                      @click="toggleGroup('outreach', group.key)"
                    >
                      <UIcon
                        :name="
                          isGroupCollapsed('outreach', group.key)
                            ? 'i-lucide-chevron-right'
                            : 'i-lucide-chevron-down'
                        "
                        class="size-4"
                      />
                      {{ group.label }}
                    </button>
                  </td>
                </tr>
                <template v-if="!isGroupCollapsed('outreach', group.key)">
                  <tr v-for="row in group.rows" :key="row.branch">
                    <td class="px-3 py-2 font-medium">{{ row.branch }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.primary }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ row.secondary }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.other }}</td>
                    <td class="px-3 py-2 text-center font-semibold tabular-nums">
                      {{ row.total }}
                    </td>
                  </tr>
                  <tr
                    v-if="showProfileGroups && group.rows.length > 1"
                    class="bg-gray-50/80 font-semibold dark:bg-gray-900/70"
                  >
                    <td class="px-3 py-2">Subtotal — {{ group.label }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'primary') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'secondary') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'other') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'total') }}
                    </td>
                  </tr>
                </template>
              </template>
              <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                <td class="px-3 py-2">Total</td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ outreachBranchTotals.primary }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ outreachBranchTotals.secondary }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ outreachBranchTotals.other }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ outreachBranchTotals.total }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Workers per branch (default reporting table for every profile) -->
      <section v-if="profile.workers.perBranch.length > 0" class="mt-8">
        <h3
          class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
        >
          Workers by branch
        </h3>
        <div class="overflow-x-auto rounded-lg border">
          <table v-table-standard class="min-w-full text-sm">
            <thead class="bg-afc-800 dark:bg-afc-900">
              <tr class="text-left text-xs uppercase tracking-wide text-white">
                <th class="px-3 py-2 font-semibold">Branch</th>
                <th class="px-3 py-2 text-center font-semibold">Min</th>
                <th class="px-3 py-2 text-center font-semibold">Tea</th>
                <th class="px-3 py-2 text-center font-semibold">Ush</th>
                <th class="px-3 py-2 text-center font-semibold">Schr</th>
                <th class="px-3 py-2 text-center font-semibold">Alt</th>
                <th class="px-3 py-2 text-center font-semibold">Pastors</th>
                <th class="px-3 py-2 text-center font-semibold">Total</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <template v-for="group in workerGroups" :key="group.key">
                <tr
                  v-if="showProfileGroups && group.rows.length > 1"
                  class="bg-gray-100 dark:bg-gray-900"
                >
                  <td colspan="8" class="px-3 py-2">
                    <button
                      type="button"
                      class="inline-flex items-center gap-2 text-left font-semibold"
                      :aria-expanded="!isGroupCollapsed('workers', group.key)"
                      @click="toggleGroup('workers', group.key)"
                    >
                      <UIcon
                        :name="
                          isGroupCollapsed('workers', group.key)
                            ? 'i-lucide-chevron-right'
                            : 'i-lucide-chevron-down'
                        "
                        class="size-4"
                      />
                      {{ group.label }}
                    </button>
                  </td>
                </tr>
                <template v-if="!isGroupCollapsed('workers', group.key)">
                  <tr v-for="row in group.rows" :key="row.branch">
                    <td class="px-3 py-2 font-medium">{{ row.branch }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ row.ministers }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.teachers }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.ushers }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ row.choristers }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ row.altarWorkers }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.pastors }}</td>
                    <td class="px-3 py-2 text-center font-semibold tabular-nums">
                      {{ row.total }}
                    </td>
                  </tr>
                  <tr
                    v-if="showProfileGroups && group.rows.length > 1"
                    class="bg-gray-50/80 font-semibold dark:bg-gray-900/70"
                  >
                    <td class="px-3 py-2">Subtotal — {{ group.label }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'ministers') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'teachers') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'ushers') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'choristers') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'altarWorkers') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'pastors') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'total') }}
                    </td>
                  </tr>
                </template>
              </template>
              <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                <td class="px-3 py-2">Total</td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ workerBranchTotals.ministers }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ workerBranchTotals.teachers }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ workerBranchTotals.ushers }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ workerBranchTotals.choristers }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ workerBranchTotals.altarWorkers }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ workerBranchTotals.pastors }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ workerBranchTotals.total }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Blessings per branch -->
      <section v-if="profile.blessings.perBranch.length > 0" class="mt-8">
        <h3
          class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
        >
          Blessings breakdown
        </h3>
        <div class="overflow-x-auto rounded-lg border">
          <table v-table-standard class="min-w-full text-sm">
            <thead class="bg-afc-800 dark:bg-afc-900">
              <tr class="text-left text-xs uppercase tracking-wide text-white">
                <th class="px-3 py-2 font-semibold">Branch</th>
                <th class="px-3 py-2 text-center font-semibold">Sal.</th>
                <th class="px-3 py-2 text-center font-semibold">Sanc.</th>
                <th class="px-3 py-2 text-center font-semibold">Bap.</th>
                <th class="px-3 py-2 text-center font-semibold">Rean.</th>
                <th class="px-3 py-2 text-center font-semibold">Heal.</th>
                <th class="px-3 py-2 text-center font-semibold">Oth.</th>
                <th class="px-3 py-2 text-center font-semibold">Total</th>
                <th
                  v-if="profile.compare"
                  class="px-3 py-2 text-center font-semibold text-afc-gold-300"
                >
                  {{ profile.compare.year }} total
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <template v-for="group in blessingGroups" :key="group.key">
                <tr
                  v-if="showProfileGroups && group.rows.length > 1"
                  class="bg-gray-100 dark:bg-gray-900"
                >
                  <td :colspan="profile.compare ? 9 : 8" class="px-3 py-2">
                    <button
                      type="button"
                      class="inline-flex items-center gap-2 text-left font-semibold"
                      :aria-expanded="!isGroupCollapsed('blessings', group.key)"
                      @click="toggleGroup('blessings', group.key)"
                    >
                      <UIcon
                        :name="
                          isGroupCollapsed('blessings', group.key)
                            ? 'i-lucide-chevron-right'
                            : 'i-lucide-chevron-down'
                        "
                        class="size-4"
                      />
                      {{ group.label }}
                    </button>
                  </td>
                </tr>
                <template v-if="!isGroupCollapsed('blessings', group.key)">
                  <tr v-for="row in group.rows" :key="row.branch">
                    <td class="px-3 py-2 font-medium">{{ row.branch }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ row.salvation }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ row.sanctification }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ row.baptismHolyGhost }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ row.reanointing }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.healing }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.other }}</td>
                    <td class="px-3 py-2 text-center font-semibold tabular-nums">
                      {{ formatInt(row.total) }}
                    </td>
                    <td
                      v-if="profile.compare"
                      class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{ formatInt(row.compareTotal ?? 0) }}
                    </td>
                  </tr>
                  <tr
                    v-if="showProfileGroups && group.rows.length > 1"
                    class="bg-gray-50/80 font-semibold dark:bg-gray-900/70"
                  >
                    <td class="px-3 py-2">Subtotal — {{ group.label }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'salvation') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'sanctification') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'baptismHolyGhost') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'reanointing') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'healing') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'other') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ formatInt(sumGroupField(group.rows, 'total')) }}
                    </td>
                    <td
                      v-if="profile.compare"
                      class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{ formatInt(sumGroupField(group.rows, 'compareTotal')) }}
                    </td>
                  </tr>
                </template>
              </template>
              <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                <td class="px-3 py-2">Total</td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ blessingBranchTotals.salvation }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ blessingBranchTotals.sanctification }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ blessingBranchTotals.baptismHolyGhost }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ blessingBranchTotals.reanointing }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ blessingBranchTotals.healing }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ blessingBranchTotals.other }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ formatInt(blessingBranchTotals.total) }}
                </td>
                <td
                  v-if="profile.compare"
                  class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                >
                  {{ formatInt(blessingBranchTotals.compareTotal) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Events per branch -->
      <section
        v-if="profile.events.visible && profile.events.perBranch.length > 0"
        class="mt-8"
        data-testid="events-by-branch"
      >
        <h3
          class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
        >
          Events by branch
        </h3>
        <div class="overflow-x-auto rounded-lg border">
          <table v-table-standard class="min-w-full text-sm">
            <thead class="bg-afc-800 dark:bg-afc-900">
              <tr class="text-left text-xs uppercase tracking-wide text-white">
                <th class="px-3 py-2 font-semibold">Branch</th>
                <th class="px-3 py-2 text-center font-semibold">
                  Events {{ profile.year }}
                </th>
                <th class="px-3 py-2 text-center font-semibold">Upcoming</th>
                <th class="px-3 py-2 text-center font-semibold">Recent</th>
                <th
                  v-if="profile.compare"
                  class="px-3 py-2 text-center font-semibold text-afc-gold-300"
                >
                  {{ profile.compare.year }} events
                </th>
                <th
                  v-if="canExpenses && profile.events.expensesTotal !== null"
                  class="px-3 py-2 text-center font-semibold"
                >
                  Expenses {{ profile.year }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <template v-for="group in eventGroups" :key="group.key">
                <tr
                  v-if="showProfileGroups && group.rows.length > 1"
                  class="bg-gray-100 dark:bg-gray-900"
                >
                  <td
                    :colspan="
                      4 +
                      (profile.compare ? 1 : 0) +
                      (canExpenses && profile.events.expensesTotal !== null ? 1 : 0)
                    "
                    class="px-3 py-2"
                  >
                    <button
                      type="button"
                      class="inline-flex items-center gap-2 text-left font-semibold"
                      :aria-expanded="!isGroupCollapsed('events', group.key)"
                      @click="toggleGroup('events', group.key)"
                    >
                      <UIcon
                        :name="
                          isGroupCollapsed('events', group.key)
                            ? 'i-lucide-chevron-right'
                            : 'i-lucide-chevron-down'
                        "
                        class="size-4"
                      />
                      {{ group.label }}
                    </button>
                  </td>
                </tr>
                <template v-if="!isGroupCollapsed('events', group.key)">
                  <tr v-for="row in group.rows" :key="row.branch">
                    <td class="px-3 py-2 font-medium">{{ row.branch }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.count }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.upcoming }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">{{ row.recent }}</td>
                    <td
                      v-if="profile.compare"
                      class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{ row.compareCount ?? 0 }}
                    </td>
                    <td
                      v-if="canExpenses && profile.events.expensesTotal !== null"
                      class="px-3 py-2 text-center tabular-nums"
                    >
                      {{ formatMoney(row.expensesTotal ?? 0) }}
                    </td>
                  </tr>
                  <tr
                    v-if="showProfileGroups && group.rows.length > 1"
                    class="bg-gray-50/80 font-semibold dark:bg-gray-900/70"
                  >
                    <td class="px-3 py-2">Subtotal — {{ group.label }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'count') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'upcoming') }}
                    </td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ sumGroupField(group.rows, 'recent') }}
                    </td>
                    <td
                      v-if="profile.compare"
                      class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{ sumGroupField(group.rows, 'compareCount') }}
                    </td>
                    <td
                      v-if="canExpenses && profile.events.expensesTotal !== null"
                      class="px-3 py-2 text-center tabular-nums"
                    >
                      {{ formatMoney(sumGroupField(group.rows, 'expensesTotal')) }}
                    </td>
                  </tr>
                </template>
              </template>
              <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                <td class="px-3 py-2">Total</td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ eventBranchTotals.count }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ eventBranchTotals.upcoming }}
                </td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ eventBranchTotals.recent }}
                </td>
                <td
                  v-if="profile.compare"
                  class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                >
                  {{ eventBranchTotals.compareCount }}
                </td>
                <td
                  v-if="canExpenses && profile.events.expensesTotal !== null"
                  class="px-3 py-2 text-center tabular-nums"
                >
                  {{ formatMoney(eventBranchTotals.expensesTotal) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Tithe & offering per branch -->
      <section
        v-if="
          canFinance && profile.finance.visible && profile.finance.perBranch.length > 0
        "
        class="mt-8"
        data-testid="finance-by-branch"
      >
        <h3
          class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
        >
          Tithe &amp; offering by branch ({{ profile.year }})
        </h3>
        <div class="overflow-x-auto rounded-lg border">
          <table v-table-standard class="min-w-full text-sm">
            <thead class="bg-afc-800 dark:bg-afc-900">
              <tr class="text-left text-xs uppercase tracking-wide text-white">
                <th class="px-3 py-2 font-semibold">Branch</th>
                <th class="px-3 py-2 text-center font-semibold">
                  Income {{ profile.year }}
                </th>
                <th
                  v-if="profile.compare"
                  class="px-3 py-2 text-center font-semibold text-afc-gold-300"
                >
                  Income {{ profile.compare.year }}
                </th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <template v-for="group in financeGroups" :key="group.key">
                <tr
                  v-if="showProfileGroups && group.rows.length > 1"
                  class="bg-gray-100 dark:bg-gray-900"
                >
                  <td :colspan="profile.compare ? 3 : 2" class="px-3 py-2">
                    <button
                      type="button"
                      class="inline-flex items-center gap-2 text-left font-semibold"
                      :aria-expanded="!isGroupCollapsed('finance', group.key)"
                      @click="toggleGroup('finance', group.key)"
                    >
                      <UIcon
                        :name="
                          isGroupCollapsed('finance', group.key)
                            ? 'i-lucide-chevron-right'
                            : 'i-lucide-chevron-down'
                        "
                        class="size-4"
                      />
                      {{ group.label }}
                    </button>
                  </td>
                </tr>
                <template v-if="!isGroupCollapsed('finance', group.key)">
                  <tr v-for="row in group.rows" :key="row.branch">
                    <td class="px-3 py-2 font-medium">{{ row.branch }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ formatMoney(row.income) }}
                    </td>
                    <td
                      v-if="profile.compare"
                      class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{ formatMoney(row.compareIncome ?? 0) }}
                    </td>
                  </tr>
                  <tr
                    v-if="showProfileGroups && group.rows.length > 1"
                    class="bg-gray-50/80 font-semibold dark:bg-gray-900/70"
                  >
                    <td class="px-3 py-2">Subtotal — {{ group.label }}</td>
                    <td class="px-3 py-2 text-center tabular-nums">
                      {{ formatMoney(sumGroupField(group.rows, 'income')) }}
                    </td>
                    <td
                      v-if="profile.compare"
                      class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                    >
                      {{ formatMoney(sumGroupField(group.rows, 'compareIncome')) }}
                    </td>
                  </tr>
                </template>
              </template>
              <tr class="bg-gray-50 font-semibold dark:bg-gray-900">
                <td class="px-3 py-2">Total</td>
                <td class="px-3 py-2 text-center tabular-nums">
                  {{ formatMoney(financeBranchTotals.income) }}
                </td>
                <td
                  v-if="profile.compare"
                  class="px-3 py-2 text-center tabular-nums text-gray-500 dark:text-gray-400"
                >
                  {{ formatMoney(financeBranchTotals.compareIncome) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- Management team / departmental heads -->
      <section class="mt-8">
        <div class="mb-2 flex items-center justify-between">
          <h3
            class="text-sm font-bold uppercase tracking-wide text-afc-700 dark:text-afc-300"
          >
            Departmental heads
          </h3>
          <UButton
            size="xs"
            variant="soft"
            icon="i-lucide-user-plus"
            label="Assign a head"
            to="/departments"
          />
        </div>
        <div
          v-if="profile.managementTeam.length > 0"
          class="grid gap-2 sm:grid-cols-2 lg:grid-cols-3"
        >
          <NuxtLink
            v-for="head in profile.managementTeam"
            :key="head.departmentId"
            :to="`/departments/${head.departmentId}`"
            class="flex items-center justify-between rounded-lg border p-3 text-sm transition hover:border-primary-300"
          >
            <span class="font-medium">{{ head.department }}</span>
            <span class="text-gray-600 dark:text-gray-300">{{
              head.leaderName ?? '—'
            }}</span>
          </NuxtLink>
        </div>
        <EmptyState
          v-else
          title="No departmental heads recorded"
          description="Add department leaders on the departments page, then they appear here."
        >
          <template #actions>
            <UButton label="Open departments" to="/departments" />
          </template>
        </EmptyState>
      </section>

      <!-- Leadership coverage: every leadership role at or above this unit -->
      <section
        v-if="profile.leadershipCoverage && profile.leadershipCoverage.length > 0"
        class="mt-8"
      >
        <h3
          class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
        >
          Leadership covering this
          {{
            profile.kind === 'branch'
              ? 'branch'
              : profile.kind === 'zone'
                ? 'zone'
                : 'area'
          }}
        </h3>
        <div class="overflow-x-auto rounded-lg border">
          <table v-table-standard class="min-w-full text-sm">
            <thead class="bg-afc-800 dark:bg-afc-900">
              <tr class="text-left text-xs uppercase tracking-wide text-white">
                <th class="px-3 py-2 font-semibold">Person</th>
                <th class="px-3 py-2 font-semibold">Department</th>
                <th class="px-3 py-2 font-semibold">Role</th>
                <th class="px-3 py-2 font-semibold">Level</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr v-for="(entry, i) in profile.leadershipCoverage" :key="i">
                <td class="px-3 py-2">
                  <NuxtLink
                    :to="`/people/${entry.personId}`"
                    class="font-medium text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                  >
                    {{ entry.personName }}
                  </NuxtLink>
                </td>
                <td class="px-3 py-2">
                  <NuxtLink
                    :to="`/departments/${entry.departmentId}`"
                    class="text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                  >
                    {{ entry.department }}
                  </NuxtLink>
                </td>
                <td class="px-3 py-2 capitalize">{{ entry.role }}</td>
                <td class="px-3 py-2 text-gray-600 dark:text-gray-300">
                  {{ entry.scopeLabel }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- History + timeline -->
      <div class="mt-8 grid gap-6 lg:grid-cols-2">
        <section
          class="rounded-xl border border-afc-100 bg-white p-5 shadow-sm dark:border-afc-900 dark:bg-gray-900"
        >
          <h3
            class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
          >
            History
          </h3>
          <p class="whitespace-pre-line text-sm text-gray-700 dark:text-gray-200">
            {{
              profile.history ? profile.history.slice(0, 600) : 'No history recorded yet.'
            }}
          </p>
          <NuxtLink
            :to="`/${profile.kind === 'branch' ? 'branches' : profile.kind === 'zone' ? 'zones' : 'areas'}/${profile.id}`"
            class="mt-2 inline-block text-sm text-primary-700 underline dark:text-afc-300"
          >
            Full history
          </NuxtLink>
        </section>

        <section
          class="rounded-xl border border-afc-100 bg-white p-5 shadow-sm dark:border-afc-900 dark:bg-gray-900"
        >
          <h3
            class="mb-3 border-b-2 border-afc-gold-400 pb-2 text-sm font-bold uppercase tracking-wide text-afc-800 dark:text-afc-100"
          >
            Timeline
          </h3>
          <ol class="space-y-2 text-sm">
            <li v-for="(item, i) in profile.timeline" :key="i" class="flex gap-3">
              <span class="font-mono text-xs text-gray-500">{{ item.date }}</span>
              <span>
                <span class="font-medium">{{ item.title }}</span>
                <span v-if="item.detail" class="text-gray-500"> · {{ item.detail }}</span>
              </span>
            </li>
            <li v-if="profile.timeline.length === 0" class="text-gray-500">
              No dated milestones yet.
            </li>
          </ol>
        </section>
      </div>

      <UModal
        v-model:open="showLeadership"
        :title="`${profile.leadership.roleLabel} — ${profile.name}`"
        :dismissible="false"
      >
        <template #body>
          <UAlert
            v-if="leadershipError"
            class="mb-3"
            color="error"
            variant="subtle"
            title="Could not update leadership"
            :description="leadershipError"
          />
          <UFormField :label="profile.leadership.roleLabel">
            <EntitySelect
              v-model="leaderPick"
              :items="leadershipItems"
              server-search
              :loading="personPending"
              placeholder="Type a name or worker ID to search…"
              class="w-full"
              @update:search-term="onPersonSearch"
            />
          </UFormField>
          <UCheckbox
            v-model="leaderActing"
            class="mt-4"
            label="Acting in this office (temporary holder)"
          />
          <div
            v-if="leaderPick && (leadershipRolesData?.related_scopes ?? []).length > 0"
            class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          >
            <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
              Also apply this person at related levels
            </p>
            <label
              v-for="scope in leadershipRolesData?.related_scopes ?? []"
              :key="`${scope.scope_type}:${scope.scope_id}`"
              class="mt-2 flex items-center gap-2 text-sm"
            >
              <input
                v-model="leaderExtraScopes"
                type="checkbox"
                class="size-4 accent-primary-600"
                :value="`${scope.scope_type}:${scope.scope_id}`"
              />
              <span>
                {{
                  scope.scope_type === 'zone'
                    ? `Also Zonal Pastor at ${scope.name}`
                    : `Also Area Overseer at ${scope.name}`
                }}
              </span>
            </label>
          </div>
          <p class="mt-2 text-xs text-gray-500">
            Leadership is stored on this {{ kind }} and used by profiles and role-scoped
            reminders. Tick the parent levels above when the same person holds the
            equivalent office there. Youth Leader changes update Youth Officials
            automatically.
          </p>
        </template>
        <template #footer>
          <div class="flex w-full flex-wrap justify-end gap-2">
            <UButton
              v-if="profile.leadership.personId"
              color="error"
              variant="ghost"
              label="Clear"
              :loading="leadershipSaving"
              @click="clearLeadership"
            />
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showLeadership = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save leadership"
              :loading="leadershipSaving"
              @click="saveLeadership"
            />
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="showRoleModal"
        :title="`${roleTarget?.name ?? 'Leadership role'} — ${profile.name}`"
        :dismissible="false"
      >
        <template #body>
          <UAlert
            v-if="roleError"
            class="mb-3"
            color="error"
            variant="subtle"
            title="Could not update leadership role"
            :description="roleError"
          />
          <UFormField :label="roleTarget?.name ?? 'Person'">
            <EntitySelect
              v-model="rolePersonPick"
              :items="rolePersonItems"
              server-search
              :loading="rolePersonPending"
              placeholder="Type a name or worker ID to search (current Youth Officials listed first for Youth Leader)…"
              class="w-full"
              @update:search-term="onRoleSearch"
            />
          </UFormField>
          <UCheckbox
            v-model="roleActing"
            class="mt-4"
            label="Acting in this office (temporary holder)"
          />
          <div
            v-if="
              rolePersonPick && (leadershipRolesData?.related_scopes ?? []).length > 0
            "
            class="mt-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
          >
            <p class="text-xs font-semibold uppercase tracking-wide text-gray-500">
              Also assign this role at related levels
            </p>
            <label
              v-for="scope in leadershipRolesData?.related_scopes ?? []"
              :key="`${scope.scope_type}:${scope.scope_id}`"
              class="mt-2 flex items-center gap-2 text-sm"
            >
              <input
                v-model="roleExtraScopes"
                type="checkbox"
                class="size-4 accent-primary-600"
                :value="`${scope.scope_type}:${scope.scope_id}`"
              />
              <span>
                Also {{ roleTarget?.name }} at {{ scope.name }} ({{ scope.scope_type }})
              </span>
            </label>
          </div>
          <p class="mt-2 text-xs text-gray-500">
            Leaving the person empty and saving clears the role. This {{ kind }} role is
            stored on the leadership registry (0238). Youth Leader changes update the
            Youth Officials register; roles like AVS/Outreach Head update their linked
            department.
          </p>
        </template>
        <template #footer>
          <div class="flex w-full flex-wrap justify-end gap-2">
            <UButton
              v-if="roleTarget?.person"
              color="error"
              variant="ghost"
              label="Clear"
              :loading="roleSaving"
              @click="
                roleTarget && clearRole(roleTarget).then(() => (showRoleModal = false))
              "
            />
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showRoleModal = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save role"
              :loading="roleSaving"
              @click="saveRole"
            />
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="showAssistantModal"
        :title="`${assistantTarget?.name ?? 'Leadership role'} assistant — ${profile.name}`"
        :dismissible="false"
      >
        <template #body>
          <UAlert
            v-if="assistantError"
            class="mb-3"
            color="error"
            variant="subtle"
            title="Could not update the assistant"
            :description="assistantError"
          />
          <UAlert
            v-if="assistantNeedsHead"
            class="mb-3"
            color="warning"
            variant="subtle"
            title="Assign the main role holder first"
            :description="`This ${assistantTarget?.name ?? 'leadership role'} has no main holder yet. Assign the main holder, then add the assistant.`"
          />
          <template v-else>
            <p
              class="mb-3 rounded-lg bg-gray-50 px-3 py-2 text-xs text-gray-600 dark:bg-gray-950 dark:text-gray-300"
            >
              The assistant helps when the main holder is not digitally literate. They
              keep their own role head and receive only the capture access needed:
              <strong>{{
                assistantTarget?.key?.includes('treasurer')
                  ? 'Weekly Remittances & Cash Certificate'
                  : 'weekly attendance'
              }}</strong>
              — not the full role.
            </p>
            <UFormField label="Assistant">
              <EntitySelect
                v-model="assistantPersonPick"
                :items="assistantPersonItems"
                server-search
                :loading="rolePersonPending"
                placeholder="Type a name or worker ID to search…"
                class="w-full"
                @update:search-term="onRoleSearch"
              />
            </UFormField>
            <p class="mt-2 text-xs text-gray-500">
              Leave empty and save to remove the assistant. The main holder stays
              unchanged.
            </p>
          </template>
        </template>
        <template #footer>
          <div class="flex w-full flex-wrap justify-end gap-2">
            <UButton
              v-if="assistantTarget?.assistant_person"
              color="error"
              variant="ghost"
              label="Remove assistant"
              :loading="assistantSaving"
              @click="clearAssistant"
            />
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showAssistantModal = false"
            />
            <UButton
              v-if="assistantNeedsHead"
              icon="i-lucide-user-round-cog"
              label="Assign main role holder"
              @click="openAssistantHeadRole"
            />
            <UButton
              v-else
              icon="i-lucide-save"
              label="Save assistant"
              :loading="assistantSaving"
              @click="saveAssistant"
            />
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="showManageRoles"
        title="Manage leadership roles"
        :dismissible="false"
      >
        <template #body>
          <UAlert
            v-if="positionError"
            class="mb-3"
            color="error"
            variant="subtle"
            title="Could not update leadership roles"
            :description="positionError"
          />
          <p v-else-if="positionMessage" class="mb-3 text-sm text-green-700">
            {{ positionMessage }}
          </p>
          <p class="mb-3 text-xs text-gray-500">
            These offices apply at branch, zone and area level. Retiring a role hides it
            from assignment while keeping its history.
          </p>
          <div
            v-if="positionPending"
            role="status"
            aria-live="polite"
            aria-label="Loading"
            class="flex justify-center py-4"
          >
            <UIcon
              name="i-lucide-loader-circle"
              class="size-5 animate-spin text-gray-400"
            />
          </div>
          <ul v-else class="space-y-2">
            <li
              v-for="position in positionRows"
              :key="position.id"
              class="rounded-lg border border-gray-200 p-3 dark:border-gray-800"
            >
              <div v-if="editingPositionId === position.id" class="space-y-2">
                <UFormField label="Role name">
                  <UInput v-model="editingPositionName" class="w-full" />
                </UFormField>
                <UFormField label="Notes">
                  <UInput v-model="editingPositionNotes" class="w-full" />
                </UFormField>
                <div class="flex flex-wrap justify-end gap-2">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    label="Cancel"
                    @click="editingPositionId = null"
                  />
                  <UButton
                    size="xs"
                    icon="i-lucide-save"
                    label="Save role"
                    :loading="positionSaving"
                    @click="savePosition(position)"
                  />
                </div>
              </div>
              <div v-else class="flex flex-wrap items-center justify-between gap-2">
                <div class="min-w-0">
                  <p class="text-sm font-medium">{{ position.name }}</p>
                  <p class="text-xs text-gray-500">
                    <code>{{ position.key }}</code>
                    <span v-if="position.notes"> · {{ position.notes }}</span>
                  </p>
                </div>
                <div class="flex flex-wrap items-center gap-2">
                  <UBadge
                    :color="position.is_active ? 'success' : 'neutral'"
                    variant="subtle"
                    size="xs"
                  >
                    {{ position.is_active ? 'Active' : 'Retired' }}
                  </UBadge>
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="startEditPosition(position)"
                  />
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    :label="position.is_active ? 'Retire' : 'Activate'"
                    :loading="positionSaving"
                    @click="togglePosition(position)"
                  />
                </div>
              </div>
            </li>
          </ul>
          <div class="mt-4 border-t border-gray-100 pt-3 dark:border-gray-800">
            <p class="text-sm font-medium">Add a leadership role</p>
            <div class="mt-2 grid gap-2 sm:grid-cols-2">
              <UFormField label="Role name">
                <UInput
                  v-model="newPositionName"
                  placeholder="e.g. Prayer Coordinator"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Notes (optional)">
                <UInput v-model="newPositionNotes" class="w-full" />
              </UFormField>
            </div>
            <div class="mt-3 flex justify-end">
              <UButton
                icon="i-lucide-plus"
                label="Add role"
                :loading="positionSaving"
                :disabled="newPositionName.trim() === ''"
                @click="addPosition"
              />
            </div>
          </div>
        </template>
        <template #footer>
          <div class="flex justify-end">
            <UButton
              color="neutral"
              variant="ghost"
              label="Close"
              @click="showManageRoles = false"
            />
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="showBranchEdit"
        :title="`Edit ${branchEditTarget?.name ?? 'branch'}`"
        :dismissible="false"
      >
        <template #body>
          <UAlert
            v-if="branchEditError"
            class="mb-3"
            color="error"
            variant="subtle"
            title="Could not update the branch details"
            :description="branchEditError"
          />
          <div class="grid gap-3 sm:grid-cols-2">
            <UFormField label="Branch name" class="sm:col-span-2">
              <UInput v-model="branchEditName" class="w-full" />
            </UFormField>
            <UFormField label="Branch pastor" class="sm:col-span-2">
              <EntitySelect
                v-model="branchEditPastor"
                :items="branchPastorItems"
                server-search
                :loading="branchPastorPending"
                placeholder="Search person…"
                class="w-full"
                @update:search-term="onBranchPastorSearch"
              />
            </UFormField>
            <UCheckbox
              v-model="branchEditActing"
              class="sm:col-span-2"
              label="Acting in this office (temporary holder)"
            />
            <UFormField label="Branch type">
              <USelect
                v-model="branchEditType"
                :items="branchTypeOptions"
                class="w-full"
                aria-label="Branch type"
              />
            </UFormField>
            <UFormField label="Type label">
              <USelect
                v-model="branchEditLabel"
                :items="branchTypeLabelOptions"
                class="w-full"
                aria-label="Type label"
              />
            </UFormField>
            <UFormField label="Year founded">
              <UInput v-model.number="branchEditYear" type="number" class="w-full" />
            </UFormField>
            <UFormField
              label="Prayer Room first time"
              hint="Shown on the weekly sheet and Telegram"
            >
              <UInput
                v-model="branchEditPrayerTime1"
                placeholder="7:30 AM"
                class="w-full"
              />
            </UFormField>
            <UFormField
              label="Prayer Room second time"
              hint="Shown on the weekly sheet and Telegram"
            >
              <UInput
                v-model="branchEditPrayerTime2"
                placeholder="8:30 AM"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Phone">
              <UInput v-model="branchEditPhone" class="w-full" />
            </UFormField>
            <UFormField label="Email">
              <UInput v-model="branchEditEmail" class="w-full" />
            </UFormField>
            <UFormField label="State">
              <UInput v-model="branchEditState" class="w-full" />
            </UFormField>
            <UFormField label="City">
              <UInput v-model="branchEditCity" class="w-full" />
            </UFormField>
            <UFormField label="Address" class="sm:col-span-2">
              <UTextarea v-model="branchEditAddress" :rows="2" class="w-full" />
            </UFormField>
            <div
              class="rounded-lg border border-gray-200 p-3 dark:border-gray-800 sm:col-span-2"
            >
              <p class="text-xs text-gray-500">
                <template
                  v-if="
                    branchEditTarget?.geoLat != null && branchEditTarget?.geoLng != null
                  "
                >
                  Map pin: {{ branchEditTarget.geoLat }}, {{ branchEditTarget.geoLng }}
                </template>
                <template v-else>No map pin set yet.</template>
              </p>
              <PhoneLocationButton
                v-if="branchEditTarget"
                class="mt-2"
                kind="branch"
                :id="branchEditTarget.id"
                :overwrite="true"
                label="Set branch location from my phone"
                @saved="onBranchLocationSaved"
              />
            </div>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showBranchEdit = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save branch"
              :loading="branchEditSaving"
              @click="saveBranchEdit"
            />
          </div>
        </template>
      </UModal>

      <UModal
        v-model:open="showCentreEdit"
        :title="`Edit ${centreEditTarget?.centre ?? 'conference centre'}`"
        :dismissible="false"
      >
        <template #body>
          <UAlert
            v-if="centreEditError"
            class="mb-3"
            color="error"
            variant="subtle"
            title="Could not update the conference centre"
            :description="centreEditError"
          />
          <div class="grid gap-3">
            <UFormField label="Centre leader">
              <EntitySelect
                v-model="centreEditLeader"
                :items="centreLeaderItems"
                server-search
                :loading="centreLeaderPending"
                placeholder="Search person…"
                class="w-full"
                @update:search-term="onCentreLeaderSearch"
              />
            </UFormField>
            <UFormField label="AVS coordinator">
              <EntitySelect
                v-model="centreEditAvs"
                :items="centreAvsItems"
                server-search
                :loading="centreAvsPending"
                placeholder="Search person…"
                class="w-full"
                @update:search-term="onCentreAvsSearch"
              />
            </UFormField>
            <UFormField label="Elementary superintendent">
              <EntitySelect
                v-model="centreEditElem"
                :items="centreElemItems"
                server-search
                :loading="centreElemPending"
                placeholder="Search person…"
                class="w-full"
                @update:search-term="onCentreElemSearch"
              />
            </UFormField>
            <div class="grid gap-3 sm:grid-cols-2">
              <UFormField label="Year started">
                <UInput v-model.number="centreEditYear" type="number" class="w-full" />
              </UFormField>
              <UFormField label="Address">
                <UInput v-model="centreEditAddress" class="w-full" />
              </UFormField>
            </div>
            <UFormField label="Notes">
              <UTextarea v-model="centreEditLocation" :rows="3" class="w-full" />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showCentreEdit = false"
            />
            <UButton
              icon="i-lucide-save"
              label="Save centre"
              :loading="centreEditSaving"
              @click="saveCentreEdit"
            />
          </div>
        </template>
      </UModal>

      <!-- warnings -->
      <UAlert
        v-for="w in profile.warnings"
        :key="w.code"
        class="mt-3"
        color="warning"
        variant="subtle"
        :title="`${w.section} unavailable`"
        :description="'Part of this profile could not be read; the rest is complete.'"
      />
    </template>

    <EmptyState
      v-else-if="!loadError"
      title="Profile not found"
      description="It does not exist or is outside your scope."
    />
  </div>
</template>
