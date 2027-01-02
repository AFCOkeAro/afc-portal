<script setup lang="ts">
import { LIFE_STATUSES, LIFE_STATUS_LABELS, toProperName } from '@afc/shared'
import {
  COLLECTIONS,
  EDUCATION_LEVEL_LABELS,
  MARITAL_STATUS_LABELS,
  MEMBER_ORIGIN_LABELS,
  POST_SECONDARY_LEVEL_LABELS,
  POST_SECONDARY_STATUS_LABELS,
  POST_TERTIARY_STATUS_LABELS,
  PRIMARY_LEVEL_LABELS,
  SECONDARY_DEPARTMENT_LABELS,
  SECONDARY_LEVEL_LABELS,
  STANDARD_WORKER_ROLES,
  SUNDAY_SCHOOL_CLASS_LABELS,
  formatWorkerRoleLabel,
  parseWorkerRoleLabel,
  workerRoleLabelsWithoutYear,
  type EducationLevel,
  type MaritalStatus,
  type MemberOrigin,
  type PostSecondaryLevel,
  type PostSecondaryStatus,
  type PostTertiaryStatus,
  type SecondaryDepartment,
  type SundaySchoolClassKey,
} from '@afc/shared'
import type {
  BranchSummary,
  HouseholdDetail,
  PersonDepartmentMembership,
  PersonDetail,
} from '~/types/portal'

definePageMeta({ middleware: 'staff' })

const route = useRoute()
const api = useApi()
const permissions = usePermissions()
const id = String(route.params.id)
const showEdit = ref(false)
const savingStatus = ref(false)
const verifying = ref(false)
const actionError = ref('')
const actionNotice = ref('')

const {
  data: person,
  pending,
  error,
  refresh,
} = await useAsyncData(`person-${id}`, () => api.get<PersonDetail>(`/api/people/${id}`))

const branches = await useAsyncData('people-branches', () =>
  api.get<BranchSummary[]>('/api/branches'),
)

/**
 * Static household preview (AFC-929, approved mockup v3). The person
 * detail route returns only the household id + name, so the panel reads
 * the existing GET /api/households/:id — a scoped pure read behind
 * households:read, no migration. Any failure (403 outside scope, 404,
 * offline) resolves to null and the panel falls back to a name link or
 * hides; the route stays fail-closed and nothing is widened.
 */
const canHouseholds = computed(() => permissions.can(COLLECTIONS.households, 'read'))

const householdPreview = ref<HouseholdDetail | null>(null)
if (person.value?.household && canHouseholds.value) {
  try {
    householdPreview.value = await api.get<HouseholdDetail>(
      `/api/households/${person.value.household}`,
    )
  } catch {
    householdPreview.value = null
  }
}

/** Compact attendance chart state (AFC-929): collapsed 120px, enlarged 190px + counts. */
const attendanceExpanded = ref(false)

const canUpdatePeople = computed(() => permissions.can(COLLECTIONS.people, 'update'))
const telegramChatId = ref(String(person.value?.telegram_chat_id ?? ''))
const telegramReportMode = ref(String(person.value?.telegram_report_mode ?? 'staff'))
const telegramModeOptions = [
  { label: 'Staff/leadership only (requires staff role)', value: 'staff' },
  { label: 'Youth-only report', value: 'youth_only' },
  { label: 'Full report (explicit opt-in)', value: 'full' },
  { label: 'No Telegram reports', value: 'none' },
]
const savingTelegram = ref(false)
const telegramError = ref('')
const canSendPasswordLink = computed(() => permissions.can(COLLECTIONS.users, 'read'))
const sendingPasswordLink = ref(false)
const passwordLinkMessage = ref('')
const passwordLinkError = ref('')
async function saveTelegramChatId(): Promise<void> {
  telegramError.value = ''
  savingTelegram.value = true
  try {
    await api.patch(`/api/people/${id}`, {
      telegram_chat_id: telegramChatId.value.trim() || null,
      telegram_report_mode: telegramReportMode.value,
    })
    await refresh()
    actionNotice.value = telegramChatId.value.trim()
      ? `Telegram settings saved — report mode: ${telegramReportMode.value.replace(/_/g, ' ')}.`
      : `Telegram chat ID cleared — report mode: ${telegramReportMode.value.replace(/_/g, ' ')}.`
  } catch (cause) {
    telegramError.value =
      (cause as { message?: string }).message ?? 'Could not save the Telegram settings'
  } finally {
    savingTelegram.value = false
  }
}
async function sendPasswordLink(): Promise<void> {
  passwordLinkMessage.value = ''
  passwordLinkError.value = ''
  sendingPasswordLink.value = true
  try {
    const res = await api.post<{
      data: { sent: boolean; email: string; created_login?: boolean }
    }>(`/api/people/${id}/send-password-link`, {})
    passwordLinkMessage.value = res.data?.created_login
      ? `Portal login created and set-password link sent to ${res.data.email}.`
      : `Set-password link sent to ${res.data?.email ?? person.value?.email ?? 'the person email'}.`
  } catch (cause) {
    passwordLinkError.value =
      (cause as { message?: string }).message ?? 'Could not send the password link'
  } finally {
    sendingPasswordLink.value = false
  }
}

/**
 * Guardian link (quick-win). The record stores only the guardian's id, so the
 * page resolves the name through the same scoped GET /api/people/:id read —
 * fail-soft to the raw id when out of scope or offline. Nothing is widened:
 * a viewer who cannot read the guardian row simply sees no link.
 */
const guardianProfile = ref<{
  id: string
  first_name: string | null
  last_name: string | null
  household: string | null
} | null>(null)
if (person.value?.guardian) {
  try {
    guardianProfile.value = await api.get<{
      id: string
      first_name: string | null
      last_name: string | null
      household: string | null
    }>(`/api/people/${person.value.guardian}`)
  } catch {
    guardianProfile.value = null
  }
}
const guardianDisplayName = computed(() => {
  if (!guardianProfile.value) return ''
  return (
    [guardianProfile.value.first_name, guardianProfile.value.last_name]
      .filter(Boolean)
      .join(' ') || 'Guardian record'
  )
})
function guardianNameTokens(value: string | null | undefined): string[] {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(/\s+/)
    .filter((token) => token && !['mr', 'mrs', 'miss', 'and'].includes(token))
}
const guardianChildRole = computed<'child' | 'relative'>(() => {
  const guardian = guardianProfile.value
  if (!guardian) return 'child'
  const childTokens = guardianNameTokens(person.value?.last_name)
  const guardianTokens = new Set([
    ...guardianNameTokens(guardian.first_name),
    ...guardianNameTokens(guardian.last_name),
  ])
  if (childTokens.length === 0 || guardianTokens.size === 0) return 'child'
  return childTokens.some((token) => guardianTokens.has(token)) ? 'child' : 'relative'
})

/**
 * Create a household from the guardian link. Head is the guardian (the adult);
 * the current person is added as a member. Either step failing leaves the
 * error on the panel and nothing half-linked: a person already homed
 * elsewhere is a 409 from the members route and is surfaced, not forced.
 */
const creatingHousehold = ref(false)
const householdActionError = ref('')
const canCreateHousehold = computed(
  () =>
    permissions.can(COLLECTIONS.households, 'create') &&
    permissions.can(COLLECTIONS.households, 'update') &&
    canUpdatePeople.value,
)
async function createHouseholdFromGuardian(): Promise<void> {
  if (!person.value?.guardian || person.value.household || creatingHousehold.value) return
  creatingHousehold.value = true
  householdActionError.value = ''
  try {
    const guardianId = String(person.value.guardian)
    const surname = guardianProfile.value?.last_name || person.value.last_name || 'Family'
    // useApi returns the raw response body: the new id lives under `data`.
    // Read it defensively — an undefined id previously built a members URL
    // ending in "undefined" and surfaced as a Directus households failure.
    const created = await api.post<{ data: { id: string } }>('/api/households', {
      name: `${surname} family`,
      household_head: guardianId,
    })
    const householdId = String(created.data?.id ?? '')
    if (!householdId) {
      throw new Error(
        'The household was created but returned no id — nothing was linked.',
      )
    }
    // Link both sides: the guardian (head) unless already homed, and this
    // person. people.household is the link the roster reads.
    const linkIds = new Set<string>()
    if (!guardianProfile.value?.household) linkIds.add(guardianId)
    linkIds.add(String(person.value.id))
    for (const pid of linkIds) {
      await api.post(`/api/households/${householdId}/members`, {
        person: pid,
        ...(pid === String(person.value.id) ? { role: guardianChildRole.value } : {}),
      })
    }
    await refresh()
    if (canHouseholds.value) {
      try {
        householdPreview.value = await api.get<HouseholdDetail>(
          `/api/households/${householdId}`,
        )
      } catch {
        householdPreview.value = null
      }
    }
  } catch (cause) {
    householdActionError.value =
      (cause as { message?: string }).message ?? 'Could not create that household'
  } finally {
    creatingHousehold.value = false
  }
}
const convertingVisitor = ref(false)
const convertError = ref('')

/**
 * People-only merge (owner-scoped): fold a duplicate into this record. This
 * page is the winner; the picker names the loser. The server moves the
 * loser's registrations, guardian references and household head, then
 * archives the loser — nothing is deleted, and a loser holding a member
 * login is refused. The button hides without the people update grant.
 */
const showMerge = ref(false)
const mergeSearch = ref('')
interface MergeCandidate {
  id: string
  first_name: string | null
  last_name: string | null
}
const mergeCandidates = ref<MergeCandidate[]>([])
const mergeSearching = ref(false)
const mergeLoserId = ref('')
const mergeConfirmName = ref('')
const merging = ref(false)
const mergeError = ref('')
let mergeTimer: ReturnType<typeof setTimeout> | null = null

function mergeCandidateName(row: {
  first_name: string | null
  last_name: string | null
}): string {
  return (
    toProperName([row.first_name, row.last_name].filter(Boolean).join(' ')) ||
    'Unnamed record'
  )
}

