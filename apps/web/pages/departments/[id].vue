<script setup lang="ts">
import {
  COLLECTIONS,
  GROUP_ANNOUNCEMENT_TEMPLATES,
  groupAnnouncementTemplate,
  renderGroupAnnouncement,
  renderMarkdownSafe,
  toProperName,
} from '@afc/shared'
import type { DepartmentDetail, Paginated, PersonRow } from '~/types/portal'

definePageMeta({ middleware: 'staff' })

const route = useRoute()
const api = useApi()
const permissions = usePermissions()
const auth = useAuth()
const { confirm: confirmAction } = useConfirmDialog()
const departmentId = String(route.params.id)
const positionalDepartmentModules = computed<string[] | null>(() => {
  if (!permissions.positionalOnly.value) return null
  const assigned = permissions.departmentModules.value[departmentId] ?? []
  if (!permissions.pastoralDepartmentView.value) return assigned
  return [...new Set([...assigned, 'overview', 'members'])]
})
function positionalModuleEnabled(moduleKey: string): boolean {
  return (
    positionalDepartmentModules.value === null ||
    positionalDepartmentModules.value.includes(moduleKey)
  )
}
interface PositionRoleOption {
  key: string
  label: string
  description?: string
  custom?: boolean
}
const { data: positionRoleData } = await useAsyncData(
  `department-position-roles-${departmentId}`,
  () =>
    api
      .get<{ data: { department: PositionRoleOption[]; group: PositionRoleOption[] } }>(
        '/api/departments/role-options',
      )
      .catch(() => ({
        data: {
          department: [] as PositionRoleOption[],
          group: [] as PositionRoleOption[],
        },
      })),
)
const showLink = ref(false)
const actionError = ref('')
const saving = ref(false)

const {
  data: department,
  pending,
  error,
  refresh,
} = await useAsyncData(`department-${departmentId}`, () =>
  api.get<DepartmentDetail>(`/api/departments/${departmentId}`),
)

interface DepartmentGuide {
  id: string
  department: string
  title: string
  body: string
  sort_order: number
  created_at: string
  updated_at: string
}

const {
  data: guidesResponse,
  pending: guidesPending,
  error: guidesError,
  refresh: refreshGuides,
} = await useAsyncData(`department-guides-${departmentId}`, () =>
  positionalModuleEnabled('guides')
    ? api.get<{ data: DepartmentGuide[] }>(`/api/departments/${departmentId}/guides`)
    : Promise.resolve({ data: [] as DepartmentGuide[] }),
)

const guides = computed(() => guidesResponse.value?.data ?? [])

/* Rich group/department workspace tabs: Overview, Members, Celebrations,
 * Announcements, Purse, Guides. Guide reads stay open to every department
 * reader; edits remain gated by the API and the same client-side mirror. */
const allDetailTabs = [
  {
    label: 'Overview',
    icon: 'i-lucide-layout-dashboard',
    slot: 'overview' as const,
    value: 'overview',
  },
  {
    label: 'Members',
    icon: 'i-lucide-users',
    slot: 'members' as const,
    value: 'members',
  },
  {
    label: 'Celebrations',
    icon: 'i-lucide-party-popper',
    slot: 'celebrations' as const,
    value: 'celebrations',
  },
  {
    label: 'Announcements',
    icon: 'i-lucide-megaphone',
    slot: 'announcements' as const,
    value: 'announcements',
  },
  { label: 'Purse', icon: 'i-lucide-wallet', slot: 'purse' as const, value: 'purse' },
  {
    label: 'Guides',
    icon: 'i-lucide-book-open',
    slot: 'guides' as const,
    value: 'guides',
  },
]
const validTabIds = [
  'overview',
  'members',
  'celebrations',
  'announcements',
  'purse',
  'guides',
]
const activeTab = ref(
  typeof route.query.tab === 'string' && validTabIds.includes(route.query.tab)
    ? route.query.tab
    : 'overview',
)
const detailTabs = computed(() =>
  allDetailTabs.filter(
    (entry) =>
      (!positionalDepartmentModules.value ||
        positionalDepartmentModules.value.includes(entry.value)) &&
      (entry.value !== 'purse' || department.value?.funds_enabled !== false),
  ),
)
watch(
  detailTabs,
  (tabs: typeof allDetailTabs) => {
    if (
      !tabs.some(
        (entry: (typeof allDetailTabs)[number]) => entry.value === activeTab.value,
      )
    ) {
      activeTab.value = tabs[0]?.value ?? 'overview'
    }
  },
  { immediate: true },
)
watch(
  () => department.value?.funds_enabled,
  (enabled: boolean | undefined) => {
    if (enabled === false && activeTab.value === 'purse') activeTab.value = 'overview'
  },
  { immediate: true },
)
async function setFundsEnabled(enabled: boolean): Promise<void> {
  actionError.value = ''
  try {
    await api.patch(`/api/departments/${departmentId}`, { funds_enabled: enabled })
    await refresh()
    await loadDepartmentPurse()
    if (!enabled && activeTab.value === 'purse') activeTab.value = 'overview'
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not update the funds setting'
  }
}

interface CelebrationItem {
  id: string
  kind: string
  person_id?: string
  name?: string
  role?: string
  title?: string
  date: string
  turning_age?: number | null
  years_married?: number | null
  href?: string | null
  source?: string
}
interface CelebrationsResponse {
  data: { birthdays: CelebrationItem[]; anniversaries: CelebrationItem[] }
  meta: { member_count: number; window: { from: string; to: string } }
}
const {
  data: celebrationsData,
  pending: celebrationsPending,
  error: celebrationsError,
  refresh: refreshCelebrations,
} = await useAsyncData(`department-celebrations-${departmentId}`, () =>
  positionalModuleEnabled('celebrations')
    ? api
        .get<CelebrationsResponse>(`/api/departments/${departmentId}/celebrations`, {
          query: { date_from: new Date().toISOString().slice(0, 10) },
        })
        .catch(() => ({
          data: { birthdays: [], anniversaries: [] },
          meta: { member_count: 0, window: { from: '', to: '' } },
        }))
    : Promise.resolve({
        data: { birthdays: [], anniversaries: [] },
        meta: { member_count: 0, window: { from: '', to: '' } },
      }),
)
const celebrations = computed(() => ({
  birthdays: celebrationsData.value?.data?.birthdays ?? [],
  anniversaries: celebrationsData.value?.data?.anniversaries ?? [],
}))
const celebrationCount = computed(
  () => celebrations.value.birthdays.length + celebrations.value.anniversaries.length,
)
const upcomingCelebrations = computed(() =>
  [
    ...celebrations.value.birthdays.map((item: CelebrationItem) => ({
      ...item,
      label: `${item.name ?? 'Member'} · Birthday`,
    })),
    ...celebrations.value.anniversaries.map((item: CelebrationItem) => ({
      ...item,
      label: `${item.title ?? 'Anniversary'} · Anniversary`,
    })),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 6),
)

interface AnnouncementRecipient {
  person_id: string
  name: string
  role: string
  phone: string | null
  message: string
  whatsapp_url: string | null
}
interface DepartmentAnnouncementRow {
  id: string
  template_key: string
  title: string | null
  body: string
  channel: string
  audience: string
  status: string
  recipient_count: number
  created_at: string | null
  recipients?: AnnouncementRecipient[]
  missing_phone_count?: number
  ready_count?: number
}
const { data: announcementsData, refresh: refreshAnnouncements } = await useAsyncData(
  `department-announcements-${departmentId}`,
  () =>
    positionalModuleEnabled('announcements')
      ? api
          .get<{ data: DepartmentAnnouncementRow[] }>(
            `/api/departments/${departmentId}/announcements`,
          )
          .catch(() => ({ data: [] as DepartmentAnnouncementRow[] }))
      : Promise.resolve({ data: [] as DepartmentAnnouncementRow[] }),
)
const announcements = computed<DepartmentAnnouncementRow[]>(
  () => announcementsData.value?.data ?? [],
)
const announcementTemplates = GROUP_ANNOUNCEMENT_TEMPLATES.map((template) => ({
  label: template.label,
  value: template.key,
}))
const announcementForm = reactive({
  template_key: 'new_birth' as string,
  title: '',
  body: '',
  details: '',
  channel: 'whatsapp',
  audience: 'members',
})
function applyAnnouncementTemplate(key: string): void {
  const template = groupAnnouncementTemplate(key)
  announcementForm.template_key = key
  if (!template) return
  announcementForm.title = template.title
  announcementForm.body = template.body
}
applyAnnouncementTemplate(announcementForm.template_key)
const departmentDisplayName = computed(
  () => toProperName(department.value?.name ?? '') || 'Group',
)
const announcementPreview = computed(() =>
  renderGroupAnnouncement(announcementForm.body, {
    name: 'Sister Grace',
    group_name: departmentDisplayName.value,
    details: announcementForm.details.trim() || '[details]',
  }),
)
const announcementSaving = ref(false)
const announcementError = ref('')
const announcementResult = ref<DepartmentAnnouncementRow | null>(null)
const copiedId = ref('')
async function copyAnnouncement(text: string, id: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    copiedId.value = id
    setTimeout(() => {
      if (copiedId.value === id) copiedId.value = ''
    }, 2200)
  } catch {
    // Manual copy remains available in the message area.
  }
}
async function sendAnnouncement(): Promise<void> {
  announcementError.value = ''
  if (!announcementForm.body.trim()) {
    announcementError.value = 'Write the announcement message first.'
    return
  }
  announcementSaving.value = true
  try {
    const res = await api.post<{ data: DepartmentAnnouncementRow }>(
      `/api/departments/${departmentId}/announcements`,
      {
        template_key: announcementForm.template_key,
        title: announcementForm.title.trim() || null,
        body: announcementForm.body,
        details: announcementForm.details.trim() || null,
        channel: announcementForm.channel,
        audience: announcementForm.audience,
      },
    )
    announcementResult.value = res.data
    await refreshAnnouncements()
  } catch (cause) {
    announcementError.value =
      (cause as { message?: string }).message ?? 'Could not prepare the announcement'
  } finally {
    announcementSaving.value = false
  }
}
function templateLabel(key: string): string {
  return groupAnnouncementTemplate(key)?.label ?? key
}