watch(mergeSearch, (term: string) => {
  if (mergeTimer) clearTimeout(mergeTimer)
  if (!showMerge.value) return
  const needle = term.trim()
  if (needle.length < 2) {
    mergeCandidates.value = []
    return
  }
  mergeTimer = setTimeout(() => void searchMergeCandidates(needle), 300)
})

async function searchMergeCandidates(needle: string): Promise<void> {
  mergeSearching.value = true
  try {
    const response = await api.get<{
      data: Array<{ id: string; first_name: string | null; last_name: string | null }>
    }>('/api/people', { query: { search: needle, limit: 10 } })
    mergeCandidates.value = (response.data ?? []).filter(
      (row: MergeCandidate) => row.id !== person.value?.id,
    )
  } catch {
    mergeCandidates.value = []
  } finally {
    mergeSearching.value = false
  }
}

function openMerge(): void {
  mergeSearch.value = ''
  mergeCandidates.value = []
  mergeLoserId.value = ''
  mergeConfirmName.value = ''
  mergeError.value = ''
  showMerge.value = true
}

async function submitMerge(): Promise<void> {
  if (!person.value || !mergeLoserId.value || merging.value) return
  const loser = mergeCandidates.value.find(
    (row: MergeCandidate) => row.id === mergeLoserId.value,
  )
  if (!loser) {
    mergeError.value = 'Pick the duplicate from the search results.'
    return
  }
  if (mergeConfirmName.value.trim().toLowerCase() !== 'merge') {
    mergeError.value = 'Type MERGE to confirm.'
    return
  }
  merging.value = true
  mergeError.value = ''
  try {
    const result = await api.post<{
      data: { moved: { registrations: number; guardians: number; households: number } }
    }>('/api/people/merge', {
      winner_id: person.value.id,
      loser_id: mergeLoserId.value,
    })
    const moved = result.data.moved
    mergeError.value = ''
    showMerge.value = false
    await navigateTo(`/people/${person.value.id}`, { replace: true })
    await refresh()
    actionNotice.value =
      `Merged ${mergeCandidateName(loser)}: ${moved.registrations} registrations, ` +
      `${moved.guardians} guardian links, ${moved.households} households moved.`
  } catch (cause) {
    mergeError.value =
      (cause as { message?: string }).message ?? 'Could not merge those records'
  } finally {
    merging.value = false
  }
}

async function markVerified(): Promise<void> {
  if (!person.value) return
  verifying.value = true
  actionError.value = ''
  try {
    await api.patch(`/api/people/${person.value.id}`, {
      profile_review_pending: false,
    })
    await refresh()
    actionNotice.value = 'Profile verified — the review flag is cleared.'
  } catch (cause) {
    actionError.value =
      (cause as { message?: string })?.message ?? 'Could not mark verified'
  } finally {
    verifying.value = false
  }
}

const tagInput = ref('')
const tagBusy = ref(false)
const tagError = ref('')
const tagSuggestions = ref<string[]>([])

/** Register offices (role + appointment year) parsed from stored labels. */
const workerDepartments = computed<Array<{ role: string; year: number | null }>>(() =>
  (person.value?.worker_roles ?? []).map((label) => parseWorkerRoleLabel(String(label))),
)
const isAvsMember = computed(() =>
  (person.value?.worker_roles ?? []).some((label) =>
    /^(teacher|minister|avs)(\s|$|\()/i.test(String(label).trim()),
  ),
)
const workerRolesMissingYear = computed(() =>
  workerRoleLabelsWithoutYear(person.value?.worker_roles),
)
const workerRoleEditing = ref<number | 'new' | null>(null)
const workerRoleSaving = ref(false)
const workerRoleError = ref('')
const workerRoleForm = reactive({ role: '', year: '' })
const workerRoleOptions = computed(() => {
  const roles = new Set<string>(STANDARD_WORKER_ROLES)
  for (const office of workerDepartments.value) {
    if (office.role) roles.add(office.role)
  }
  return [...roles].map((role) => ({ label: role, value: role }))
})
const currentYear = new Date().getFullYear()

function startAddWorkerRole(): void {
  workerRoleEditing.value = 'new'
  workerRoleForm.role = ''
  workerRoleForm.year = ''
  workerRoleError.value = ''
  actionNotice.value = ''
}

function startEditWorkerRole(index: number): void {
  const office = workerDepartments.value[index]
  if (!office) return
  workerRoleEditing.value = index
  workerRoleForm.role = office.role
  workerRoleForm.year = office.year == null ? '' : String(office.year)
  workerRoleError.value = ''
  actionNotice.value = ''
}

function cancelWorkerRoleEdit(): void {
  workerRoleEditing.value = null
  workerRoleError.value = ''
}

async function saveWorkerRoles(roles: string[], notice: string): Promise<void> {
  if (!person.value) return
  workerRoleSaving.value = true
  workerRoleError.value = ''
  actionError.value = ''
  actionNotice.value = ''
  try {
    await api.patch(`/api/people/${person.value.id}`, { worker_roles: roles })
    await refresh()
    workerRoleEditing.value = null
    actionNotice.value = notice
  } catch (cause) {
    const error = cause as {
      message?: string
      fields?: Record<string, string>
      data?: { fields?: Record<string, string> }
    }
    workerRoleError.value =
      error.fields?.worker_roles ??
      error.data?.fields?.worker_roles ??
      error.message ??
      'Could not save the worker office'
  } finally {
    workerRoleSaving.value = false
  }
}

async function saveWorkerRole(): Promise<void> {
  if (!person.value) return
  const role = workerRoleForm.role.trim()
  const yearText = workerRoleForm.year.trim()
  if (!role) {
    workerRoleError.value = 'Choose the worker office'
    return
  }
  const year = yearText === '' ? null : Number(yearText)
  if (
    year !== null &&
    (!Number.isInteger(year) || year < 1900 || year > currentYear + 1)
  ) {
    workerRoleError.value = `Enter a year between 1900 and ${currentYear + 1}, or leave it blank`
    return
  }
  const labels: string[] = workerDepartments.value.map(
    (office: { role: string; year: number | null }): string =>
      String(
        formatWorkerRoleLabel(
          office.role,
          office.year == null ? '' : String(office.year),
        ),
      ),
  )
  const label = formatWorkerRoleLabel(role, year == null ? '' : String(year))
  if (workerRoleEditing.value === 'new') labels.push(label)
  else if (typeof workerRoleEditing.value === 'number') {
    labels[workerRoleEditing.value] = label
  }
  await saveWorkerRoles([...new Set(labels)], `Worker office saved: ${label}.`)
}

async function removeWorkerRole(index: number): Promise<void> {
  const office = workerDepartments.value[index]
  if (!office) return
  const labels: string[] = workerDepartments.value
    .filter((_: { role: string; year: number | null }, at: number) => at !== index)
    .map((entry: { role: string; year: number | null }): string =>
      String(
        formatWorkerRoleLabel(entry.role, entry.year == null ? '' : String(entry.year)),
      ),
    )
  await saveWorkerRoles(labels, `Removed worker office: ${office.role}.`)
}

async function loadTagSuggestions(): Promise<void> {
  if (!canUpdatePeople.value) return
  try {
    const response = await api.get<{ data: Array<{ name: string }> }>('/api/tags')
    const owned = new Set((person.value?.tags ?? []).map((tag) => String(tag)))
    tagSuggestions.value = (response.data ?? [])
      .map((row) => String(row.name ?? ''))
      .filter((tag) => tag !== '' && !owned.has(tag))
  } catch {
    tagSuggestions.value = []
  }
}

watch(
  () => person.value?.tags,
  () => {
    void loadTagSuggestions()
  },
  { immediate: true },
)

async function changeTags(
  mode: 'add-tags' | 'remove-tags',
  tags: string[],
): Promise<void> {
  if (!person.value) return
  tagBusy.value = true
  tagError.value = ''
  try {
    await api.post('/api/people/bulk', {
      action: mode,
      person_ids: [person.value.id],
      tags,
    })
    await refresh()
  } catch (cause) {
    tagError.value = (cause as { message?: string }).message ?? 'Could not update tags'
  } finally {
    tagBusy.value = false
  }
}

async function addTag(): Promise<void> {
  if (!tagInput.value.trim()) return
  await changeTags('add-tags', [tagInput.value.trim()])
  tagInput.value = ''
}

async function removeTag(tag: string): Promise<void> {
  await changeTags('remove-tags', [tag])
}

async function convertVisitor(): Promise<void> {
  if (!person.value) return
  convertingVisitor.value = true
  convertError.value = ''
  try {
    await api.post(`/api/people/${person.value.id}/convert-visitor`)
    await refresh()
  } catch (cause) {
    convertError.value =
      (cause as { message?: string }).message ?? 'Could not convert this visitor'
  } finally {
    convertingVisitor.value = false
  }
}

const profileRows = computed(() => {
  const row = person.value
  if (!row) return [] as Array<{ label: string; value: string }>
  const text = (value: unknown): string => String(value ?? '').trim()
  const marital = row.marital_status
    ? (MARITAL_STATUS_LABELS[row.marital_status as MaritalStatus] ?? row.marital_status)
    : ''
  const education = row.education_level
    ? (EDUCATION_LEVEL_LABELS[row.education_level as EducationLevel] ??
      row.education_level)
    : ''
  const origin = row.member_origin
    ? (MEMBER_ORIGIN_LABELS[row.member_origin as MemberOrigin] ?? row.member_origin)
    : ''
  const primaryLevel = row.primary_level
    ? (PRIMARY_LEVEL_LABELS[row.primary_level as keyof typeof PRIMARY_LEVEL_LABELS] ??
      row.primary_level)
    : ''
  const secondaryLevel = row.secondary_level
    ? (SECONDARY_LEVEL_LABELS[
        row.secondary_level as keyof typeof SECONDARY_LEVEL_LABELS
      ] ?? row.secondary_level)
    : ''
  const secondary = row.secondary_department
    ? (SECONDARY_DEPARTMENT_LABELS[row.secondary_department as SecondaryDepartment] ??
      row.secondary_department)
    : ''
  const postSecondary = row.post_secondary_status
    ? (POST_SECONDARY_STATUS_LABELS[row.post_secondary_status as PostSecondaryStatus] ??
      row.post_secondary_status)
    : ''
  const postSecondaryLevel = row.post_secondary_level
    ? (POST_SECONDARY_LEVEL_LABELS[row.post_secondary_level as PostSecondaryLevel] ??
      row.post_secondary_level)
    : ''
  const sundaySchool = row.sunday_school_class
    ? (SUNDAY_SCHOOL_CLASS_LABELS[row.sunday_school_class as SundaySchoolClassKey] ??
      row.sunday_school_class)
    : ''
  const postTertiary = row.post_tertiary_status
    ? (POST_TERTIARY_STATUS_LABELS[row.post_tertiary_status as PostTertiaryStatus] ??
      row.post_tertiary_status)
    : ''
  const hasAddress = [
    row.address_house_number,
    row.address_street,
    row.address_bus_stop,
    row.address_landmark,
    row.address_lga,
    row.address_city,
    row.address_state,
  ].some((part) => text(part))
  const address = hasAddress
    ? [
        [row.address_house_number, row.address_street].filter(Boolean).join(' '),
        row.address_bus_stop ? `Bus stop: ${row.address_bus_stop}` : '',
        row.address_landmark ? `Landmark: ${row.address_landmark}` : '',
        [row.address_lga, row.address_city, row.address_state].filter(Boolean).join(', '),
        row.address_country,
      ]
        .filter((part) => text(part))
        .join('\n')
    : ''
  return [
    { label: 'Other names', value: text(row.other_names) },
    ...(row.hq_worker_id
      ? [
          {
            label: 'HQ worker id',
            value: `WID ${row.hq_worker_id} · reserved HQ join key`,
          },
        ]
      : []),
    { label: 'Alternate phone', value: text(row.alternate_phone) },
    { label: 'Marital status', value: marital },
    { label: 'Profession / Industry', value: text(row.occupation) },
    {
      label: 'Years of experience',
      value: row.years_experience == null ? '' : String(row.years_experience),
    },
    { label: 'Category', value: text(row.employment_status).replace(/_/g, ' ') },
    { label: 'Education level', value: education },
    { label: 'Sunday school class', value: sundaySchool },
    { label: 'Primary class', value: primaryLevel },
    { label: 'Secondary class', value: secondaryLevel },
    { label: 'Secondary department', value: secondary },
    { label: 'Post-secondary status', value: postSecondary },
    { label: 'ND / HND class', value: postSecondaryLevel },
    { label: 'Undergraduate level', value: text(row.undergraduate_level) },
    {
      label: 'Admission year',
      value: row.admission_year == null ? '' : String(row.admission_year),
    },
    { label: 'Course of study', value: text(row.course_of_study) },
    { label: 'Institution', value: text(row.institution) },
    {
      label: 'Graduation year',
      value: row.graduation_year == null ? '' : String(row.graduation_year),
    },
    { label: 'Post-tertiary status', value: postTertiary },
    { label: 'Membership origin', value: origin },
    { label: 'Other area', value: text(row.other_area) },
    { label: 'Other branch', value: text(row.other_branch) },
    { label: 'Address', value: address },
  ].filter((entry) => entry.value !== '')
})

const showDob = computed(() =>
  permissions.isFieldVisible(COLLECTIONS.people, 'date_of_birth'),
)

const restrictedMessage = computed(() => {
  const hidden = permissions.hiddenFields(COLLECTIONS.people)
  if (hidden.length === 0) return ''
  return `Not shown on this account: ${hidden.join(', ')}.`
})

const displayName = computed(() => {
  const row = person.value
  if (!row) return 'Person'
  return toProperName(
    row.preferred_name || [row.first_name, row.last_name].filter(Boolean).join(' '),
  )
})

/**
 * AFC-929 icon-panel helpers. Initials mirror PersonAvatar (first + last
 * initial, never raw ids); first names are the display-name head token
 * (data minimisation — the full roster lives on the household page).
 */
function initialsFor(name: string | null | undefined): string {
  if (!name) return '?'
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  if (parts.length === 1) return (parts[0] ?? '').slice(0, 2).toUpperCase()
  const first = parts[0] ?? ''
  const last = parts[parts.length - 1] ?? ''
  return (first.charAt(0) + last.charAt(0)).toUpperCase() || '?'
}

function firstNameOf(name: string | null | undefined): string {
  const head = (name ?? '').trim().split(/\s+/).filter(Boolean)[0]
  return head || '—'
}

/**
 * Household tiles label under the member's first name only. The household
 * API's display_name is surname-first for tables, so read first_name directly
 * instead of slicing display_name (which previously rendered the surname).
 */
function memberFirstName(member: {
  first_name?: string | null
  display_name?: string | null
}): string {
  const first = toProperName(member.first_name ?? '')
  return first || firstNameOf(member.display_name)
}

function formatMonthYear(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
}

function tenureSince(value: string | null | undefined): string | null {
  if (!value) return null
  const start = new Date(value)
  if (Number.isNaN(start.getTime())) return null
  const now = new Date()
  const months =
    (now.getFullYear() - start.getFullYear()) * 12 + (now.getMonth() - start.getMonth())
  if (months < 0) return null
  const years = Math.floor(months / 12)
  const rest = months % 12
  if (years === 0) return `${rest} mo${rest === 1 ? '' : 's'}`
  return `${years} yr${years === 1 ? '' : 's'} ${rest} mo${rest === 1 ? '' : 's'}`
}

/** Birthday renders day + month only; the birth year is withheld on this surface. */
function birthdayDayMonth(value: string | null | undefined): string {
  if (!value) return '—'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value)
  const monthNames = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ]
  if (match) {
    const month = monthNames[Number(match[2]) - 1] ?? match[2]
    return `${Number(match[3])} ${month}`
  }
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function householdRoleLabel(member: {
  is_head: boolean
  household_role: string | null
}): string {
  if (member.is_head) return 'Head'
  return member.household_role?.replace(/_/g, ' ') || 'member'
}

const addressCoords = computed(() => {
  const lat = Number(person.value?.address_latitude ?? NaN)
  const lng = Number(person.value?.address_longitude ?? NaN)
  return Number.isFinite(lat) && Number.isFinite(lng) ? { lat, lng } : null
})
/** Nigeria-plausible pin (board Dec 2026): stray geocodes from imports or
 *  place pickers (e.g. a Mexico pin on an Ifo address) must not render. */
const addressPinPlausible = computed(() => {
  const c = addressCoords.value
  if (!c) return false
  return c.lat >= 4 && c.lat <= 14 && c.lng >= 2.5 && c.lng <= 15.5
})
const addressMapsLink = computed(() => {
  const c = addressCoords.value
  const query =
    c && addressPinPlausible.value ? `${c.lat},${c.lng}` : person.value?.address || ''
  return query
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`
    : null
})

const photoUrl = computed(() =>
  person.value?.photo_file ? `/api/people/${person.value.id}/photo` : null,
)

const photoInput = ref<HTMLInputElement | null>(null)
const photoSaving = ref(false)

async function uploadPhoto(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement
  const picked = input.files?.[0] ?? null
  input.value = ''
  if (!picked || !person.value) return
  photoSaving.value = true
  actionError.value = ''
  try {
    const form = new FormData()
    form.append('photo', picked)
    await api.post(`/api/people/${person.value.id}/photo`, form)
    await refresh()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not upload the photo'
  } finally {
    photoSaving.value = false
  }
}

const attendanceItems = computed(
  () => person.value?.timeline.filter((item) => item.kind === 'attendance') ?? [],
)
const eventItems = computed(
  () => person.value?.timeline.filter((item) => item.kind === 'registration') ?? [],
)
const visitorItems = computed(
  () => person.value?.timeline.filter((item) => item.kind === 'visitor') ?? [],
)
const welfareItems = computed(
  () => person.value?.timeline.filter((item) => item.kind === 'welfare') ?? [],
)

/**
 * ChurchCRM timeline parity (AFC-866): Notes / Events / System filter over
 * the existing kinds, where data exists. Mapping is the smallest
 * defensible reading of the sample — Notes are pastoral follow-ups
 * (visitor), Events are gatherings (attendance + registration), System
 * is the confidential case trail (welfare, still gated on
 * welfare_cases:read). No new kinds are invented; an empty filter shows
 * the empty state, never foreign rows.
 */
type TimelineFilter = 'all' | 'notes' | 'events' | 'system'
const timelineFilter = ref<TimelineFilter>('all')
const timelineFilters: { id: TimelineFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'notes', label: 'Notes' },
  { id: 'events', label: 'Events' },
  { id: 'system', label: 'System' },
]
const filteredTimeline = computed(() => {
  const items = person.value?.timeline ?? []
  switch (timelineFilter.value) {
    case 'notes':
      return items.filter((item) => item.kind === 'visitor')
    case 'events':
      return items.filter(
        (item) => item.kind === 'attendance' || item.kind === 'registration',
      )
    case 'system':
      return items.filter((item) => item.kind === 'welfare')
    default:
      return items
  }
})

/**
 * Anchor sections per prd-addendum-v4 §1 + wireframes-v3 screen 1. Gates are
 * capabilities, never role names (data-model §13 rule 7): a section the
 * session cannot read is absent from the page (US-S1 AC4 — a
 * volunteer sees no welfare section).
 *
 * AFC-1015: tab strip removed per user direction — sections render as a
 * single scrolling right rail, no SectionNav.
 */
const canAttendance = computed(() =>
  permissions.can(COLLECTIONS.attendanceSessions, 'read'),
)
const canRegistrations = computed(() => permissions.can(COLLECTIONS.events, 'read'))
const canFollowUps = computed(() => permissions.can(COLLECTIONS.visitors, 'read'))
const canWelfare = computed(() => permissions.can(COLLECTIONS.welfareCases, 'read'))
const canLeadership = computed(() => permissions.can(COLLECTIONS.departments, 'read'))
const leadershipRoles = computed(() => person.value?.leadership_roles ?? [])
function departmentLevelLabel(row: {
  branch_name?: string | null
  zone_name?: string | null
  area_name?: string | null
}): string {
  if (row.branch_name) return 'Branch'
  if (row.zone_name) return 'Zone'
  if (row.area_name) return 'Area'
  return 'Area-wide'
}
function departmentScopeLabel(row: {
  branch_name?: string | null
  zone_name?: string | null
  area_name?: string | null
}): string {
  const level = departmentLevelLabel(row)
  const name = row.branch_name ?? row.zone_name ?? row.area_name
  return name && name !== level ? `${level} · ${name}` : level
}
/**
 * Same department at branch/zone/area collapses to one row with levels.
 * Branch ministry children (migration 0245) also fold into their area parent
 * so a person linked at both levels does not look duplicated.
 */
const groupedDepartments = computed(() => {
  const memberships = person.value?.departments ?? []
  const byId = new Map(memberships.map((membership) => [membership.id, membership]))
  const groups = new Map<
    string,
    {
      key: string
      id: string
      name: string
      roles: Set<string>
      levels: Set<string>
      entries: PersonDepartmentMembership[]
    }
  >()
  for (const membership of memberships) {
    const parent = membership.parent_department
      ? byId.get(membership.parent_department)
      : undefined
    const anchor = parent ?? membership
    const key = anchor.name.trim().toLowerCase()
    let group = groups.get(key)
    if (!group) {
      group = {
        key,
        id: anchor.id,
        name: anchor.name,
        roles: new Set<string>(),
        levels: new Set<string>(),
        entries: [],
      }
      groups.set(key, group)
    }
    if (membership.role) group.roles.add(membership.role)
    group.levels.add(departmentScopeLabel(membership))
    group.entries.push(membership)
  }
  return [...groups.values()].map((group) => ({
    ...group,
    roleLabel:
      group.roles.size > 0
        ? [...group.roles].map((role) => role.replace(/_/g, ' ')).join(', ')
        : 'No role',
    levelLabel: [...group.levels].join(', '),
    scopeTitle: group.entries.map((entry) => departmentScopeLabel(entry)).join('; '),
  }))
})
const leadershipRoleCount = computed(
  () => leadershipRoles.value.length + groupedDepartments.value.length,
)
const canComms = computed(() => permissions.can(COLLECTIONS.communications, 'read'))

interface PersonCommRow {
  id: string
  channel: string
  status: string
  sent_at: string | null
  source_kind: string
  created_at: string | null
}

const { data: commsData } = await useAsyncData(
  () => `person-${person.value?.id ?? id}-comms`,
  () =>
    canComms.value && person.value
      ? api.get<{ data: PersonCommRow[] }>(
          `/api/people/${person.value.id}/communications`,
        )
      : Promise.resolve({ data: [] as PersonCommRow[] }),
  { watch: [canComms] },
)
const personComms = computed(() => commsData.value?.data ?? [])

function formatCommsDate(value: string): string {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

const personStatusOptions = [
  { label: 'Active', value: 'active' },
  { label: 'Retired', value: 'retired' },
  { label: 'Deceased', value: 'deceased' },
  { label: 'Unknown', value: 'unknown' },
  { label: 'Disciplined', value: 'disciplined' },
  { label: 'Left', value: 'left' },
  { label: 'Archived', value: 'archived' },
]
const personStatusColor = computed(() => {
  const status = person.value?.status
  if (status === 'active') return 'success'
  if (status === 'archived' || status === 'left') return 'neutral'
  if (status === 'deceased' || status === 'retired') return 'info'
  if (status === 'disciplined') return 'error'
  return 'warning'
})
async function setPersonStatus(status: string): Promise<void> {
  if (!person.value || person.value.status === status) return
  savingStatus.value = true
  actionError.value = ''
  try {
    await api.patch(`/api/people/${person.value.id}`, { status })
    await refresh()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not update status'
  } finally {
    savingStatus.value = false
  }
}
const lifeStatusOptions = LIFE_STATUSES.map((value) => ({
  label: LIFE_STATUS_LABELS[value],
  value,
}))
const savingLifeStatus = ref(false)
async function setLifeStatus(status: string): Promise<void> {
  if (!person.value || (person.value.life_status ?? 'active') === status) return
  savingLifeStatus.value = true
  actionError.value = ''
  try {
    await api.patch(`/api/people/${person.value.id}`, { life_status: status })
    await refresh()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not update life status'
  } finally {
    savingLifeStatus.value = false
  }
}
const isChorister = computed(() => {
  const rows = (person.value?.departments ?? []).map((dept) => String(dept.name ?? ''))
  return rows.some((name) => /chorister/i.test(name))
})
const musicProfile = computed(() => {
  const raw = (person.value?.music_profile ?? {}) as Record<string, unknown>
  return [
    ['Rudiment', raw.rudiment_date],
    ['Sight Reading', raw.sight_reading_date],
    ['Art of Singing', raw.art_of_singing_date],
    ['Junior Chorister', raw.junior_chorister_date],
    ['Senior Chorister', raw.senior_chorister_date],
  ]
    .filter(([, value]) => Boolean(value))
    .map(([label, value]) => ({ label: String(label), value: String(value) }))
})
</script>

<template>
  <div>
    <div class="mb-4">
      <UButton
        to="/people"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-lucide-arrow-left"
        label="Back to people"
      />
    </div>

    <div
      v-if="pending"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-16"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <UAlert
      v-else-if="error"
      color="error"
      variant="subtle"
      title="Could not load this person"
      :description="error.message"
    />

    <template v-else-if="person">
      <!-- AFC-1015: no full-width picture banner, no tab strip.
        Compact title row lives in the scrolling right rail; the left rail
        holds the two static panels (summary + household) and never scrolls
        away (sticky). -->
      <UAlert
        v-if="actionError"
        class="mb-4"
        color="error"
        variant="subtle"
        :description="actionError"
      />
      <UAlert
        v-if="restrictedMessage"
        class="mb-4"
        color="warning"
        variant="subtle"
        icon="i-lucide-shield-alert"
        title="Restricted on this account"
        :description="restrictedMessage"
      />
      <template v-if="person.profile_review_pending">
        <UAlert
          class="mb-4"
          color="warning"
          variant="subtle"
          icon="i-lucide-user-check"
          title="Member-supplied update awaiting verification"
          description="Details on this record were overwritten from a membership form. Confirm against a physical record, then mark verified."
        />
        <div v-if="canUpdatePeople" class="mb-4">
          <UButton
            :loading="verifying"
            size="sm"
            label="Mark verified"
            @click="markVerified"
          />
        </div>
      </template>

      <div id="overview" class="scroll-mt-28">
        <h2 class="sr-only" tabindex="-1">Overview</h2>
        <!-- AFC-929 (approved mockup AFC-928 v3) + AFC-1015 layout: static
          left rail — profile hero with icon contact rows + static household
          panel; the right column scrolls with every other section.
          Deliberate deviations from the mockup: the status menu (Active /
          Under Discipline / Left / Deceased) is not built — the data model
          only carries active/archived, so the Archive/Restore toggle in the
          compact header stands; no address mini-map — there is no geodata on
          this surface (map pin deferred, as on the household page). -->
        <div class="grid gap-6 lg:grid-cols-[340px_minmax(0,1fr)]">
          <aside
            class="space-y-6 lg:sticky lg:top-20 lg:self-start"
            aria-label="Member summary"
          >
            <CollapsibleCard>
              <div class="flex items-start gap-3">
                <div class="relative shrink-0">
                  <PersonAvatar :name="displayName" :photo="photoUrl" size="md" />
                  <PermissionGate :collection="COLLECTIONS.people" action="update">
                    <input
                      ref="photoInput"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      class="hidden"
                      aria-label="Upload profile photo"
                      @change="uploadPhoto"
                    />
                    <button
                      type="button"
                      title="Change or upload photo"
                      aria-label="Change or upload photo"
                      class="absolute -bottom-1 -right-1 flex size-11 items-center justify-center rounded-full border-2 border-white bg-gray-900 text-white dark:border-gray-900"
                      @click="photoInput?.click()"
                    >
                      <UIcon name="i-lucide-camera" class="size-4" />
                    </button>
                  </PermissionGate>
                </div>
                <div class="min-w-0">
                  <h2 class="text-lg font-semibold leading-snug">{{ displayName }}</h2>
                  <p class="text-sm text-gray-500 capitalize dark:text-gray-400">
                    {{ person.membership_status.replace(/_/g, ' ') }} ·
                    {{ person.branch_name || 'No branch' }}
                  </p>
                  <div class="mt-1 flex flex-wrap items-center gap-1">
                    <UBadge
                      :color="person.status === 'active' ? 'success' : 'neutral'"
                      variant="subtle"
                    >
                      {{ person.status }}
                    </UBadge>
                    <UBadge
                      v-if="person.conference_status"
                      :color="
                        person.conference_status === 'present'
                          ? 'success'
                          : person.conference_status === 'absent'
                            ? 'neutral'
                            : 'warning'
                      "
                      variant="subtle"
                      :title="
                        person.conference_status_updated_at
                          ? `Teacher's Conference status updated ${person.conference_status_updated_at}`
                          : 'Teacher\'s Conference status'
                      "
                    >
                      Conference: {{ person.conference_status.replace(/_/g, ' ') }}
                    </UBadge>
                  </div>
                </div>
              </div>
              <ul
                class="mt-4 space-y-1 border-t border-gray-100 pt-2 text-sm dark:border-gray-800"
                aria-label="Contact details"
              >
                <li
                  class="flex min-h-11 items-start gap-3 rounded-md px-1 py-1.5"
                  title="Email"
                >
                  <UIcon
                    name="i-lucide-mail"
                    class="mt-0.5 size-5 shrink-0 text-gray-400"
                  />
                  <span class="min-w-0 break-all"
                    ><span class="sr-only">Email: </span>{{ person.email || '—' }}</span
                  >
                  <UBadge
                    v-if="person.email"
                    :color="person.email_verified_at ? 'success' : 'warning'"
                    variant="subtle"
                    size="xs"
                    :title="
                      person.email_verified_at
                        ? `Confirmed ${person.email_verified_at}`
                        : 'Never confirmed — suspected dead if old'
                    "
                  >
                    {{ person.email_verified_at ? 'confirmed' : 'unconfirmed' }}
                  </UBadge>
                  <UBadge
                    v-if="person.email_bounced"
                    color="error"
                    variant="subtle"
                    size="xs"
                    :title="`Bounced ${person.email_bounced_at ?? ''}${person.email_bounce_reason ? ` — ${person.email_bounce_reason}` : ''}. Email sending is stopped for this account.`"
                  >
                    bounced
                  </UBadge>
                </li>
                <li
                  class="flex min-h-11 items-start gap-3 rounded-md px-1 py-1.5"
                  title="Phone"
                >
                  <UIcon
                    name="i-lucide-phone"
                    class="mt-0.5 size-5 shrink-0 text-gray-400"
                  />
                  <span class="min-w-0"
                    ><span class="sr-only">Phone: </span
                    ><ContactLinks :phone="person.phone"
                  /></span>
                  <UBadge
                    v-if="person.phone"
                    :color="person.phone_verified_at ? 'success' : 'warning'"
                    variant="subtle"
                    size="xs"
                    :title="
                      person.phone_verified_at
                        ? `WhatsApp delivered ${person.phone_verified_at}`
                        : 'No delivery ever recorded — suspected dead if old'
                    "
                  >
                    {{ person.phone_verified_at ? 'reached' : 'unreached' }}
                  </UBadge>
                </li>
                <li
                  class="flex min-h-11 items-start gap-3 rounded-md px-1 py-1.5"
                  title="Address"
                >
                  <UIcon
                    name="i-lucide-map-pin"
                    class="mt-0.5 size-5 shrink-0 text-gray-400"
                  />
                  <span class="min-w-0 whitespace-pre-line"
                    ><span class="sr-only">Address: </span>{{ person.address || '—' }}
                    <span v-if="addressCoords && addressPinPlausible" class="mt-2 block">
                      <MiniMap
                        :lat="addressCoords.lat"
                        :lng="addressCoords.lng"
                        :label="person.address || 'Address'"
                      />
                    </span>
                    <a
                      v-if="addressMapsLink"
                      :href="addressMapsLink"
                      target="_blank"
                      rel="noopener"
                      class="mt-1 inline-flex items-center gap-1 text-xs text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                    >
                      <UIcon name="i-lucide-external-link" class="size-3" />
                      Open in Google Maps
                    </a>
                    <span
                      v-else-if="addressCoords"
                      class="mt-1 block text-xs text-amber-600 dark:text-amber-400"
                    >
                      Saved GPS pin looks wrong for this address — check it in Edit.
                    </span>
                    <PhoneLocationButton
                      v-if="canUpdatePeople"
                      class="mt-2"
                      kind="person"
                      :id="person.id"
                      :overwrite="true"
                      label="Set address location from my phone"
                      @saved="refresh()"
                  /></span>
                </li>
                <li
                  class="flex min-h-11 items-start gap-3 rounded-md px-1 py-1.5"
                  title="Membership date — the month membership started"
                >
                  <UIcon
                    name="i-lucide-id-card"
                    class="mt-0.5 size-5 shrink-0 text-gray-400"
                  />
                  <span class="min-w-0">
                    <span class="sr-only">Membership date: </span
                    >{{ formatMonthYear(person.member_since) }}
                    <span
                      v-if="tenureSince(person.member_since)"
                      class="block text-xs text-gray-500 dark:text-gray-400"
                    >
                      Membership started {{ formatMonthYear(person.member_since) }} ·
                      {{ tenureSince(person.member_since) }}
                    </span>
                  </span>
                </li>
                <li
                  v-if="showDob"
                  class="flex min-h-11 items-start gap-3 rounded-md px-1 py-1.5"
                  title="Birthday — day and month only, birth year withheld"
                >
                  <UIcon
                    name="i-lucide-cake"
                    class="mt-0.5 size-5 shrink-0 text-gray-400"
                  />
                  <span class="min-w-0">
                    <span class="sr-only">Birthday: </span
                    >{{ birthdayDayMonth(person.date_of_birth) }}
                    <span class="block text-xs text-gray-500 dark:text-gray-400">
                      Day + month only · birth year not shown on this surface
                    </span>
                  </span>
                </li>
                <li
                  v-if="showDob"
                  class="flex min-h-11 items-start gap-3 rounded-md px-1 py-1.5"
                  title="Age"
                >
                  <UIcon
                    name="i-lucide-circle-user-round"
                    class="mt-0.5 size-5 shrink-0 text-gray-400"
                  />
                  <span class="min-w-0 tabular-nums">
                    <span class="sr-only">Age: </span>{{ person.age ?? '—'
                    }}{{ person.age == null ? '' : ' years' }}
                    <span class="block text-xs text-gray-500 dark:text-gray-400">
                      Computed · shown separately from birthday
                    </span>
                  </span>
                </li>
                <li
                  class="flex min-h-11 items-start gap-3 rounded-md px-1 py-1.5"
                  title="Gender"
                >
                  <UIcon
                    name="i-lucide-user"
                    class="mt-0.5 size-5 shrink-0 text-gray-400"
                  />
                  <span class="min-w-0 capitalize"
                    ><span class="sr-only">Gender: </span>{{ person.gender }}</span
                  >
                </li>
              </ul>
              <div
                v-if="person.email_bounced"
                class="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
                role="status"
              >
                <p class="flex items-center gap-2 font-medium">
                  <UIcon name="i-lucide-shield-alert" class="size-4 shrink-0" />
                  Email bounced — sending is blocked
                </p>
                <p class="mt-1 break-words">
                  {{
                    person.email_bounce_reason || 'The mail server rejected this address.'
                  }}
                </p>
                <p class="mt-1 text-xs opacity-80">
                  <span v-if="person.email_bounce_code">
                    SMTP {{ person.email_bounce_code }} ·
                  </span>
                  <span v-if="person.email_bounced_at">
                    {{ formatCommsDate(person.email_bounced_at || '') }} ·
                  </span>
                  Change the email address above to clear this block.
                </p>
              </div>
              <div
                v-if="person.safeguarding_flag"
                class="mt-4 flex items-center gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"
              >
                <UIcon name="i-lucide-shield-alert" class="size-4" />
                Safeguarding flag is set
              </div>
            </CollapsibleCard>

            <CollapsibleCard>
              <template #header>
                <div>
                  <h2 class="text-base font-semibold" tabindex="-1">
                    Telegram pastor report
                  </h2>
                  <p class="text-xs text-gray-500 dark:text-gray-400">
                    Branch, zone or area scoped
                  </p>
                </div>
              </template>
              <div class="space-y-2 text-sm">
                <p class="text-xs text-gray-500 dark:text-gray-400">
                  Ask the person to send <code>/start</code> to the church Telegram bot,
                  then paste their numeric chat ID here. Choose what report they receive:
                  staff/leadership only, youth-only for youth officers, explicit full
                  opt-in, or none.
                </p>
                <UFormField v-if="canUpdatePeople" label="Telegram chat ID">
                  <UInput
                    v-model="telegramChatId"
                    placeholder="e.g. 123456789 or -1001234567890"
                    class="w-full"
                    inputmode="numeric"
                  />
                </UFormField>
                <UFormField v-if="canUpdatePeople" label="Telegram report mode">
                  <USelect
                    v-model="telegramReportMode"
                    :items="telegramModeOptions"
                    class="w-full"
                  />
                </UFormField>
                <p v-else class="text-gray-600 dark:text-gray-300">
                  {{ person.telegram_chat_id || 'Not set' }} · mode:
                  {{ String(person.telegram_report_mode || 'staff').replace(/_/g, ' ') }}
                </p>
                <p v-if="telegramError" class="text-xs text-red-600">
                  {{ telegramError }}
                </p>
                <UButton
                  v-if="canUpdatePeople"
                  size="xs"
                  icon="i-lucide-save"
                  label="Save Telegram settings"
                  :loading="savingTelegram"
                  @click="saveTelegramChatId"
                />
              </div>
            </CollapsibleCard>

            <CollapsibleCard v-if="canSendPasswordLink && canUpdatePeople">
              <template #header>
                <div>
                  <h2 class="text-base font-semibold" tabindex="-1">
                    Portal login &amp; password
                  </h2>
                  <p class="text-xs text-gray-500 dark:text-gray-400">
                    Send a secure set-password link
                  </p>
                </div>
              </template>
              <div class="space-y-2 text-sm">
                <p class="text-xs text-gray-500 dark:text-gray-400">
                  Send a one-time link to
                  <span class="font-medium">{{ person.email || 'the person email' }}</span
                  >. If this record has no portal login yet, one is created first so
                  existing members and workers can set their own password and update their
                  details.
                </p>
                <p
                  v-if="passwordLinkMessage"
                  class="text-xs text-green-700 dark:text-green-300"
                >
                  {{ passwordLinkMessage }}
                </p>
                <p v-if="passwordLinkError" class="text-xs text-red-600">
                  {{ passwordLinkError }}
                </p>
                <UButton
                  size="xs"
                  icon="i-lucide-key-round"
                  label="Send set-password link"
                  :loading="sendingPasswordLink"
                  :disabled="!person.email"
                  @click="sendPasswordLink()"
                />
              </div>
            </CollapsibleCard>

            <CollapsibleCard v-if="person.household">
              <template #header>
                <div>
                  <h2 class="text-base font-semibold" tabindex="-1">Household</h2>
                  <p class="text-xs text-gray-500 dark:text-gray-400">
                    Static · limited info
                  </p>
                </div>
              </template>
              <div v-if="householdPreview" class="text-sm">
                <div class="flex items-center gap-3">
                  <span
                    class="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary-100 text-base font-semibold text-primary-700 dark:bg-primary-950 dark:text-primary-300"
                    aria-hidden="true"
                  >
                    {{
                      initialsFor(householdPreview.name || person.household_name).slice(
                        0,
                        1,
                      )
                    }}
                  </span>
                  <div class="min-w-0">
                    <p class="truncate font-medium">
                      {{
                        householdPreview.name ||
                        person.household_name ||
                        'Unnamed household'
                      }}
                    </p>
                    <p class="text-xs text-gray-500 dark:text-gray-400">
                      {{ householdPreview.member_count }} member{{
                        householdPreview.member_count === 1 ? '' : 's'
                      }}
                    </p>
                  </div>
                </div>
                <dl class="mt-3 space-y-3">
                  <div class="flex justify-between gap-4">
                    <dt class="text-gray-500 dark:text-gray-400">Head</dt>
                    <dd class="text-right">
                      {{ householdPreview.head_name || 'Not set' }}
                    </dd>
                  </div>
                  <div class="flex justify-between gap-4">
                    <dt class="text-gray-500 dark:text-gray-400">Phone</dt>
                    <dd>{{ householdPreview.phone || '—' }}</dd>
                  </div>
                </dl>
                <ul
                  class="mt-3 grid grid-cols-2 gap-2 border-t border-gray-100 pt-3 text-center sm:grid-cols-4 dark:border-gray-800"
                  aria-label="Household members and family roles"
                >
                  <li
                    v-for="member in householdPreview.members"
                    :key="member.id"
                    class="flex min-h-11 flex-col items-center gap-1"
                  >
                    <img
                      v-if="member.has_photo"
                      :src="`/api/people/${member.id}/photo`"
                      :alt="`${memberFirstName(member)} photo`"
                      class="size-10 shrink-0 rounded-full border border-gray-100 object-cover dark:border-gray-800"
                      loading="lazy"
                    />
                    <span
                      v-else
                      class="flex size-10 items-center justify-center rounded-full border border-gray-100 bg-primary-100 text-sm font-bold text-primary-700 dark:border-gray-800 dark:bg-primary-950 dark:text-primary-300"
                      aria-hidden="true"
                    >
                      {{ initialsFor(member.display_name).slice(0, 1) }}
                    </span>
                    <span class="text-xs font-semibold leading-tight"
                      >{{ memberFirstName(member)
                      }}<span v-if="member.is_minor" class="font-normal text-gray-500">
                        · minor</span
                      ></span
                    >
                    <span
                      class="text-[11px] leading-tight text-gray-500 capitalize dark:text-gray-400"
                      >{{ householdRoleLabel(member) }}</span
                    >
                  </li>
                </ul>
                <p class="mt-3 text-xs text-gray-500 dark:text-gray-400">
                  Full roster lives on the
                  <NuxtLink
                    :to="`/households/${person.household}`"
                    class="text-primary-600 hover:underline dark:text-primary-400"
                    >household page</NuxtLink
                  >
                  (data minimisation).
                </p>
              </div>
              <p v-else class="text-sm">
                <NuxtLink
                  :to="`/households/${person.household}`"
                  class="text-primary-600 hover:underline dark:text-primary-400"
                >
                  {{ person.household_name || 'Open household' }}
                </NuxtLink>
              </p>
              <div
                v-if="(person.household_links ?? []).length > 0"
                class="mt-3 border-t border-gray-100 pt-3 dark:border-gray-800"
              >
                <p
                  class="text-xs font-medium uppercase tracking-wide text-gray-500 dark:text-gray-400"
                >
                  Also linked to
                </p>
                <ul class="mt-1.5 space-y-1 text-sm">
                  <li
                    v-for="link in person.household_links ?? []"
                    :key="`link-${link.id}`"
                  >
                    <NuxtLink
                      :to="`/households/${link.id}`"
                      class="font-medium text-primary-600 hover:underline dark:text-primary-400"
                    >
                      {{ link.name || 'Household' }}
                    </NuxtLink>
                    <span class="text-xs capitalize text-gray-500 dark:text-gray-400">
                      as {{ link.role.replace(/_/g, ' ') }}
                    </span>
                  </li>
                </ul>
                <p class="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
                  A head or spouse may also remain a child or relative of another
                  household.
                </p>
              </div>
            </CollapsibleCard>
          </aside>

          <div class="min-w-0 space-y-6">
            <!-- AFC-1015 compact header: name + meta + actions, no banner image. -->
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="min-w-0">
                <h1 class="text-xl font-semibold leading-tight">{{ displayName }}</h1>
                <p
                  class="mt-0.5 flex flex-wrap items-center gap-2 text-sm text-gray-500 capitalize dark:text-gray-400"
                >
                  {{ person.membership_status.replace(/_/g, ' ') }} ·
                  {{ person.branch_name || 'No branch' }} ·
                  <UBadge :color="personStatusColor" variant="subtle" size="xs">
                    {{ person.status }}
                  </UBadge>
                </p>
              </div>
              <PermissionGate :collection="COLLECTIONS.people" action="update">
                <div class="flex shrink-0 gap-2">
                  <USelect
                    :model-value="person.life_status ?? 'active'"
                    :items="lifeStatusOptions"
                    :loading="savingLifeStatus"
                    class="w-36"
                    aria-label="Life status"
                    @update:model-value="(value: string) => setLifeStatus(value)"
                  />
                  <USelect
                    :model-value="person.status"
                    :items="personStatusOptions"
                    :loading="savingStatus"
                    class="w-40"
                    aria-label="Person status"
                    @update:model-value="(value: string) => setPersonStatus(value)"
                  />
                  <UButton
                    label="Edit person"
                    icon="i-lucide-pencil"
                    @click="showEdit = true"
                  />
                  <UButton
                    v-if="person.status === 'active'"
                    color="neutral"
                    variant="ghost"
                    label="Merge…"
                    icon="i-lucide-combine"
                    @click="openMerge()"
                  />
                </div>
              </PermissionGate>
            </div>
            <UAlert
              v-if="actionNotice"
              color="success"
              variant="subtle"
              :description="actionNotice"
            />

            <section id="profile-details" class="scroll-mt-28">
              <CollapsibleCard :empty="profileRows.length === 0">
                <template #header>
                  <div class="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 class="text-base font-semibold">Membership profile</h2>
                      <p class="text-xs text-gray-500 dark:text-gray-400">
                        Details collected on the membership form.
                      </p>
                    </div>
                    <UButton
                      v-if="canUpdatePeople && person.person_type === 'visitor'"
                      size="sm"
                      color="neutral"
                      variant="outline"
                      label="Convert to member"
                      :loading="convertingVisitor"
                      @click="convertVisitor()"
                    />
                  </div>
                </template>
                <UAlert
                  v-if="convertError"
                  class="mb-3"
                  color="error"
                  variant="subtle"
                  :description="convertError"
                />
                <p v-if="profileRows.length === 0" class="text-sm text-gray-500">
                  No additional profile details recorded yet.
                </p>
                <dl v-else class="grid gap-3 sm:grid-cols-2">
                  <div
                    v-for="entry in profileRows"
                    :key="entry.label"
                    class="rounded-lg border border-gray-100 p-3 dark:border-gray-800"
                  >
                    <dt class="text-xs font-medium uppercase tracking-wide text-gray-500">
                      {{ entry.label }}
                    </dt>
                    <dd class="mt-1 text-sm whitespace-pre-line">{{ entry.value }}</dd>
                  </div>
                </dl>
              </CollapsibleCard>
            </section>

            <section id="tags" class="scroll-mt-28">
              <CollapsibleCard :empty="(person.tags ?? []).length === 0">
                <template #header>
                  <div>
                    <h2 class="text-base font-semibold">Tags</h2>
                    <p class="text-xs text-gray-500 dark:text-gray-400">
                      Free-text triage labels shared across the portal.
                    </p>
                  </div>
                </template>
                <UAlert
                  v-if="tagError"
                  class="mb-3"
                  color="error"
                  variant="subtle"
                  :description="tagError"
                />
                <div v-if="(person.tags ?? []).length > 0" class="flex flex-wrap gap-2">
                  <UBadge
                    v-for="tag in person.tags ?? []"
                    :key="tag"
                    color="neutral"
                    variant="subtle"
                    size="lg"
                  >
                    {{ tag }}
                    <UButton
                      v-if="canUpdatePeople"
                      color="neutral"
                      variant="ghost"
                      size="xs"
                      icon="i-lucide-x"
                      :aria-label="`Remove tag ${tag}`"
                      :loading="tagBusy"
                      @click="removeTag(tag)"
                    />
                  </UBadge>
                </div>
                <p v-else class="text-sm text-gray-500">No tags yet.</p>
                <div v-if="canUpdatePeople" class="mt-3 flex gap-2">
                  <UInput
                    v-model="tagInput"
                    class="max-w-xs flex-1"
                    placeholder="usher, choir…"
                    list="person-tag-suggestions"
                    aria-label="New tag"
                    @keyup.enter="addTag"
                  />
                  <datalist id="person-tag-suggestions">
                    <option v-for="name in tagSuggestions" :key="name" :value="name" />
                  </datalist>
                  <UButton
                    label="Add tag"
                    :loading="tagBusy"
                    :disabled="!tagInput.trim()"
                    @click="addTag"
                  />
                </div>
              </CollapsibleCard>
            </section>

            <section class="scroll-mt-28">
              <CollapsibleCard :empty="false">
                <template #header>
                  <h2 class="text-base font-semibold">
                    Spiritual history &amp; music profile
                  </h2>
                </template>
                <div class="grid gap-3 text-sm sm:grid-cols-2">
                  <div>
                    <p class="text-xs uppercase tracking-wide text-gray-500">Salvation</p>
                    <p class="text-gray-700 dark:text-gray-300">
                      {{ person.salvation_when || '—' }}
                    </p>
                  </div>
                  <div>
                    <p class="text-xs uppercase tracking-wide text-gray-500">
                      Sanctification
                    </p>
                    <p class="text-gray-700 dark:text-gray-300">
                      {{ person.sanctification_when || '—' }}
                    </p>
                  </div>
                  <div>
                    <p class="text-xs uppercase tracking-wide text-gray-500">
                      Baptism of the Holy Ghost
                    </p>
                    <p class="text-gray-700 dark:text-gray-300">
                      {{ person.holy_ghost_baptism_when || '—' }}
                    </p>
                  </div>
                  <div>
                    <p class="text-xs uppercase tracking-wide text-gray-500">
                      Water baptism
                    </p>
                    <p class="text-gray-700 dark:text-gray-300">
                      {{ person.water_baptism_when || person.water_baptism_date || '—'
                      }}<span v-if="person.water_baptism_note">
                        · {{ person.water_baptism_note }}</span
                      >
                    </p>
                  </div>
                  <div v-if="person.christian_experience" class="sm:col-span-2">
                    <p class="text-xs uppercase tracking-wide text-gray-500">
                      Other Christian experiences
                    </p>
                    <p class="whitespace-pre-line text-gray-700 dark:text-gray-300">
                      {{ person.christian_experience }}
                    </p>
                  </div>
                  <div v-if="isChorister" class="sm:col-span-2">
                    <p class="text-xs uppercase tracking-wide text-gray-500">
                      Music profile (Chorister)
                    </p>
                    <div v-if="musicProfile.length > 0" class="mt-1 flex flex-wrap gap-2">
                      <UBadge
                        v-for="entry in musicProfile"
                        :key="entry.label"
                        variant="subtle"
                        >{{ entry.label }}: {{ entry.value }}</UBadge
                      >
                    </div>
                    <p v-else class="text-gray-500">
                      No music certificates recorded yet.
                    </p>
                  </div>
                </div>
              </CollapsibleCard>
            </section>

            <section id="worker-departments" class="scroll-mt-28">
              <CollapsibleCard
                :empty="workerDepartments.length === 0 && workerRoleEditing === null"
              >
                <template #header>
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h2 class="text-base font-semibold">Worker departments</h2>
                      <p class="text-xs text-gray-500 dark:text-gray-400">
                        Church register offices with appointment year. Admins can add,
                        change the year, or remove an office.
                      </p>
                    </div>
                    <div class="flex items-center gap-2">
                      <span
                        class="flex flex-wrap items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400"
                      >
                        {{ workerDepartments.length }} office{{
                          workerDepartments.length === 1 ? '' : 's'
                        }}
                        <UBadge
                          v-if="isAvsMember"
                          color="info"
                          variant="subtle"
                          size="xs"
                        >
                          AVS member
                        </UBadge>
                        <UBadge
                          v-if="workerRolesMissingYear.length > 0"
                          color="warning"
                          variant="subtle"
                          size="xs"
                        >
                          {{ workerRolesMissingYear.length }} missing year
                        </UBadge>
                      </span>
                      <UButton
                        v-if="canUpdatePeople && workerRoleEditing === null"
                        size="xs"
                        variant="outline"
                        icon="i-lucide-plus"
                        label="Add office"
                        :disabled="workerRoleSaving"
                        @click="startAddWorkerRole"
                      />
                    </div>
                  </div>
                </template>
                <UAlert
                  v-if="workerRoleError"
                  class="mb-3"
                  color="error"
                  variant="subtle"
                  :description="workerRoleError"
                />
                <div
                  v-if="workerRoleEditing !== null"
                  class="mb-3 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
                >
                  <div class="grid gap-3 sm:grid-cols-2">
                    <UFormField label="Worker office" required>
                      <USelect
                        v-model="workerRoleForm.role"
                        :items="workerRoleOptions"
                        placeholder="Choose office"
                        class="w-full"
                      />
                    </UFormField>
                    <UFormField
                      label="Year appointed"
                      hint="Optional. Leave blank if the year is not recorded."
                    >
                      <UInput
                        v-model="workerRoleForm.year"
                        type="number"
                        min="1900"
                        :max="currentYear + 1"
                        placeholder="e.g. 2019"
                        class="w-full"
                      />
                    </UFormField>
                  </div>
                  <div class="mt-3 flex justify-end gap-2">
                    <UButton
                      color="neutral"
                      variant="ghost"
                      label="Cancel"
                      :disabled="workerRoleSaving"
                      @click="cancelWorkerRoleEdit"
                    />
                    <UButton
                      :label="workerRoleEditing === 'new' ? 'Add office' : 'Save office'"
                      :loading="workerRoleSaving"
                      @click="saveWorkerRole"
                    />
                  </div>
                </div>
                <EmptyState
                  v-if="workerDepartments.length === 0"
                  title="No register offices recorded"
                  description="Stamped from the church register when a worker claim is approved, or added by an admin here."
                />
                <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                  <li
                    v-for="(office, index) in workerDepartments"
                    :key="`${office.role}-${office.year ?? 'none'}-${index}`"
                    class="flex flex-wrap items-center justify-between gap-3 py-2"
                  >
                    <span class="text-sm font-medium text-gray-900 dark:text-white">
                      {{ office.role }}
                    </span>
                    <span class="flex items-center gap-2">
                      <UBadge
                        v-if="office.year == null"
                        color="warning"
                        variant="subtle"
                        size="xs"
                      >
                        Year missing
                      </UBadge>
                      <span v-else class="text-xs text-gray-500 dark:text-gray-400">
                        appointed {{ office.year }}
                      </span>
                      <template v-if="canUpdatePeople">
                        <UButton
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          icon="i-lucide-pencil"
                          :aria-label="`Edit ${office.role}`"
                          :disabled="workerRoleSaving"
                          @click="startEditWorkerRole(index)"
                        />
                        <UButton
                          size="xs"
                          color="error"
                          variant="ghost"
                          icon="i-lucide-trash-2"
                          :aria-label="`Remove ${office.role}`"
                          :disabled="workerRoleSaving"
                          @click="removeWorkerRole(index)"
                        />
                      </template>
                    </span>
                  </li>
                </ul>
              </CollapsibleCard>
            </section>

            <section v-if="canAttendance" id="attendance" class="scroll-mt-28">
              <CollapsibleCard :empty="attendanceItems.length === 0">
                <template #header>
                  <div class="flex items-center justify-between gap-2">
                    <div>
                      <h2 class="text-base font-semibold" tabindex="-1">Attendance</h2>
                      <p class="text-xs text-gray-500 dark:text-gray-400">
                        {{ attendanceItems.length }} sessions
                      </p>
                    </div>
                    <UButton
                      :label="attendanceExpanded ? 'Collapse' : 'Enlarge'"
                      :icon="
                        attendanceExpanded ? 'i-lucide-minimize-2' : 'i-lucide-maximize-2'
                      "
                      color="neutral"
                      variant="outline"
                      class="min-h-11 rounded-full"
                      :aria-expanded="attendanceExpanded"
                      aria-controls="person-attendance-chart"
                      @click="attendanceExpanded = !attendanceExpanded"
                    />
                  </div>
                </template>
                <PersonAttendanceChart
                  :person-id="id"
                  :expanded="attendanceExpanded"
                  class="mb-4"
                />
                <ActivityList
                  :items="attendanceItems"
                  empty-title="No attendance recorded"
                  empty-description="Named check-ins for this person will appear here."
                />
              </CollapsibleCard>
            </section>

            <CollapsibleCard>
              <template #header>
                <h2 class="text-base font-semibold" tabindex="-1">
                  Household and consent
                </h2>
              </template>
              <dl class="space-y-3 text-sm">
                <div class="flex justify-between gap-4">
                  <dt class="text-gray-500 dark:text-gray-400">Guardian</dt>
                  <dd class="text-right">
                    <NuxtLink
                      v-if="guardianProfile"
                      :to="`/people/${guardianProfile.id}`"
                      class="text-primary-600 hover:underline dark:text-primary-400"
                    >
                      {{ guardianDisplayName }}
                    </NuxtLink>
                    <span v-else>{{ person.guardian || '—' }}</span>
                  </dd>
                </div>
                <div v-if="person.guardian && !person.household">
                  <UAlert
                    v-if="householdActionError"
                    color="error"
                    variant="subtle"
                    :description="householdActionError"
                  />
                  <UButton
                    v-if="canCreateHousehold"
                    size="xs"
                    variant="outline"
                    icon="i-lucide-house-plus"
                    :loading="creatingHousehold"
                    @click="createHouseholdFromGuardian()"
                  >
                    Create household with guardian
                  </UButton>
                </div>
                <div class="flex justify-between gap-4">
                  <dt class="text-gray-500 dark:text-gray-400">Data consent</dt>
                  <dd>{{ person.consent_data ? 'Yes' : 'No' }}</dd>
                </div>
                <div class="flex justify-between gap-4">
                  <dt class="text-gray-500 dark:text-gray-400">Media consent</dt>
                  <dd>{{ person.consent_media ? 'Yes' : 'No' }}</dd>
                </div>
              </dl>
              <div
                v-if="person.notes"
                class="mt-4 border-t border-gray-100 pt-4 text-sm dark:border-gray-800"
              >
                <p class="text-gray-500 dark:text-gray-400">Notes</p>
                <p class="mt-1 whitespace-pre-line">{{ person.notes }}</p>
              </div>
            </CollapsibleCard>

            <section v-if="canRegistrations" id="registrations" class="scroll-mt-28">
              <CollapsibleCard :empty="eventItems.length === 0">
                <template #header>
                  <div class="flex items-center justify-between">
                    <h2 class="text-base font-semibold" tabindex="-1">Registrations</h2>
                    <span class="text-xs text-gray-500 dark:text-gray-400">
                      {{ eventItems.length }} registrations
                    </span>
                  </div>
                </template>
                <ActivityList
                  :items="eventItems"
                  empty-title="No event registrations"
                  empty-description="Registrations and attendance for events will appear here."
                />
              </CollapsibleCard>
            </section>

            <section v-if="canFollowUps" id="follow-ups" class="scroll-mt-28">
              <CollapsibleCard :empty="visitorItems.length === 0">
                <template #header>
                  <div class="flex items-center justify-between">
                    <h2 class="text-base font-semibold" tabindex="-1">Follow-ups</h2>
                    <span class="text-xs text-gray-500 dark:text-gray-400">
                      {{ visitorItems.length }} visits
                    </span>
                  </div>
                </template>
                <ActivityList
                  :items="visitorItems"
                  empty-title="No newcomer journey"
                  empty-description="Visitor intake, follow-up and connection steps will appear here."
                />
              </CollapsibleCard>
            </section>

            <section v-if="canWelfare" id="welfare-with-scope" class="scroll-mt-28">
              <CollapsibleCard :empty="welfareItems.length === 0">
                <template #header>
                  <div class="flex items-center justify-between">
                    <h2 class="text-base font-semibold" tabindex="-1">Welfare</h2>
                    <span class="text-xs text-gray-500 dark:text-gray-400">
                      {{ welfareItems.length }} cases
                    </span>
                  </div>
                </template>
                <ActivityList
                  :items="welfareItems"
                  empty-title="No welfare involvement"
                  empty-description="Cases linked to this person will appear here for permitted staff."
                />
              </CollapsibleCard>
            </section>

            <section
              v-if="
                canLeadership ||
                leadershipRoles.length > 0 ||
                person.departments.length > 0
              "
              id="leadership"
              class="scroll-mt-28"
            >
              <CollapsibleCard
                :empty="leadershipRoles.length === 0 && person.departments.length === 0"
              >
                <template #header>
                  <div class="flex items-center justify-between">
                    <h2 class="text-base font-semibold" tabindex="-1">Leadership</h2>
                    <span class="text-xs text-gray-500 dark:text-gray-400">
                      {{ leadershipRoleCount }} role{{
                        leadershipRoleCount === 1 ? '' : 's'
                      }}
                    </span>
                  </div>
                </template>
                <EmptyState
                  v-if="leadershipRoles.length === 0 && person.departments.length === 0"
                  title="No leadership roles recorded"
                  description="Branch, zone, area, Bible Study Centre, conference centre and department roles for this person will appear here."
                />
                <div v-else class="space-y-4">
                  <div v-if="leadershipRoles.length > 0">
                    <p
                      class="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500"
                    >
                      Church leadership
                    </p>
                    <ul class="divide-y divide-gray-100 dark:divide-gray-800">
                      <li
                        v-for="role in leadershipRoles"
                        :key="role.key"
                        class="flex flex-wrap items-center justify-between gap-2 py-2"
                      >
                        <NuxtLink
                          :to="role.href"
                          class="text-sm font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                        >
                          {{ role.label }}
                        </NuxtLink>
                        <span
                          class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400"
                        >
                          {{ role.scope_name }}
                          <UBadge
                            v-if="role.acting"
                            color="warning"
                            variant="subtle"
                            size="xs"
                          >
                            Acting
                          </UBadge>
                        </span>
                      </li>
                    </ul>
                  </div>
                  <div v-if="person.departments.length > 0">
                    <p
                      class="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500"
                    >
                      Department roles
                    </p>
                    <div
                      class="grid grid-cols-[1fr_auto_auto] gap-3 border-b border-gray-100 px-0 py-1 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:border-gray-800"
                    >
                      <span>Department</span>
                      <span>Role</span>
                      <span>Level</span>
                    </div>
                    <ul class="divide-y divide-gray-100 dark:divide-gray-800">
                      <li
                        v-for="group in groupedDepartments"
                        :key="group.key"
                        class="grid grid-cols-[1fr_auto_auto] items-center gap-3 py-2"
                        :title="group.scopeTitle"
                      >
                        <NuxtLink
                          :to="`/departments/${group.id}`"
                          class="text-sm font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                        >
                          {{ group.name }}
                        </NuxtLink>
                        <span class="text-xs capitalize text-gray-500 dark:text-gray-400">
                          {{ group.roleLabel }}
                        </span>
                        <span class="text-xs text-gray-500 dark:text-gray-400">
                          {{ group.levelLabel }}
                        </span>
                      </li>
                    </ul>
                  </div>
                </div>
              </CollapsibleCard>
            </section>

            <section
              v-if="person.sundaySchoolAttendance"
              id="sunday-school-attendance"
              class="scroll-mt-28"
            >
              <CollapsibleCard :empty="person.sundaySchoolAttendance.recent.length === 0">
                <template #header>
                  <div class="flex items-center justify-between">
                    <h2 class="text-base font-semibold" tabindex="-1">
                      Sunday School attendance
                    </h2>
                    <span class="text-xs text-gray-500 dark:text-gray-400">
                      {{ person.sundaySchoolAttendance.presentCount }} present ·
                      {{ person.sundaySchoolAttendance.markedCount }} marked
                    </span>
                  </div>
                </template>
                <EmptyState
                  v-if="person.sundaySchoolAttendance.recent.length === 0"
                  title="No Sunday School attendance yet"
                  description="Present marks from weekly class registers will appear here."
                />
                <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                  <li
                    v-for="(item, index) in person.sundaySchoolAttendance.recent"
                    :key="index"
                    class="flex items-center justify-between gap-3 py-2 text-sm"
                  >
                    <span class="font-medium">
                      {{ new Date(`${item.date}T00:00:00`).toLocaleDateString() }}
                    </span>
                    <span class="text-gray-500 dark:text-gray-400">
                      {{ item.className || 'Sunday School' }}
                      <span v-if="item.teacherName"> · {{ item.teacherName }}</span>
                    </span>
                    <UBadge color="success" variant="subtle" size="xs">Present</UBadge>
                  </li>
                </ul>
              </CollapsibleCard>
            </section>

            <section v-if="canComms" id="communications" class="scroll-mt-28">
              <CollapsibleCard :empty="personComms.length === 0">
                <template #header>
                  <div class="flex items-center justify-between">
                    <h2 class="text-base font-semibold" tabindex="-1">Communications</h2>
                    <span class="text-xs text-gray-500 dark:text-gray-400">
                      {{ personComms.length }} message{{
                        personComms.length === 1 ? '' : 's'
                      }}
                    </span>
                  </div>
                </template>
                <EmptyState
                  v-if="personComms.length === 0"
                  title="No messages recorded"
                  description="Emails, SMS and WhatsApp sent to this person will appear here."
                />
                <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                  <li
                    v-for="row in personComms"
                    :key="row.id"
                    class="flex items-center justify-between gap-3 py-2"
                  >
                    <div class="min-w-0">
                      <p class="truncate text-sm font-medium capitalize">
                        {{ row.channel }} · {{ row.source_kind.replace(/_/g, ' ') }}
                      </p>
                      <p class="text-xs text-gray-500 dark:text-gray-400">
                        {{ row.status
                        }}{{ row.sent_at ? ` · ${formatCommsDate(row.sent_at)}` : '' }}
                      </p>
                    </div>
                    <NuxtLink
                      v-if="row.id"
                      :to="`/communications/history?search=${encodeURIComponent(row.id.slice(0, 8))}`"
                      class="text-xs text-primary-600 hover:underline"
                    >
                      View
                    </NuxtLink>
                  </li>
                </ul>
              </CollapsibleCard>
            </section>

            <section id="timeline" class="scroll-mt-28">
              <CollapsibleCard :empty="filteredTimeline.length === 0">
                <template #header>
                  <div class="flex flex-wrap items-center justify-between gap-2">
                    <h2 class="text-base font-semibold" tabindex="-1">Full timeline</h2>
                    <span class="text-xs text-gray-500 dark:text-gray-400">
                      {{ filteredTimeline.length }} of {{ person.timeline.length }} events
                    </span>
                  </div>
                  <div
                    class="mt-3 flex flex-wrap gap-1"
                    role="group"
                    aria-label="Filter timeline"
                  >
                    <UButton
                      v-for="filter in timelineFilters"
                      :key="filter.id"
                      size="xs"
                      :color="timelineFilter === filter.id ? 'primary' : 'neutral'"
                      :variant="timelineFilter === filter.id ? 'solid' : 'ghost'"
                      :label="filter.label"
                      :aria-pressed="timelineFilter === filter.id"
                      @click="timelineFilter = filter.id"
                    />
                  </div>
                </template>
                <ActivityList
                  :items="filteredTimeline"
                  empty-title="No activity yet"
                  empty-description="Attendance, event registrations, visitor follow-ups and welfare cases will appear here."
                />
              </CollapsibleCard>
            </section>
          </div>
        </div>
      </div>

      <PeopleFormModal
        v-model:open="showEdit"
        :person="person"
        :branches="branches.data.value ?? []"
        :show-dob="showDob"
        @saved="refresh()"
      />

      <UModal
        :dismissible="false"
        v-model:open="showMerge"
        title="Merge a duplicate into here"
        description="This record survives. The duplicate's registrations, guardian links and household head move here, then the duplicate is archived — never deleted."
      >
        <template #body>
          <div class="space-y-4">
            <UAlert
              v-if="mergeError"
              color="error"
              variant="subtle"
              :description="mergeError"
            />
            <UFormField
              label="Duplicate record"
              hint="Search by name, then pick the record that should disappear."
            >
              <UInput
                v-model="mergeSearch"
                placeholder="Type at least 2 letters…"
                class="w-full"
              />
            </UFormField>
            <p v-if="mergeSearching" class="text-xs text-gray-500">Searching…</p>
            <div v-else-if="mergeCandidates.length > 0" class="space-y-1">
              <UButton
                v-for="candidate in mergeCandidates"
                :key="candidate.id"
                size="sm"
                :color="mergeLoserId === candidate.id ? 'primary' : 'neutral'"
                :variant="mergeLoserId === candidate.id ? 'solid' : 'outline'"
                :label="mergeCandidateName(candidate)"
                class="mr-1"
                @click="mergeLoserId = candidate.id"
              />
            </div>
            <p v-else-if="mergeSearch.trim().length >= 2" class="text-xs text-gray-500">
              No matching records.
            </p>
            <UFormField
              v-if="mergeLoserId"
              label="Type MERGE to confirm"
              hint="The duplicate is archived after its links move here."
            >
              <UInput v-model="mergeConfirmName" placeholder="MERGE" class="w-full" />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showMerge = false"
            />
            <UButton
              label="Merge duplicate"
              icon="i-lucide-combine"
              :loading="merging"
              :disabled="!mergeLoserId"
              @click="submitMerge()"
            />
          </div>
        </template>
      </UModal>
    </template>
  </div>
</template>