interface DeptPurseAccount {
  id: string
  department: string
  department_name: string
  display_name: string
  currency: string
  opening_balance: number
  inflow_total: number
  outflow_total: number
  balance: number
}
const purseAccount = ref<DeptPurseAccount | null>(null)
const purseLoading = ref(false)
const purseError = ref('')
async function loadDepartmentPurse(): Promise<void> {
  if (department.value?.funds_enabled === false || !positionalModuleEnabled('purse')) {
    purseAccount.value = null
    purseError.value = ''
    return
  }
  purseLoading.value = true
  purseError.value = ''
  try {
    const res = await api.get<{ data: DeptPurseAccount[] }>(
      '/api/department-purse/accounts',
    )
    purseAccount.value =
      (res.data ?? []).find((account) => account.department === departmentId) ?? null
  } catch (cause) {
    purseError.value =
      (cause as { message?: string }).message ?? 'Could not load the group fund'
  } finally {
    purseLoading.value = false
  }
}
await loadDepartmentPurse()
function money(value: number | string | null | undefined): string {
  const amount = Number(value || 0)
  return new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0)
}
function formatCelebrationDate(value: string): string {
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
      })
}
function birthdayWeekday(value: string): string {
  const date = new Date(`${value}T00:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString(undefined, { weekday: 'long' })
}
function isLimitedBirthday(item: CelebrationItem): boolean {
  return item.kind === 'birthday' && item.turning_age == null
}

const myPersonId = computed(() => auth.user.value?.personId ?? null)
const myDepartmentRole = computed(
  () =>
    (department.value?.members ?? []).find((member) => member.id === myPersonId.value)
      ?.role ?? '',
)
const isPositionalAssistant = computed(
  () => permissions.positionalOnly.value && myDepartmentRole.value === 'assistant',
)

const canEdit = computed(
  () =>
    positionalModuleEnabled('members') &&
    permissions.can(COLLECTIONS.peopleDepartments, 'create'),
)
const canManageDept = computed(
  () =>
    !permissions.positionalOnly.value &&
    permissions.can(COLLECTIONS.departments, 'update'),
)

const showEditDept = ref(false)
const categoryOptions = [
  { label: 'Group', value: 'group' },
  { label: 'Worship', value: 'worship' },
  { label: 'Welfare', value: 'welfare' },
  { label: 'Outreach', value: 'outreach' },
  { label: 'Children', value: 'children' },
  { label: 'Media', value: 'media' },
  { label: 'Ushering', value: 'ushering' },
  { label: 'Admin', value: 'admin' },
  { label: 'Teens', value: 'teens' },
  { label: 'Youth', value: 'youth' },
]

const { data: editAreaRows } = await useAsyncData('dept-edit-areas', () =>
  canManageDept.value
    ? api.get<Array<{ id: string; name: string }>>('/api/areas')
    : Promise.resolve([] as Array<{ id: string; name: string }>),
)
const editAreaOptions = computed(() =>
  (editAreaRows.value ?? []).map((row) => ({ label: row.name, value: String(row.id) })),
)
const { data: editBranchRows } = await useAsyncData('dept-edit-branches', () =>
  canManageDept.value
    ? api.get<Array<{ id: string; name: string }>>('/api/branches')
    : Promise.resolve([] as Array<{ id: string; name: string }>),
)
const editBranchOptions = computed(() => [
  { label: 'Area-wide (no branch)', value: '' },
  ...(editBranchRows.value ?? []).map((row) => ({
    label: row.name,
    value: String(row.id),
  })),
])

const { data: editZoneRows } = await useAsyncData('dept-edit-zones', () =>
  canManageDept.value
    ? api.get<Array<{ id: string; name: string }>>('/api/zones')
    : Promise.resolve([] as Array<{ id: string; name: string }>),
)
const editZoneOptions = computed(() => [
  { label: 'No zone (area-wide)', value: '' },
  ...(editZoneRows.value ?? []).map((row) => ({
    label: row.name,
    value: String(row.id),
  })),
])

const { data: parentDeptRows } = await useAsyncData('dept-parent-options', () =>
  canManageDept.value
    ? api.get<{ data: Array<Record<string, unknown>> }>('/api/departments?limit=100')
    : Promise.resolve({ data: [] as Array<Record<string, unknown>> }),
)
const parentDeptOptions = computed(() =>
  (parentDeptRows.value?.data ?? [])
    .filter((row) => String(row.id) !== departmentId)
    .map((row) => ({
      label: `${String(row.name ?? '')} (${String(row.department_type ?? '')})`,
      value: String(row.id),
    })),
)

function openEditDept(): void {
  editDeptForm.value = {
    name: department.value?.name ?? '',
    code: (department.value?.code as string | null) ?? '',
    department_type: department.value?.department_type ?? 'group',
    branch: (department.value?.branch as string | null) ?? '',
    zone: (department.value?.zone as string | null) ?? '',
    area: (department.value?.area as string | null) ?? '',
    parent_department: (department.value?.parent_department as string | null) ?? '',
    description: (department.value?.description as string | null) ?? '',
    status: department.value?.status ?? 'active',
  }
  editDeptError.value = ''
  showEditDept.value = true
}

const showArchiveDept = ref(false)
const editDeptForm = ref({
  name: '',
  code: '',
  department_type: 'group',
  branch: '',
  zone: '',
  area: '',
  parent_department: '',
  description: '',
  status: 'active' as string,
})
const editDeptError = ref('')
const editDeptSaving = ref(false)
const archiveReason = ref('')
const archiveError = ref('')
const archiveSaving = ref(false)

async function saveEditDept(): Promise<void> {
  editDeptError.value = ''
  if (editDeptForm.value.name.trim() === '') {
    editDeptError.value = 'Name the department.'
    return
  }
  if (
    editDeptForm.value.department_type === 'group' &&
    editDeptForm.value.branch === ''
  ) {
    editDeptError.value = 'Groups are branch-based — choose a branch.'
    return
  }
  editDeptSaving.value = true
  try {
    await api.patch(`/api/departments/${departmentId}`, {
      name: editDeptForm.value.name.trim(),
      code:
        editDeptForm.value.code.trim() === ''
          ? undefined
          : editDeptForm.value.code.trim().toUpperCase(),
      department_type: editDeptForm.value.department_type,
      branch: editDeptForm.value.branch === '' ? null : editDeptForm.value.branch,
      zone:
        editDeptForm.value.branch === ''
          ? editDeptForm.value.zone === ''
            ? null
            : editDeptForm.value.zone
          : null,
      parent_department:
        editDeptForm.value.parent_department === ''
          ? null
          : editDeptForm.value.parent_department,
      area:
        editDeptForm.value.branch === '' &&
        editDeptForm.value.zone === '' &&
        editDeptForm.value.area !== ''
          ? editDeptForm.value.area
          : null,
      description:
        editDeptForm.value.description.trim() === ''
          ? null
          : editDeptForm.value.description.trim(),
      status: editDeptForm.value.status,
    })
    showEditDept.value = false
    await refresh()
  } catch (cause) {
    editDeptError.value =
      (cause as { message?: string }).message ?? 'Could not save the department.'
  } finally {
    editDeptSaving.value = false
  }
}

async function confirmArchiveDept(): Promise<void> {
  archiveError.value = ''
  archiveSaving.value = true
  try {
    await api.post(`/api/departments/${departmentId}/archive`, {
      ...(archiveReason.value.trim() ? { reason: archiveReason.value.trim() } : {}),
    })
    showArchiveDept.value = false
    archiveReason.value = ''
    await refresh()
  } catch (cause) {
    archiveError.value =
      (cause as { message?: string }).message ?? 'Could not archive the department.'
  } finally {
    archiveSaving.value = false
  }
}
const canUnlink = computed(
  () =>
    positionalModuleEnabled('members') &&
    permissions.can(COLLECTIONS.peopleDepartments, 'update'),
)
const canWriteGuides = computed(
  () =>
    positionalModuleEnabled('guides') &&
    (permissions.can(COLLECTIONS.departments, 'update') ||
      (myPersonId.value !== null &&
        (department.value?.members ?? []).some(
          (member) => member.id === myPersonId.value && member.role === 'leader',
        ))),
)

const showGuideForm = ref(false)
const editingGuide = ref<DepartmentGuide | null>(null)
const guideForm = ref({ title: '', body: '', sort_order: 0 })
const guideSaving = ref(false)
const guideError = ref('')

function guideHtml(guide: DepartmentGuide): string {
  return renderMarkdownSafe(String(guide.body ?? ''))
}

function openNewGuide(): void {
  editingGuide.value = null
  guideForm.value = { title: '', body: '', sort_order: guides.value.length }
  guideError.value = ''
  showGuideForm.value = true
}

function openEditGuide(guide: DepartmentGuide): void {
  editingGuide.value = guide
  guideForm.value = { title: guide.title, body: guide.body, sort_order: guide.sort_order }
  guideError.value = ''
  showGuideForm.value = true
}

async function saveGuide(): Promise<void> {
  guideSaving.value = true
  guideError.value = ''
  try {
    const payload = {
      title: guideForm.value.title,
      body: guideForm.value.body,
      sort_order: Number(guideForm.value.sort_order),
    }
    if (editingGuide.value) {
      await api.patch(
        `/api/departments/${departmentId}/guides/${editingGuide.value.id}`,
        payload,
      )
    } else {
      await api.post(`/api/departments/${departmentId}/guides`, payload)
    }
    showGuideForm.value = false
    editingGuide.value = null
    await refreshGuides()
  } catch (cause) {
    guideError.value =
      (cause as { message?: string }).message ?? 'Could not save the guide'
  } finally {
    guideSaving.value = false
  }
}

const memberIds = computed(
  () => new Set((department.value?.members ?? []).map((member) => member.id)),
)
const activeMembers = computed(() =>
  (department.value?.members ?? []).filter(
    (member) => (member.member_status ?? 'active') === 'active',
  ),
)
const inactiveMembers = computed(() =>
  (department.value?.members ?? []).filter(
    (member) => (member.member_status ?? 'active') !== 'active',
  ),
)
const memberStatusSaving = ref<string | null>(null)
async function setMemberActive(personId: string, active: boolean): Promise<void> {
  const member = (department.value?.members ?? []).find((row) => row.id === personId)
  if (!member) return
  if (isPositionalAssistant.value) {
    if ((member.role ?? '') === 'leader') {
      actionError.value = 'Assistants cannot change the Leader’s membership.'
      return
    }
    if (personId === myPersonId.value) {
      actionError.value = 'Assistants cannot change their own membership.'
      return
    }
  }
  const confirmed = await confirmAction({
    title: active ? 'Reactivate member?' : 'Set member inactive?',
    message: active
      ? `Reactivate ${member.display_name} in this ${department.value?.department_type === 'group' ? 'group' : 'department'}?`
      : `Set ${member.display_name} inactive? They will lose access until reactivated.`,
    confirmLabel: active ? 'Reactivate' : 'Set inactive',
    color: active ? 'primary' : 'error',
  })
  if (!confirmed) return
  memberStatusSaving.value = personId
  actionError.value = ''
  try {
    if (active) {
      await api.post(`/api/departments/${departmentId}/members`, {
        person: personId,
        role: member.role ?? null,
      })
    } else {
      await api.remove(`/api/departments/${departmentId}/members`, {
        query: { person: personId },
      })
    }
    await refresh()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ??
      `Could not set that member ${active ? 'active' : 'inactive'}`
  } finally {
    memberStatusSaving.value = null
  }
}

/** Leadership roles for the left-rail panel (leader first). */
const ROLE_ORDER: Record<string, number> = {
  leader: 0,
  assistant: 1,
  treasurer: 2,
  secretary: 3,
}
const leadershipMembers = computed(() =>
  (department.value?.members ?? [])
    .filter(
      (member) =>
        (member.member_status ?? 'active') === 'active' &&
        member.role != null &&
        member.role !== 'member',
    )
    .sort(
      (a, b) =>
        (ROLE_ORDER[a.role ?? ''] ?? 9) - (ROLE_ORDER[b.role ?? ''] ?? 9) ||
        a.display_name.localeCompare(b.display_name),
    ),
)

const roleChanging = ref<string | null>(null)
/** Change a member's junction role in place — no unlink/relink needed.
 *  The server demotes/promotes leader rows and syncs leader_person. */
const NO_ROLE_VALUE = '__no_role__'
async function changeMemberRole(personId: string, role: string): Promise<void> {
  const member = (department.value?.members ?? []).find((m) => m.id === personId)
  const normalized = role === NO_ROLE_VALUE ? '' : role
  if (!member || (member.role ?? '') === normalized) return
  if (isPositionalAssistant.value) {
    if (normalized === 'leader') {
      actionError.value = 'Assistants cannot assign the Leader role.'
      return
    }
    if ((member.role ?? '') === 'leader') {
      actionError.value = 'Assistants cannot change the Leader’s role.'
      return
    }
    if (personId === myPersonId.value) {
      actionError.value = 'Assistants cannot change their own role.'
      return
    }
  }
  const confirmed = await confirmAction({
    title: 'Change member role?',
    message: `Change ${member.display_name}’s role from “${member.role || 'member'}” to “${normalized || 'member'}”?`,
    confirmLabel: 'Change role',
    color: 'primary',
  })
  if (!confirmed) return
  roleChanging.value = personId
  actionError.value = ''
  try {
    await api.post(`/api/departments/${departmentId}/members`, {
      person: personId,
      role: normalized === '' ? null : normalized,
    })
    await refresh()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not change that role'
  } finally {
    roleChanging.value = null
  }
}

const linkSearch = ref('')
const linkResults = ref<PersonRow[]>([])
const linkPending = ref(false)
const linkRole = ref('member')
const linkLowerDept = ref('')
const isAreaLevelDepartment = computed(
  () => !department.value?.branch && !department.value?.zone,
)
const lowerDepartmentOptions = computed(() =>
  (department.value?.children ?? []).map((child) => ({
    label: `${child.name} · ${
      child.branch_name
        ? `Branch · ${child.branch_name}`
        : child.zone_name
          ? `Zone · ${child.zone_name}`
          : 'Area-wide'
    }`,
    value: child.id,
  })),
)
const CHOOSE_CHILD_VALUE = '__choose_child__'
const lowerLevelOptions = computed(() => [
  { label: 'Choose a lower-level department…', value: CHOOSE_CHILD_VALUE },
  ...lowerDepartmentOptions.value,
])
function openChildDepartment(childId: string): void {
  if (!childId || childId === CHOOSE_CHILD_VALUE) return
  void navigateTo(`/departments/${childId}`)
}
watch(showLink, (open: boolean) => {
  if (open) linkLowerDept.value = ''
})
const positionScopeKind = computed<
  keyof { department: PositionRoleOption[]; group: PositionRoleOption[] }
>(() => (department.value?.department_type === 'group' ? 'group' : 'department'))
const syncedGlobalRoles = computed<PositionRoleOption[]>(() => {
  const local = new Set(
    (department.value?.custom_roles ?? []).map((role) => role.toLowerCase()),
  )
  const roleData = positionRoleData.value?.data as
    { department: PositionRoleOption[]; group: PositionRoleOption[] } | undefined
  const roles: PositionRoleOption[] =
    positionScopeKind.value === 'group'
      ? (roleData?.group ?? [])
      : (roleData?.department ?? [])
  return roles.filter(
    (role: PositionRoleOption) =>
      !local.has(role.key.toLowerCase()) && !local.has(role.label.toLowerCase()),
  )
})
const roleOptions = computed(() => {
  const standard = [
    { label: 'No role', value: NO_ROLE_VALUE },
    { label: 'Leader', value: 'leader' },
    { label: 'Assistant', value: 'assistant' },
    { label: 'Treasurer', value: 'treasurer' },
    { label: 'Secretary', value: 'secretary' },
    { label: 'Member', value: 'member' },
  ]
  const local = (department.value?.custom_roles ?? []).map((role: string) => ({
    label: role,
    value: role,
  }))
  const seen = new Set(
    [...standard, ...local].map((option) => option.value.toLowerCase()),
  )
  const global = syncedGlobalRoles.value
    .filter((role: PositionRoleOption) => !seen.has(role.key.toLowerCase()))
    .map((role: PositionRoleOption) => ({ label: role.label, value: role.key }))
  const options = [...standard, ...local, ...global]
  return isPositionalAssistant.value
    ? options.filter((option) => option.value !== 'leader')
    : options
})

const newCustomRole = ref('')
const customRoleBusy = ref(false)
const customRoleError = ref('')
const customRoleMessage = ref('')
async function addCustomRole(): Promise<void> {
  const name = newCustomRole.value.trim().replace(/\s+/g, ' ')
  customRoleError.value = ''
  customRoleMessage.value = ''
  if (!name) return
  const existing = department.value?.custom_roles ?? []
  if (
    ['member', 'leader', 'assistant', 'treasurer', 'secretary'].includes(
      name.toLowerCase(),
    ) ||
    existing.some((role) => role.toLowerCase() === name.toLowerCase())
  ) {
    customRoleError.value = 'That role already exists for this department.'
    return
  }
  customRoleBusy.value = true
  try {
    await api.patch(`/api/departments/${departmentId}`, {
      custom_roles: [...existing, name],
    })
    newCustomRole.value = ''
    customRoleMessage.value = 'Role added.'
    await refresh()
  } catch (cause) {
    customRoleError.value =
      (cause as { message?: string }).message ?? 'Could not add that role.'
  } finally {
    customRoleBusy.value = false
  }
}
async function removeCustomRole(role: string): Promise<void> {
  customRoleError.value = ''
  customRoleMessage.value = ''
  customRoleBusy.value = true
  try {
    await api.patch(`/api/departments/${departmentId}`, {
      custom_roles: (department.value?.custom_roles ?? []).filter(
        (entry) => entry !== role,
      ),
    })
    customRoleMessage.value = 'Role removed.'
    await refresh()
  } catch (cause) {
    customRoleError.value =
      (cause as { message?: string }).message ?? 'Could not remove that role.'
  } finally {
    customRoleBusy.value = false
  }
}
let linkTimer: ReturnType<typeof setTimeout> | undefined
watch(linkSearch, (value: string) => {
  clearTimeout(linkTimer)
  linkTimer = setTimeout(() => void searchPeople(value.trim()), 300)
})

async function searchPeople(term: string): Promise<void> {
  linkResults.value = []
  if (term.length < 2) return
  linkPending.value = true
  try {
    const response = await api.get<Paginated<PersonRow>>('/api/people', {
      query: { search: term, limit: 8, status: 'active' },
    })
    linkResults.value = response.data.filter((person) => !memberIds.value.has(person.id))
  } catch {
    linkResults.value = []
  } finally {
    linkPending.value = false
  }
}

async function linkMember(personId: string): Promise<void> {
  saving.value = true
  actionError.value = ''
  try {
    await api.post(`/api/departments/${departmentId}/members`, {
      person: personId,
      role:
        linkRole.value === '' || linkRole.value === NO_ROLE_VALUE ? null : linkRole.value,
      ...(linkLowerDept.value !== '' ? { lower_department: linkLowerDept.value } : {}),
    })
    showLink.value = false
    linkSearch.value = ''
    linkLowerDept.value = ''
    linkResults.value = []
    await refresh()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not link that member'
  } finally {
    saving.value = false
  }
}

function formatDate(value: string | null | undefined): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString()
}

/* ---- Leader assignment (board request Dec 2026): search people, PATCH
 * leader_person (the patch route validates scope and stamps the audit). ---- */
const canUpdate = computed(
  () =>
    !permissions.positionalOnly.value &&
    permissions.can(COLLECTIONS.departments, 'update'),
)
const canToggleFunds = computed(
  () =>
    permissions.can(COLLECTIONS.departments, 'update') &&
    positionalModuleEnabled('purse'),
)
const leaderDraft = ref<string | null>(department.value?.leader_person ?? null)
const leaderActing = ref(department.value?.leader_acting === true)
watch(
  () => department.value?.leader_acting,
  (value: boolean | undefined) => {
    leaderActing.value = value === true
  },
)
const leaderError = ref('')
const leaderSaved = ref('')
const leaderPending = ref(false)
const leaderActingSaving = ref(false)
const leaderOptions = ref<Array<{ label: string; value: string }>>([
  ...(department.value?.leader_person && department.value?.leader_name
    ? [
        {
          label: department.value.leader_name,
          value: String(department.value.leader_person),
        },
      ]
    : []),
])
let leaderTimer: ReturnType<typeof setTimeout> | undefined

const leaderLabel = (p: PersonRow): string => {
  const name = `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || 'Unnamed'
  // Staff identify workers by register number — show it when present so
  // "4481" finds Ayoola Ojo without guessing.
  const workerId = (p as unknown as { hq_worker_id?: string | null }).hq_worker_id
  return workerId ? `${name} (#${workerId})` : name
}

async function searchLeader(term: string): Promise<void> {
  clearTimeout(leaderTimer)
  leaderTimer = setTimeout(async () => {
    if (term.length < 2) return
    leaderPending.value = true
    try {
      const isWorkerId = /^\d+$/.test(term)
      const response = await api.get<Paginated<PersonRow>>('/api/people', {
        query: isWorkerId
          ? { hq_worker_id: term, limit: 25, status: 'active' }
          : { search: term, limit: 25, status: 'active' },
      })
      leaderOptions.value = response.data.map((person) => ({
        label: leaderLabel(person),
        value: person.id,
      }))
    } catch {
      leaderOptions.value = []
    } finally {
      leaderPending.value = false
    }
  }, 300)
}

async function saveLeader(personId: string | null): Promise<void> {
  leaderError.value = ''
  leaderSaved.value = ''
  if (!personId || personId === (department.value?.leader_person ?? null)) return
  try {
    await api.patch(`/api/departments/${departmentId}`, {
      leader_person: personId,
      leader_acting: leaderActing.value,
    })
    leaderSaved.value = 'Leader updated.'
    await refresh()
  } catch (cause) {
    leaderError.value =
      (cause as { message?: string }).message ?? 'Could not update the leader'
  }
}
async function saveLeaderActing(value: unknown): Promise<void> {
  const next = Boolean(value)
  leaderError.value = ''
  leaderSaved.value = ''
  if (!department.value?.leader_person) return
  leaderActingSaving.value = true
  try {
    await api.patch(`/api/departments/${departmentId}`, { leader_acting: next })
    leaderActing.value = next
    leaderSaved.value = next ? 'Marked as acting leader.' : 'Acting flag cleared.'
    await refresh()
  } catch (cause) {
    leaderError.value =
      (cause as { message?: string }).message ?? 'Could not update the leader'
  } finally {
    leaderActingSaving.value = false
  }
}
</script>

<template>
  <div>
    <div class="mb-4">
      <UButton
        to="/departments"
        color="neutral"
        variant="ghost"
        size="sm"
        icon="i-lucide-arrow-left"
        label="Back to departments"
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
      title="Could not load this department"
      :description="error.message"
    />

    <template v-else-if="department">
      <PageHeader
        :title="departmentDisplayName"
        :description="`${department.member_count} member${department.member_count === 1 ? '' : 's'} · ${department.branch_name || 'Area-wide'} · ${department.department_type}`"
      />

      <UAlert
        v-if="actionError"
        class="mb-4"
        color="error"
        variant="subtle"
        :description="actionError"
      />

      <div class="grid gap-6 xl:grid-cols-3">
        <div class="space-y-4">
          <UCard>
            <template #header>
              <div class="flex items-center justify-between">
                <h2 class="text-base font-semibold" tabindex="-1">Details</h2>
                <div v-if="canManageDept" class="flex gap-1">
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-pencil"
                    label="Edit"
                    @click="openEditDept"
                  />
                  <UButton
                    v-if="department.status === 'active'"
                    size="xs"
                    color="neutral"
                    variant="ghost"
                    icon="i-lucide-archive"
                    label="Archive"
                    @click="showArchiveDept = true"
                  />
                </div>
              </div>
            </template>
            <dl class="space-y-3 text-sm">
              <div class="flex justify-between gap-4">
                <dt class="text-gray-500 dark:text-gray-400">Leader</dt>
                <dd class="text-right">
                  <template v-if="canUpdate">
                    <div class="inline-flex flex-col items-end gap-1">
                      <USelectMenu
                        v-model="leaderDraft"
                        :items="leaderOptions"
                        :loading="leaderPending"
                        searchable
                        ignore-filter
                        value-key="value"
                        label-key="label"
                        placeholder="Search people or worker ID (e.g. 4481)…"
                        class="w-64"
                        @update:search-term="searchLeader"
                        @update:model-value="saveLeader"
                      />
                      <UCheckbox
                        v-if="department.leader_person"
                        :model-value="leaderActing"
                        :disabled="leaderActingSaving"
                        label="Acting in this office"
                        @update:model-value="saveLeaderActing"
                      />
                      <span v-if="leaderError" class="text-xs text-red-600">{{
                        leaderError
                      }}</span>
                      <span v-if="leaderSaved" class="text-xs text-green-700">{{
                        leaderSaved
                      }}</span>
                    </div>
                  </template>
                  <template v-else>
                    {{ department.leader_name || '—' }}
                    <UBadge
                      v-if="department.leader_acting"
                      color="warning"
                      variant="subtle"
                      size="xs"
                      class="ml-1"
                    >
                      Acting
                    </UBadge>
                  </template>
                </dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-gray-500 dark:text-gray-400">Branch</dt>
                <dd class="text-right">{{ department.branch_name || 'Area-wide' }}</dd>
              </div>
              <div
                v-if="department.zone_name || department.zone_leader_name"
                class="flex justify-between gap-4"
              >
                <dt class="text-gray-500 dark:text-gray-400">Zone</dt>
                <dd class="text-right">
                  {{ department.zone_name || '—' }}
                  <span
                    v-if="department.zone_leader_name"
                    class="block text-xs text-gray-500 dark:text-gray-400"
                  >
                    Zone leader: {{ department.zone_leader_name }}
                  </span>
                </dd>
              </div>
              <div
                v-if="department.area_name || department.area_leader_name"
                class="flex justify-between gap-4"
              >
                <dt class="text-gray-500 dark:text-gray-400">Area</dt>
                <dd class="text-right">
                  {{ department.area_name || '—' }}
                  <span
                    v-if="department.area_leader_name"
                    class="block text-xs text-gray-500 dark:text-gray-400"
                  >
                    Area leader: {{ department.area_leader_name }}
                  </span>
                </dd>
              </div>
              <div v-if="department.parent_name" class="flex justify-between gap-4">
                <dt class="text-gray-500 dark:text-gray-400">Level above</dt>
                <dd class="text-right">
                  <NuxtLink
                    v-if="department.parent_department"
                    :to="`/departments/${department.parent_department}`"
                    class="text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                  >
                    {{ department.parent_name }}
                  </NuxtLink>
                  <span v-else>{{ department.parent_name }}</span>
                </dd>
              </div>
              <div v-if="department.children.length > 0">
                <dt class="text-gray-500 dark:text-gray-400">Lower-level departments</dt>
                <dd class="mt-1">
                  <USelect
                    :model-value="CHOOSE_CHILD_VALUE"
                    :items="lowerLevelOptions"
                    class="w-full"
                    aria-label="Open a lower-level department"
                    @update:model-value="openChildDepartment"
                  />
                </dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-gray-500 dark:text-gray-400">Funds feature</dt>
                <dd>
                  <USwitch
                    v-if="canToggleFunds"
                    :model-value="department.funds_enabled !== false"
                    aria-label="Enable funds feature for this group or department"
                    @update:model-value="setFundsEnabled"
                  />
                  <UBadge
                    v-else
                    :color="department.funds_enabled !== false ? 'success' : 'neutral'"
                    variant="subtle"
                  >
                    {{ department.funds_enabled !== false ? 'On' : 'Off' }}
                  </UBadge>
                </dd>
              </div>
              <div class="flex justify-between gap-4">
                <dt class="text-gray-500 dark:text-gray-400">Status</dt>
                <dd>
                  <UBadge
                    :color="department.status === 'active' ? 'success' : 'neutral'"
                    variant="subtle"
                  >
                    {{ department.status }}
                  </UBadge>
                </dd>
              </div>
            </dl>
            <p
              v-if="department.description"
              class="mt-4 border-t border-gray-100 pt-4 text-sm whitespace-pre-line dark:border-gray-800"
            >
              {{ department.description }}
            </p>
          </UCard>

          <UCard>
            <template #header>
              <h2 class="font-semibold">Leadership</h2>
            </template>
            <p v-if="leadershipMembers.length === 0" class="text-sm text-gray-500">
              No leader, assistant, treasurer or secretary yet — promote a member from the
              Members tab.
            </p>
            <ul v-else class="space-y-2 text-sm">
              <li
                v-for="leader in leadershipMembers"
                :key="leader.id"
                class="flex items-center justify-between gap-2"
              >
                <div class="min-w-0">
                  <NuxtLink
                    :to="`/people/${leader.id}`"
                    class="font-medium text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                  >
                    {{ leader.display_name }}
                  </NuxtLink>
                  <p class="text-xs text-gray-500 dark:text-gray-400">
                    {{ deptScopeText
                    }}<span v-if="leader.scope_branch_name && !department.branch_name">
                      · {{ leader.scope_branch_name }}</span
                    >
                  </p>
                </div>
                <UBadge
                  :color="leader.role === 'leader' ? 'primary' : 'neutral'"
                  variant="subtle"
                  class="capitalize"
                >
                  {{ leader.role }}
                </UBadge>
              </li>
            </ul>
          </UCard>
        </div>

        <div class="xl:col-span-2">
          <UTabs v-model="activeTab" :items="detailTabs">
            <template #overview>
              <div class="space-y-4">
                <div class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <StatCard label="Members" :value="department.member_count" />
                  <StatCard label="Leadership" :value="leadershipMembers.length" />
                  <StatCard
                    label="Upcoming celebrations"
                    :value="celebrationCount"
                    hint="Next 90 days"
                  />
                  <StatCard
                    label="Group fund"
                    :value="purseAccount ? money(purseAccount.balance) : 'No fund yet'"
                    :hint="
                      purseAccount ? purseAccount.display_name : 'Open the Purse tab'
                    "
                  />
                </div>

                <div class="grid gap-4 lg:grid-cols-2">
                  <UCard>
                    <template #header>
                      <div class="flex items-center justify-between gap-2">
                        <h2 class="text-base font-semibold">Group / Department fund</h2>
                        <UButton
                          v-if="
                            department.funds_enabled !== false &&
                            positionalModuleEnabled('purse')
                          "
                          size="xs"
                          color="neutral"
                          variant="outline"
                          icon="i-lucide-wallet"
                          label="Open purse"
                          @click="activeTab = 'purse'"
                        />
                      </div>
                    </template>
                    <div
                      v-if="purseLoading"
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
                    <p v-else-if="purseAccount" class="space-y-2 text-sm">
                      <span class="block text-2xl font-semibold">{{
                        money(purseAccount.balance)
                      }}</span>
                      <span class="block text-gray-500">
                        Opening {{ money(purseAccount.opening_balance) }} · Inflow
                        {{ money(purseAccount.inflow_total) }} · Outflow
                        {{ money(purseAccount.outflow_total) }}
                      </span>
                    </p>
                    <div v-else class="space-y-3 text-sm text-gray-500">
                      <p v-if="department.funds_enabled === false">
                        The funds feature is turned off for this group/department.
                      </p>
                      <template v-else>
                        <p>No fund has been opened for this group/department yet.</p>
                        <UButton
                          v-if="positionalModuleEnabled('purse')"
                          size="sm"
                          icon="i-lucide-wallet"
                          label="Open group fund"
                          @click="activeTab = 'purse'"
                        />
                      </template>
                    </div>
                  </UCard>

                  <UCard>
                    <template #header>
                      <div class="flex items-center justify-between gap-2">
                        <h2 class="text-base font-semibold">Upcoming celebrations</h2>
                        <UButton
                          v-if="positionalModuleEnabled('celebrations')"
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          label="View all"
                          @click="activeTab = 'celebrations'"
                        />
                      </div>
                    </template>
                    <p
                      v-if="upcomingCelebrations.length === 0"
                      class="text-sm text-gray-500"
                    >
                      No member birthdays or anniversaries in the next 90 days.
                    </p>
                    <ul
                      v-else
                      class="divide-y divide-gray-100 text-sm dark:divide-gray-800"
                    >
                      <li
                        v-for="item in upcomingCelebrations"
                        :key="item.id"
                        class="flex items-center justify-between gap-2 py-2"
                      >
                        <span class="min-w-0 truncate">
                          {{ isLimitedBirthday(item) ? item.name : item.label }}
                        </span>
                        <span class="shrink-0 text-xs text-gray-500">
                          <template v-if="isLimitedBirthday(item)">
                            {{ birthdayWeekday(item.date) }}
                          </template>
                          <template v-else>
                            {{ formatCelebrationDate(item.date) }}
                            <template v-if="item.turning_age != null">
                              · {{ item.turning_age }} yrs
                            </template>
                            <template v-else-if="item.years_married != null">
                              · {{ item.years_married }} yrs married
                            </template>
                          </template>
                        </span>
                      </li>
                    </ul>
                  </UCard>

                  <UCard>
                    <template #header>
                      <div class="flex items-center justify-between gap-2">
                        <h2 class="text-base font-semibold">Latest announcements</h2>
                        <UButton
                          v-if="positionalModuleEnabled('announcements')"
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          label="Open announcements"
                          @click="activeTab = 'announcements'"
                        />
                      </div>
                    </template>
                    <p v-if="announcements.length === 0" class="text-sm text-gray-500">
                      No announcements yet — use the Announcements tab to prepare one for
                      members.
                    </p>
                    <ul
                      v-else
                      class="divide-y divide-gray-100 text-sm dark:divide-gray-800"
                    >
                      <li
                        v-for="announcement in announcements.slice(0, 4)"
                        :key="announcement.id"
                        class="py-2"
                      >
                        <p class="truncate font-medium">
                          {{
                            announcement.title || templateLabel(announcement.template_key)
                          }}
                        </p>
                        <p class="text-xs text-gray-500">
                          {{ templateLabel(announcement.template_key) }} ·
                          {{ announcement.ready_count ?? announcement.recipient_count }}
                          WhatsApp-ready · {{ formatDate(announcement.created_at) }}
                        </p>
                      </li>
                    </ul>
                  </UCard>

                  <UCard>
                    <template #header>
                      <h2 class="text-base font-semibold">Quick actions</h2>
                    </template>
                    <div class="flex flex-wrap gap-2">
                      <UButton
                        v-if="canEdit"
                        size="sm"
                        icon="i-lucide-user-plus"
                        label="Link member"
                        @click="showLink = true"
                      />
                      <UButton
                        v-if="positionalModuleEnabled('announcements')"
                        size="sm"
                        variant="outline"
                        icon="i-lucide-megaphone"
                        label="Prepare announcement"
                        @click="activeTab = 'announcements'"
                      />
                      <UButton
                        v-if="
                          positionalModuleEnabled('purse') &&
                          department.funds_enabled !== false
                        "
                        size="sm"
                        variant="outline"
                        icon="i-lucide-wallet"
                        label="Open group fund"
                        @click="activeTab = 'purse'"
                      />
                      <UButton
                        v-if="canWriteGuides"
                        size="sm"
                        variant="outline"
                        icon="i-lucide-book-open"
                        label="New guide"
                        @click="openNewGuide"
                      />
                    </div>
                  </UCard>
                </div>
              </div>
            </template>

            <template #members>
              <UCard>
                <template #header>
                  <div class="flex items-center justify-between">
                    <h2 class="text-base font-semibold" tabindex="-1">Members</h2>
                    <UButton
                      v-if="canEdit"
                      size="sm"
                      icon="i-lucide-user-plus"
                      label="Link member"
                      @click="showLink = true"
                    />
                  </div>
                </template>
                <div
                  class="mb-4 rounded-lg border border-gray-200 p-3 dark:border-gray-800"
                >
                  <p class="text-sm font-medium">Department roles</p>
                  <p class="mt-0.5 text-xs text-gray-500 dark:text-gray-400">
                    Standard roles are Leader, Assistant, Treasurer, Secretary and Member.
                    Add extra roles for this department, or use roles created in Admin →
                    Role modules for this scope; members may also have no role.
                  </p>
                  <div class="mt-2 flex flex-wrap items-center gap-1.5">
                    <span
                      v-for="role in department.custom_roles ?? []"
                      :key="role"
                      class="inline-flex items-center gap-1 rounded-full bg-afc-50 px-2.5 py-1 text-xs font-medium text-afc-800 ring-1 ring-afc-200 dark:bg-afc-900 dark:text-afc-200"
                    >
                      {{ role }}
                      <button
                        v-if="canManageDept"
                        type="button"
                        class="rounded-full p-0.5 hover:bg-afc-100 dark:hover:bg-afc-800"
                        :aria-label="`Remove role ${role}`"
                        :disabled="customRoleBusy"
                        @click="removeCustomRole(role)"
                      >
                        <UIcon name="i-lucide-x" class="size-3" />
                      </button>
                    </span>
                    <span
                      v-for="role in syncedGlobalRoles"
                      :key="`global:${role.key}`"
                      class="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2.5 py-1 text-xs font-medium text-gray-700 ring-1 ring-gray-200 dark:bg-gray-800 dark:text-gray-200 dark:ring-gray-700"
                      title="Configured in Admin → Role modules"
                    >
                      {{ role.label }}
                    </span>
                    <span
                      v-if="
                        (department.custom_roles ?? []).length === 0 &&
                        syncedGlobalRoles.length === 0
                      "
                      class="text-xs text-gray-500 dark:text-gray-400"
                    >
                      No additional roles configured yet.
                    </span>
                  </div>
                  <div
                    v-if="canManageDept"
                    class="mt-3 flex flex-wrap items-center gap-2"
                  >
                    <UInput
                      v-model="newCustomRole"
                      size="sm"
                      placeholder="Add a role (e.g. Group Coordinator)"
                      aria-label="New department role"
                      class="w-64 max-w-full"
                      @keyup.enter="addCustomRole"
                    />
                    <UButton
                      size="sm"
                      label="Add role"
                      icon="i-lucide-plus"
                      :loading="customRoleBusy"
                      :disabled="newCustomRole.trim() === ''"
                      @click="addCustomRole"
                    />
                  </div>
                  <p
                    v-if="customRoleError"
                    class="mt-2 text-xs text-red-600 dark:text-red-400"
                  >
                    {{ customRoleError }}
                  </p>
                  <p
                    v-else-if="customRoleMessage"
                    class="mt-2 text-xs text-green-700 dark:text-green-300"
                  >
                    {{ customRoleMessage }}
                  </p>
                </div>
                <EmptyState
                  v-if="department.members.length === 0"
                  title="No members linked yet"
                  description="Link people into this department. Re-linking a past member reactivates their row instead of creating a duplicate."
                />
                <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                  <li
                    v-for="member in activeMembers"
                    :key="member.id"
                    class="flex items-center justify-between gap-3 py-3"
                  >
                    <div class="min-w-0">
                      <NuxtLink
                        :to="`/people/${member.id}`"
                        class="font-medium text-gray-900 hover:text-primary-600 dark:text-white"
                      >
                        {{ member.display_name }}
                      </NuxtLink>
                      <p class="text-xs text-gray-500 dark:text-gray-400">
                        {{ deptScopeText
                        }}<span
                          v-if="member.scope_branch_name && !department.branch_name"
                        >
                          · {{ member.scope_branch_name }}</span
                        >
                        · joined {{ formatDate(member.joined_at) }}
                      </p>
                    </div>
                    <div class="flex shrink-0 items-center gap-2">
                      <USelect
                        v-if="canEdit"
                        :model-value="member.role ?? NO_ROLE_VALUE"
                        :items="roleOptions"
                        size="xs"
                        class="w-40"
                        :loading="roleChanging === member.id"
                        :disabled="
                          roleChanging !== null ||
                          (isPositionalAssistant &&
                            (member.id === myPersonId || member.role === 'leader'))
                        "
                        :aria-label="`Change role for ${member.display_name}`"
                        @update:model-value="
                          (v: string) => changeMemberRole(member.id, v)
                        "
                      />
                      <UBadge
                        v-else
                        :color="member.role === 'leader' ? 'primary' : 'neutral'"
                        variant="subtle"
                        class="capitalize"
                      >
                        {{ member.role || 'No role' }}
                      </UBadge>
                      <UButton
                        v-if="
                          canUnlink &&
                          !(
                            isPositionalAssistant &&
                            (member.role === 'leader' || member.id === myPersonId)
                          )
                        "
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        icon="i-lucide-user-x"
                        :aria-label="`Set ${member.display_name} inactive`"
                        :loading="memberStatusSaving === member.id"
                        @click="setMemberActive(member.id, false)"
                      />
                    </div>
                  </li>
                </ul>
                <div
                  v-if="inactiveMembers.length > 0"
                  class="mt-5 border-t border-gray-200 pt-3 dark:border-gray-800"
                >
                  <p
                    class="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500"
                  >
                    Inactive members ({{ inactiveMembers.length }})
                  </p>
                  <ul class="divide-y divide-gray-100 dark:divide-gray-800">
                    <li
                      v-for="member in inactiveMembers"
                      :key="member.id"
                      class="flex items-center justify-between gap-3 py-2 opacity-70"
                    >
                      <div class="min-w-0">
                        <NuxtLink
                          :to="`/people/${member.id}`"
                          class="text-sm font-medium text-gray-700 hover:text-primary-600 dark:text-gray-200"
                        >
                          {{ member.display_name }}
                        </NuxtLink>
                        <span class="ml-1 text-xs capitalize text-gray-500">
                          · {{ member.role || 'No role' }} · inactive
                        </span>
                      </div>
                      <UButton
                        v-if="
                          canUnlink &&
                          !(
                            isPositionalAssistant &&
                            (member.role === 'leader' || member.id === myPersonId)
                          )
                        "
                        color="neutral"
                        variant="outline"
                        size="xs"
                        icon="i-lucide-user-check"
                        :label="`Set ${member.display_name} active`"
                        :loading="memberStatusSaving === member.id"
                        @click="setMemberActive(member.id, true)"
                      />
                    </li>
                  </ul>
                </div>
              </UCard>
            </template>

            <template #celebrations>
              <div class="space-y-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                  <p class="text-sm text-gray-500">
                    Birthdays and wedding anniversaries for members of
                    {{ departmentDisplayName }} over the next 90 days.
                  </p>
                  <UButton
                    size="xs"
                    color="neutral"
                    variant="outline"
                    icon="i-lucide-refresh-cw"
                    label="Refresh"
                    :loading="celebrationsPending"
                    @click="refreshCelebrations()"
                  />
                </div>
                <UAlert
                  v-if="celebrationsError"
                  color="error"
                  variant="subtle"
                  title="Could not load celebrations"
                  :description="celebrationsError.message"
                />
                <div v-else class="grid gap-4 lg:grid-cols-2">
                  <UCard>
                    <template #header>
                      <h2 class="flex items-center gap-2 text-base font-semibold">
                        <UIcon name="i-lucide-cake" class="size-4 text-pink-500" />
                        Birthdays ({{ celebrations.birthdays.length }})
                      </h2>
                    </template>
                    <div
                      v-if="celebrationsPending"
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
                    <EmptyState
                      v-else-if="celebrations.birthdays.length === 0"
                      title="No upcoming birthdays"
                      description="Add dates of birth to member profiles to see birthdays here."
                    />
                    <ul
                      v-else
                      class="divide-y divide-gray-100 text-sm dark:divide-gray-800"
                    >
                      <li
                        v-for="item in celebrations.birthdays"
                        :key="item.id"
                        class="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div class="min-w-0">
                          <NuxtLink
                            v-if="item.href"
                            :to="item.href"
                            class="font-medium text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                          >
                            {{ item.name }}
                          </NuxtLink>
                          <span v-else class="font-medium">{{ item.name }}</span>
                          <p class="text-xs text-gray-500">
                            <template v-if="isLimitedBirthday(item)">
                              {{ birthdayWeekday(item.date) }}
                            </template>
                            <template v-else>
                              {{ formatCelebrationDate(item.date) }}
                              <template v-if="item.turning_age != null">
                                · turns {{ item.turning_age }}
                              </template>
                            </template>
                          </p>
                        </div>
                        <UBadge
                          v-if="!isLimitedBirthday(item)"
                          color="neutral"
                          variant="subtle"
                          class="capitalize"
                        >
                          {{ item.role?.replace('_', ' ') }}
                        </UBadge>
                      </li>
                    </ul>
                  </UCard>

                  <UCard>
                    <template #header>
                      <h2 class="flex items-center gap-2 text-base font-semibold">
                        <UIcon name="i-lucide-heart" class="size-4 text-rose-500" />
                        Anniversaries ({{ celebrations.anniversaries.length }})
                      </h2>
                    </template>
                    <div
                      v-if="celebrationsPending"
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
                    <EmptyState
                      v-else-if="celebrations.anniversaries.length === 0"
                      title="No upcoming anniversaries"
                      description="Anniversaries come from household wedding dates and marriage cases."
                    />
                    <ul
                      v-else
                      class="divide-y divide-gray-100 text-sm dark:divide-gray-800"
                    >
                      <li
                        v-for="item in celebrations.anniversaries"
                        :key="item.id"
                        class="flex items-center justify-between gap-3 py-2.5"
                      >
                        <div class="min-w-0">
                          <NuxtLink
                            v-if="item.href"
                            :to="item.href"
                            class="font-medium text-primary-700 underline-offset-2 hover:underline dark:text-afc-300"
                          >
                            {{ item.title }}
                          </NuxtLink>
                          <span v-else class="font-medium">{{ item.title }}</span>
                          <p class="text-xs text-gray-500">
                            {{ formatCelebrationDate(item.date) }}
                            <template v-if="item.years_married != null">
                              · {{ item.years_married }} year{{
                                item.years_married === 1 ? '' : 's'
                              }}
                              married
                            </template>
                          </p>
                        </div>
                        <UBadge
                          :color="item.source === 'marriage' ? 'info' : 'neutral'"
                          variant="subtle"
                        >
                          {{ item.source === 'marriage' ? 'Marriage case' : 'Household' }}
                        </UBadge>
                      </li>
                    </ul>
                  </UCard>
                </div>
              </div>
            </template>

            <template #announcements>
              <div class="space-y-4">
                <UCard>
                  <template #header>
                    <h2 class="text-base font-semibold">Prepare group announcement</h2>
                  </template>
                  <div class="space-y-4">
                    <div class="grid gap-3 sm:grid-cols-3">
                      <UFormField label="Template">
                        <USelect
                          v-model="announcementForm.template_key"
                          :items="announcementTemplates"
                          class="w-full"
                          @update:model-value="applyAnnouncementTemplate"
                        />
                      </UFormField>
                      <UFormField label="Channel">
                        <USelect
                          v-model="announcementForm.channel"
                          :items="[
                            { label: 'WhatsApp', value: 'whatsapp' },
                            { label: 'SMS', value: 'sms' },
                          ]"
                          class="w-full"
                        />
                      </UFormField>
                      <UFormField label="Audience">
                        <USelect
                          v-model="announcementForm.audience"
                          :items="[
                            { label: 'All members', value: 'members' },
                            { label: 'Leadership only', value: 'leadership' },
                          ]"
                          class="w-full"
                        />
                      </UFormField>
                    </div>
                    <UFormField label="Title">
                      <UInput v-model="announcementForm.title" class="w-full" />
                    </UFormField>
                    <UFormField
                      label="Details"
                      hint="Names of celebrants, date, venue, scripture or other specifics."
                    >
                      <UTextarea
                        v-model="announcementForm.details"
                        :rows="3"
                        class="w-full"
                        placeholder="e.g. Sister Grace delivered a baby boy on Sunday. Mother and child are doing well."
                      />
                    </UFormField>
                    <UFormField
                      label="Message"
                      hint="Use {{name}} for each member's name, {{group_name}} for this group, and {{details}} for the details above."
                    >
                      <UTextarea
                        v-model="announcementForm.body"
                        :rows="7"
                        class="w-full"
                      />
                    </UFormField>
                    <div
                      class="rounded-lg border border-gray-200 bg-gray-50 p-3 dark:border-gray-800 dark:bg-gray-900/50"
                    >
                      <p
                        class="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500"
                      >
                        Preview
                      </p>
                      <p class="whitespace-pre-line text-sm">{{ announcementPreview }}</p>
                    </div>
                    <UAlert
                      v-if="announcementError"
                      color="error"
                      variant="subtle"
                      :description="announcementError"
                    />
                    <div class="flex flex-wrap justify-end gap-2">
                      <UButton
                        color="neutral"
                        variant="outline"
                        icon="i-lucide-copy"
                        :label="copiedId === 'preview' ? 'Copied!' : 'Copy preview'"
                        @click="copyAnnouncement(announcementPreview, 'preview')"
                      />
                      <UButton
                        icon="i-lucide-send"
                        label="Prepare announcement"
                        :loading="announcementSaving"
                        @click="sendAnnouncement"
                      />
                    </div>
                  </div>
                </UCard>

                <UCard v-if="announcementResult">
                  <template #header>
                    <div class="flex flex-wrap items-center justify-between gap-2">
                      <h2 class="text-base font-semibold">
                        Ready for {{ announcementResult.ready_count ?? 0 }} member{{
                          (announcementResult.ready_count ?? 0) === 1 ? '' : 's'
                        }}
                      </h2>
                      <UButton
                        size="xs"
                        color="neutral"
                        variant="outline"
                        icon="i-lucide-copy"
                        :label="
                          copiedId === announcementResult.id ? 'Copied!' : 'Copy message'
                        "
                        @click="
                          copyAnnouncement(
                            announcementResult.recipients?.[0]?.message ??
                              announcementResult.body,
                            announcementResult.id,
                          )
                        "
                      />
                    </div>
                  </template>
                  <p class="mb-3 text-xs text-gray-500">
                    Open WhatsApp for each member to send the personalised message.
                    <span v-if="(announcementResult.missing_phone_count ?? 0) > 0">
                      {{ announcementResult.missing_phone_count }} member(s) have no phone
                      number on record.</span
                    >
                  </p>
                  <ul class="divide-y divide-gray-100 text-sm dark:divide-gray-800">
                    <li
                      v-for="recipient in announcementResult.recipients"
                      :key="recipient.person_id"
                      class="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div class="min-w-0">
                        <p class="font-medium">{{ recipient.name }}</p>
                        <p class="text-xs text-gray-500">
                          {{ recipient.phone || 'No phone number' }}
                        </p>
                      </div>
                      <div class="flex items-center gap-1">
                        <UButton
                          v-if="recipient.whatsapp_url"
                          size="xs"
                          color="success"
                          variant="soft"
                          icon="i-lucide-message-circle"
                          label="WhatsApp"
                          :to="recipient.whatsapp_url"
                          target="_blank"
                        />
                        <UButton
                          size="xs"
                          color="neutral"
                          variant="ghost"
                          icon="i-lucide-copy"
                          :aria-label="`Copy message for ${recipient.name}`"
                          @click="
                            copyAnnouncement(
                              recipient.message,
                              `${announcementResult.id}-${recipient.person_id}`,
                            )
                          "
                        />
                      </div>
                    </li>
                  </ul>
                </UCard>

                <UCard>
                  <template #header>
                    <h2 class="text-base font-semibold">
                      Announcement history ({{ announcements.length }})
                    </h2>
                  </template>
                  <p v-if="announcements.length === 0" class="text-sm text-gray-500">
                    No announcements prepared yet.
                  </p>
                  <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                    <li
                      v-for="announcement in announcements"
                      :key="announcement.id"
                      class="py-4 first:pt-0 last:pb-0"
                    >
                      <div class="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 class="font-medium">
                            {{
                              announcement.title ||
                              templateLabel(announcement.template_key)
                            }}
                          </h3>
                          <p class="text-xs text-gray-500">
                            {{ templateLabel(announcement.template_key) }} ·
                            {{ announcement.channel }} · {{ announcement.audience }} ·
                            {{ announcement.ready_count ?? announcement.recipient_count }}
                            recipient(s) · {{ formatDate(announcement.created_at) }}
                          </p>
                        </div>
                        <UButton
                          size="xs"
                          color="neutral"
                          variant="outline"
                          icon="i-lucide-copy"
                          :label="copiedId === announcement.id ? 'Copied!' : 'Copy'"
                          @click="
                            copyAnnouncement(
                              announcement.recipients?.[0]?.message ?? announcement.body,
                              announcement.id,
                            )
                          "
                        />
                      </div>
                      <p
                        class="mt-2 whitespace-pre-line text-sm text-gray-600 dark:text-gray-300"
                      >
                        {{ announcement.body }}
                      </p>
                      <details
                        v-if="(announcement.recipients ?? []).length > 0"
                        class="mt-2 text-sm"
                      >
                        <summary
                          class="cursor-pointer text-xs font-medium text-primary-700 dark:text-afc-300"
                        >
                          Show WhatsApp links ({{ announcement.recipients?.length }})
                        </summary>
                        <ul class="mt-2 divide-y divide-gray-100 dark:divide-gray-800">
                          <li
                            v-for="recipient in announcement.recipients"
                            :key="`${announcement.id}-${recipient.person_id}`"
                            class="flex items-center justify-between gap-2 py-2"
                          >
                            <span class="min-w-0 truncate">{{ recipient.name }}</span>
                            <UButton
                              v-if="recipient.whatsapp_url"
                              size="xs"
                              color="success"
                              variant="soft"
                              icon="i-lucide-message-circle"
                              label="WhatsApp"
                              :to="recipient.whatsapp_url"
                              target="_blank"
                            />
                          </li>
                        </ul>
                      </details>
                      <p
                        v-if="(announcement.missing_phone_count ?? 0) > 0"
                        class="mt-1 text-xs text-amber-600"
                      >
                        {{ announcement.missing_phone_count }} member(s) have no phone
                        number.
                      </p>
                    </li>
                  </ul>
                </UCard>
              </div>
            </template>

            <template #purse>
              <DepartmentPursePanel
                v-if="department.funds_enabled !== false"
                :department-id="departmentId"
                :department-name="departmentDisplayName"
              />
              <UCard v-else>
                <p class="text-sm text-gray-500">
                  The funds feature is turned off for this group/department.
                  <template v-if="canToggleFunds">
                    Turn it on from the Details panel or the switch below.
                  </template>
                </p>
                <USwitch
                  v-if="canToggleFunds"
                  class="mt-3"
                  :model-value="false"
                  label="Enable funds feature"
                  @update:model-value="setFundsEnabled"
                />
              </UCard>
            </template>

            <template #guides>
              <UCard>
                <template #header>
                  <div class="flex items-center justify-between">
                    <h2 class="text-base font-semibold" tabindex="-1">
                      Guides ({{ guides.length }})
                    </h2>
                    <UButton
                      v-if="canWriteGuides"
                      size="sm"
                      icon="i-lucide-plus"
                      label="New guide"
                      @click="openNewGuide"
                    />
                  </div>
                </template>

                <p class="mb-3 text-sm text-gray-500 dark:text-gray-400">
                  Guides are this department’s how-to documents — arrival times, seating
                  or visit protocol, checklists for event days, who to call when. Leaders
                  write them once; every member can read them here whenever they need the
                  standard way of doing something.
                </p>

                <div
                  v-if="guidesPending"
                  role="status"
                  aria-live="polite"
                  aria-label="Loading"
                  class="flex justify-center py-8"
                >
                  <UIcon
                    name="i-lucide-loader-circle"
                    class="size-5 animate-spin text-gray-400"
                  />
                </div>

                <UAlert
                  v-else-if="guidesError"
                  color="error"
                  variant="subtle"
                  title="Could not load the guides"
                  :description="guidesError.message"
                />
                <EmptyState
                  v-else-if="guides.length === 0"
                  title="No guides yet"
                  description="Guides are ordered instructions for this department. Editors and department leaders can add the first one."
                />

                <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
                  <li
                    v-for="guide in guides"
                    :key="guide.id"
                    class="py-4 first:pt-0 last:pb-0"
                  >
                    <div class="flex items-start justify-between gap-3">
                      <div class="min-w-0">
                        <h3 class="font-medium text-gray-900 dark:text-white">
                          {{ guide.title }}
                        </h3>
                        <p class="text-xs text-gray-500 dark:text-gray-400">
                          Updated {{ formatDate(guide.updated_at) }}
                        </p>
                      </div>
                      <UButton
                        v-if="canWriteGuides"
                        color="neutral"
                        variant="ghost"
                        size="xs"
                        icon="i-lucide-pencil"
                        aria-label="Edit guide"
                        @click="openEditGuide(guide)"
                      />
                    </div>
                    <!-- guideHtml comes from the shared XSS-safe renderer
                      (escape-first, allowlisted tags), never from raw user HTML. -->
                    <!-- eslint-disable-next-line vue/no-v-html -->
                    <div class="markdown-body mt-2 text-sm" v-html="guideHtml(guide)" />
                  </li>
                </ul>
              </UCard>
            </template>
          </UTabs>
        </div>
      </div>

      <UModal
        :dismissible="false"
        :open="showLink"
        title="Link a member"
        description="Search active people, pick a junction role, then link."
        @update:open="showLink = $event"
      >
        <template #body>
          <div class="space-y-4">
            <UFormField label="Role">
              <USelect v-model="linkRole" :items="roleOptions" class="w-full" />
            </UFormField>
            <UFormField
              v-if="isAreaLevelDepartment && lowerDepartmentOptions.length > 0"
              label="Lower-level department"
              hint="Optional — also place this person in their branch/zone unit"
            >
              <USelect
                v-model="linkLowerDept"
                :items="lowerDepartmentOptions"
                placeholder="No lower-level placement"
                class="w-full"
              />
            </UFormField>
            <UInput
              v-model="linkSearch"
              icon="i-lucide-search"
              placeholder="Type at least two letters of a name"
              aria-label="Search people to link"
            />
          </div>
          <div
            v-if="linkPending"
            role="status"
            aria-live="polite"
            aria-label="Loading"
            class="mt-4 flex justify-center py-4"
          >
            <UIcon
              name="i-lucide-loader-circle"
              class="size-5 animate-spin text-gray-400"
            />
          </div>
          <ul
            v-else-if="linkResults.length > 0"
            class="mt-4 divide-y divide-gray-100 dark:divide-gray-800"
          >
            <li
              v-for="person in linkResults"
              :key="person.id"
              class="flex items-center justify-between gap-3 py-2"
            >
              <span class="text-sm">
                {{
                  person.preferred_name ||
                  [person.first_name, person.last_name].filter(Boolean).join(' ')
                }}
              </span>
              <UButton
                size="xs"
                label="Link"
                :disabled="saving"
                @click="linkMember(person.id)"
              />
            </li>
          </ul>
          <p
            v-else-if="linkSearch.trim().length >= 2"
            class="mt-4 text-sm text-gray-500 dark:text-gray-400"
          >
            No matching people outside this department.
          </p>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        :open="showGuideForm"
        :title="editingGuide ? 'Edit guide' : 'New guide'"
        description="Guides are ordered Markdown instructions for this department."
        @update:open="showGuideForm = $event"
      >
        <template #body>
          <div class="space-y-4">
            <UFormField label="Title" required>
              <UInput
                v-model="guideForm.title"
                placeholder="Name the guide"
                aria-label="Guide title"
              />
            </UFormField>
            <MinutesBodyEditor
              v-model="guideForm.body"
              textarea-id="guide-body"
              label="Body"
              hint="Markdown instructions for this department."
              :rows="8"
            />
            <UFormField label="Order" hint="Lower sorts first">
              <UInput
                v-model="guideForm.sort_order"
                type="number"
                min="0"
                max="9999"
                aria-label="Guide sort order"
              />
            </UFormField>
          </div>
          <UAlert
            v-if="guideError"
            class="mt-4"
            color="error"
            variant="subtle"
            :description="guideError"
          />
        </template>
        <template #footer>
          <div class="flex justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showGuideForm = false"
            />
            <UButton label="Save guide" :loading="guideSaving" @click="saveGuide" />
          </div>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        v-model:open="showEditDept"
        title="Edit department"
        description="Name, code, category, placement, description and status. Branch departments appear under their zone and area automatically."
      >
        <template #body>
          <div class="grid gap-3 sm:grid-cols-2">
            <UAlert
              v-if="editDeptError"
              class="sm:col-span-2"
              color="error"
              variant="subtle"
              :description="editDeptError"
            />
            <UFormField label="Name" required>
              <UInput v-model="editDeptForm.name" class="w-full" />
            </UFormField>
            <UFormField label="Category">
              <USelect
                v-model="editDeptForm.department_type"
                :items="categoryOptions"
                class="w-full"
                aria-label="Department category"
              />
            </UFormField>
            <UFormField label="Code">
              <UInput
                v-model="editDeptForm.code"
                class="w-full uppercase"
                aria-label="Department code"
              />
            </UFormField>
            <UFormField
              label="Branch"
              :required="editDeptForm.department_type === 'group'"
              :hint="
                editDeptForm.department_type === 'group'
                  ? 'Groups are branch-based.'
                  : 'Branch departments roll up into their zone and area automatically. Leave area-wide to span the area.'
              "
            >
              <EntitySelect
                v-model="editDeptForm.branch"
                :items="editBranchOptions"
                :placeholder="
                  editDeptForm.department_type === 'group'
                    ? 'Select branch…'
                    : 'Area-wide (no branch)'
                "
                class="w-full"
                aria-label="Department branch"
              />
            </UFormField>
            <UFormField
              v-if="
                editDeptForm.department_type !== 'group' && editDeptForm.branch === ''
              "
              label="Zone"
              hint="Zone placement spans this zone's branches. Leave as no zone for area-wide."
            >
              <EntitySelect
                v-model="editDeptForm.zone"
                :items="editZoneOptions"
                placeholder="No zone (area-wide)"
                class="w-full"
                aria-label="Department zone"
              />
            </UFormField>
            <UFormField
              v-if="
                editDeptForm.department_type !== 'group' &&
                editDeptForm.branch === '' &&
                editDeptForm.zone === ''
              "
              label="Area"
            >
              <EntitySelect
                v-model="editDeptForm.area"
                :items="editAreaOptions"
                placeholder="Select area…"
                class="w-full"
                aria-label="Department area"
              />
            </UFormField>
            <UFormField
              label="Parent department (level above)"
              hint="Link this branch department to its zone department, and that zone department to the area department."
            >
              <EntitySelect
                v-model="editDeptForm.parent_department"
                :items="parentDeptOptions"
                placeholder="No parent department"
                class="w-full"
                aria-label="Parent department"
              />
            </UFormField>
            <UFormField label="Status">
              <USelect
                v-model="editDeptForm.status"
                :items="[
                  { label: 'Active', value: 'active' },
                  { label: 'Inactive', value: 'inactive' },
                ]"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Description" class="sm:col-span-2">
              <UTextarea v-model="editDeptForm.description" class="w-full" :rows="3" />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showEditDept = false"
            />
            <UButton label="Save" :loading="editDeptSaving" @click="saveEditDept" />
          </div>
        </template>
      </UModal>

      <UModal
        :dismissible="false"
        v-model:open="showArchiveDept"
        title="Archive department"
        description="Archiving flips the status to inactive. The row and its member history stay — nothing is deleted."
      >
        <template #body>
          <div class="space-y-4">
            <UAlert
              v-if="archiveError"
              color="error"
              variant="subtle"
              :description="archiveError"
            />
            <UFormField label="Reason (optional)">
              <UInput v-model="archiveReason" class="w-full" />
            </UFormField>
          </div>
        </template>
        <template #footer>
          <div class="flex w-full justify-end gap-2">
            <UButton
              color="neutral"
              variant="ghost"
              label="Cancel"
              @click="showArchiveDept = false"
            />
            <UButton
              color="error"
              label="Archive"
              :loading="archiveSaving"
              @click="confirmArchiveDept"
            />
          </div>
        </template>
      </UModal>
    </template>
  </div>
</template>
