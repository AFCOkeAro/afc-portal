<script setup lang="ts">
import { COLLECTIONS, LEAVE_TYPES, workingDaysBetween } from '@afc/shared'
import type { LeaveType } from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'

/**
 * Leave (Dec 2026 rename of Time Off): Requests and Approvals remain on
 * one merged surface. Balances are no longer entered manually per person —
 * the Balances tab sets the global leave duration and department group
 * duration overrides, and auto-creates/updates leave_balances for active
 * people. Leave days count all calendar days including weekends and public
 * holidays.
 *
 * Requests tab: answers "my leave status", so Mine is the default —
 * `?mine=0` opts into the wider scoped view. Filing stamps the session
 * user as the requester server-side (no client user id, no client day
 * count); an optional person link covers HR filing on behalf. Pending-only
 * edit modal via the existing PATCH (server enforces pending + requester
 * + date order and audits the edit). Names resolve route-side; avatars
 * render initials until person photos land (AFC-864 wire point).
 *
 * Approvals tab: the deciding-officer queue — the same endpoint with no
 * `mine` filter — gated on the update grant; everyone else sees a
 * restricted notice, never the queue. Decisions (approved/rejected) stamp
 * decided_by/at from the session and write the audit row.
 *
 * Tab is `?tab=` so each tab deep-links (events detail precedent); the old
 * `/annual-leave` route redirects to `?tab=requests` so bookmarks keep
 * working.
 */
definePageMeta({ middleware: 'staff' })

const api = useApi()
const { confirm: confirmAction } = useConfirmDialog()
const permissions = usePermissions()
const route = useRoute()
const router = useRouter()
const { personById } = usePersonSearch()
const auth = useAuth()
const { data: departmentsData } = await useAsyncData('leave-departments', () =>
  api.get<{ data: Array<{ id: string; name: string }> }>('/api/departments', {
    query: { limit: 200 },
  }),
)

const TABS = [
  { id: 'balances', label: 'Balances', icon: 'i-lucide-wallet' },
  { id: 'requests', label: 'Requests', icon: 'i-lucide-inbox' },
  { id: 'approvals', label: 'Approvals', icon: 'i-lucide-check-check' },
] as const

type TabId = (typeof TABS)[number]['id']

const canManage = computed(() => permissions.can(COLLECTIONS.leaveBalances, 'create'))
const canSeeBalances = computed(() => permissions.can(COLLECTIONS.leaveBalances, 'read'))
const canCreate = computed(() => permissions.can(COLLECTIONS.leaveRequests, 'create'))
const canSeeRequests = computed(() => permissions.can(COLLECTIONS.leaveRequests, 'read'))
/** Approvals tab is defence in depth: deciding officers hold the update
 *  grant; everyone else sees a restricted notice, never the queue. */
const canApprove = computed(() => permissions.can(COLLECTIONS.leaveRequests, 'update'))

interface LeaveBalance {
  id: string
  person: string | null
  name: string | null
  year: number
  allowance_days: number
  used_days: number | null
  remaining_days: number | null
}

const yearFilter = ref(String(new Date().getFullYear()))
const balances = ref<LeaveBalance[]>([])
const balancesPending = ref(false)
const balancesError = ref('')
const balanceError = ref('')
const balanceNotice = ref('')
interface LeaveSettings {
  default_days: number
  rules: Array<{
    id: string
    department: string
    department_name?: string | null
    allowance_days: number
  }>
}
const leaveSettings = ref<LeaveSettings>({ default_days: 21, rules: [] })
const globalDays = ref('21')
const groupDept = ref('')
const groupDays = ref('21')
const settingsSaving = ref(false)
const groupSaving = ref(false)
const departmentOptions = computed(() =>
  (departmentsData.value?.data ?? []).map((row) => ({
    label: row.name,
    value: row.id,
  })),
)
const calcStart = ref('')
const calcEnd = ref('')

const yearItems = computed(() => {
  const current = new Date().getFullYear()
  return [current - 1, current + 1].map((year) => ({
    label: String(year),
    value: String(year),
  }))
})

/** Working days in the calculator range, null until both dates parse. */
const calcDays = computed(() => {
  if (calcStart.value === '' || calcEnd.value === '') return null
  return workingDaysBetween(calcStart.value, calcEnd.value)
})

async function loadBalances(): Promise<void> {
  balancesPending.value = true
  balancesError.value = ''
  try {
    const res = await api.get<{ data: LeaveBalance[] }>('/api/leave-balances', {
      query: yearFilter.value === '' ? {} : { year: yearFilter.value },
    })
    balances.value = res.data ?? []
  } catch (cause) {
    balancesError.value =
      (cause as { message?: string }).message ?? 'Could not load allowances'
  } finally {
    balancesPending.value = false
  }
}

async function loadSettings(): Promise<void> {
  try {
    const res = await api.get<{ data: LeaveSettings }>('/api/leave-settings')
    leaveSettings.value = res.data ?? { default_days: 21, rules: [] }
    globalDays.value = String(leaveSettings.value.default_days ?? 21)
  } catch (cause) {
    balanceError.value =
      (cause as { message?: string }).message ?? 'Could not load leave settings'
  }
}

async function saveGlobal(): Promise<void> {
  balanceError.value = ''
  balanceNotice.value = ''
  const days = Number(globalDays.value)
  if (!Number.isFinite(days) || days < 0) {
    balanceError.value = 'Enter a valid number of leave days.'
    return
  }
  settingsSaving.value = true
  try {
    const res = await api.post<{
      data: {
        default_days: number
        year: number
        synced: { created: number; updated: number; people: number }
      }
    }>('/api/leave-settings', {
      default_days: days,
      year: Number(yearFilter.value),
    })
    balanceNotice.value = `Global duration ${res.data.default_days} days applied — ${res.data.synced.created} new balance(s), ${res.data.synced.updated} updated.`
    await Promise.all([loadSettings(), loadBalances()])
  } catch (cause) {
    balanceError.value =
      (cause as { message?: string }).message ?? 'Could not apply the global duration'
  } finally {
    settingsSaving.value = false
  }
}

async function applyGroup(): Promise<void> {
  balanceError.value = ''
  balanceNotice.value = ''
  if (!groupDept.value) {
    balanceError.value = 'Choose a department first.'
    return
  }
  const days = Number(groupDays.value)
  if (!Number.isFinite(days) || days < 0) {
    balanceError.value = 'Enter a valid number of leave days.'
    return
  }
  groupSaving.value = true
  try {
    const res = await api.post<{
      data: {
        rule: { department_name?: string | null; department: string }
        synced: { created: number; updated: number; people: number }
      }
    }>('/api/leave-settings/groups', {
      department: groupDept.value,
      allowance_days: days,
      year: Number(yearFilter.value),
    })
    balanceNotice.value = `Department duration ${days} days applied — ${res.data.synced.created} new balance(s), ${res.data.synced.updated} updated.`
    await Promise.all([loadSettings(), loadBalances()])
  } catch (cause) {
    balanceError.value =
      (cause as { message?: string }).message ?? 'Could not apply the department duration'
  } finally {
    groupSaving.value = false
  }
}

async function removeGroupRule(id: string): Promise<void> {
  balanceError.value = ''
  balanceNotice.value = ''
  try {
    await api.remove(`/api/leave-settings/groups/${id}`, {
      query: { year: yearFilter.value },
    })
    balanceNotice.value = 'Department rule removed; members now use the global duration.'
    await Promise.all([loadSettings(), loadBalances()])
  } catch (cause) {
    balanceError.value =
      (cause as { message?: string }).message ?? 'Could not remove that department rule'
  }
}

interface LeaveRow {
  id: string
  leave_type: string
  start_date: string
  end_date: string
  reason?: string | null
  status: string
  approval_stage?: 'zonal' | 'area' | null
  stage_label?: string
  requester_name: string | null
  requester_photo: string | null
  can_edit: boolean
  can_decide?: boolean
  can_delete?: boolean
}

const TYPE_LABELS: Record<string, string> = {
  annual: 'Annual',
  sick: 'Sick',
  other: 'Other',
}

function typeLabel(type: string): string {
  return TYPE_LABELS[type] ?? type
}

function statusColor(status: string): string {
  if (status === 'approved') return 'success'
  if (status === 'rejected') return 'error'
  return 'warning'
}
function statusLabel(row: LeaveRow): string {
  if (row.stage_label) return row.stage_label
  if (row.status === 'pending') return 'Awaiting zonal pastor'
  if (row.status === 'pending_area') return 'Awaiting area approval'
  if (row.status === 'approved') return 'Approved'
  if (row.status === 'rejected') return 'Rejected'
  return row.status
}

/** Table columns (board Dec 2026): toggleable on both leave tables
 *  (my requests + approvals queue share one column set). */
const leaveColumns: TableColumnDef<LeaveRow>[] = [
  { key: 'requester', label: 'Requester', value: (r) => r.requester_name ?? '' },
  { key: 'type', label: 'Type', value: (r) => r.leave_type ?? '' },
  { key: 'dates', label: 'Dates', value: (r) => dateRange(r) },
  { key: 'status', label: 'Status', value: (r) => r.status ?? '' },
  { key: 'reason', label: 'Reason', value: (r) => r.reason ?? '' },
]
const {
  visibleKeys: leaveVisibleKeys,
  orderedVisibleColumns: leaveVisibleColumns,
  isVisible: leaveColumnVisible,
} = useColumnVisibility('time-off', leaveColumns)

/** Export the loaded filtered set with the visible columns. */
function exportLeaveCsv(rowsToExport: LeaveRow[], suffix: string): void {
  const cols: TableColumnDef<LeaveRow>[] = leaveVisibleColumns.value
  downloadCsv(
    `leave-requests-${suffix}-${new Date().toISOString().slice(0, 10)}.csv`,
    cols.map((c) => c.label),
    rowsToExport.map((r) => cols.map((c) => c.value?.(r) ?? '')),
  )
}

function dateRange(row: LeaveRow): string {
  return row.start_date === row.end_date
    ? row.start_date
    : `${row.start_date} → ${row.end_date}`
}

function rowDays(row: LeaveRow): number | null {
  return workingDaysBetween(row.start_date, row.end_date)
}

/** Drill-down contract: Requests answers "my leave status", so Mine is
 *  the default — `?mine=0` opts into the wider scoped view. */
function queryParam(name: string): string | null {
  const value = route.query[name]
  return typeof value === 'string' && value.length > 0 ? value : null
}
const mine = ref(queryParam('mine') !== '0')
const requestStatus = ref(queryParam('status') ?? 'all')
const requestSearch = ref('')
const approvalStatus = ref('open')

/** Same-page query sync (tasks ?mine= pattern, default inverted to Mine). */
watch(
  () => route.query,
  (next: typeof route.query) => {
    mine.value = next.mine !== '0'
    requestStatus.value =
      typeof next.status === 'string' && next.status.length > 0 ? next.status : 'all'
  },
)

const requestsQuery = computed(() => ({
  ...(requestStatus.value !== 'all' ? { status: requestStatus.value } : {}),
  ...(mine.value ? { mine: '1' } : {}),
}))

const requests = ref<LeaveRow[]>([])
const requestsPending = ref(false)
const requestsError = ref('')

/** Requester-name search across both tabs (server already scope-filters). */
const filteredRequests = computed(() => {
  const term = requestSearch.value.trim().toLowerCase()
  if (!term) return requests.value
  return requests.value.filter((row: LeaveRow) =>
    String(row.requester_name ?? '')
      .toLowerCase()
      .includes(term),
  )
})
const filteredApprovals = computed(() => {
  const term = requestSearch.value.trim().toLowerCase()
  if (!term) return approvals.value
  return approvals.value.filter((row: LeaveRow) =>
    String(row.requester_name ?? '')
      .toLowerCase()
      .includes(term),
  )
})

const approvalsQuery = computed(() => ({
  ...(approvalStatus.value !== 'all' ? { status: approvalStatus.value } : {}),
}))

const approvals = ref<LeaveRow[]>([])
const approvalsPending = ref(false)
const approvalsError = ref('')
const actionError = ref('')
const decidingId = ref<string | null>(null)
const leaveDeletingId = ref<string | null>(null)

const statusOptions = [
  { label: 'All statuses', value: 'all' },
  { label: 'Open (awaiting decision)', value: 'open' },
  { label: 'Awaiting zonal pastor', value: 'pending' },
  { label: 'Awaiting area approval', value: 'pending_area' },
  { label: 'Approved', value: 'approved' },
  { label: 'Rejected', value: 'rejected' },
]

const leaveTypeOptions = (LEAVE_TYPES as readonly string[]).map((type) => ({
  label: typeLabel(type),
  value: type,
}))

async function loadRequests(): Promise<void> {
  requestsPending.value = true
  requestsError.value = ''
  try {
    const res = await api.get<{ data: LeaveRow[] }>('/api/leave-requests', {
      query: requestsQuery.value,
    })
    requests.value = res.data ?? []
  } catch (cause) {
    requestsError.value =
      (cause as { message?: string }).message ?? 'Could not load requests'
  } finally {
    requestsPending.value = false
  }
}

async function loadApprovals(): Promise<void> {
  if (!canApprove.value) {
    approvals.value = []
    return
  }
  approvalsPending.value = true
  approvalsError.value = ''
  try {
    const res = await api.get<{ data: LeaveRow[] }>('/api/leave-requests', {
      query: approvalsQuery.value,
    })
    approvals.value = res.data ?? []
  } catch (cause) {
    approvalsError.value =
      (cause as { message?: string }).message ?? 'Could not load the approvals queue'
  } finally {
    approvalsPending.value = false
  }
}

/* Balance preview (AFC-854 phase 2): allowance, used and the cost of the
 * draft dates, so a request is filed with eyes open. Unknown until a person
 * link and both dates are chosen. */
interface PastorOption {
  id: string
  name: string
  branch: string | null
  branch_name: string | null
}
const pastorOptions = ref<PastorOption[]>([])
const pastorsLoading = ref(false)

async function loadPastors(): Promise<void> {
  if (!canCreate.value) {
    pastorOptions.value = []
    return
  }
  pastorsLoading.value = true
  try {
    const res = await api.get<{ data: PastorOption[] }>('/api/leave-requests/pastors')
    pastorOptions.value = res.data ?? []
  } catch {
    pastorOptions.value = []
  } finally {
    pastorsLoading.value = false
  }
}

const previewBalance = ref<{
  allowance: number
  used: number | null
} | null>(null)
const previewPending = ref(false)

const newRequest = ref({
  person: '',
  branch: '',
  start_date: '',
  end_date: '',
  leave_type: 'annual',
  reason: '',
})

onMounted(() => {
  const user = auth.user.value as { branchId?: string; branchIds?: string[] } | null
  if (user?.branchId) newRequest.value.branch = user.branchId
  else if (Array.isArray(user?.branchIds) && user.branchIds.length === 1)
    newRequest.value.branch = user.branchIds[0] as string
  void loadPastors()
})

watch(
  () => newRequest.value.person,
  (personId: string) => {
    const pastor = pastorOptions.value.find((row: PastorOption) => row.id === personId)
    if (pastor?.branch) {
      newRequest.value.branch = pastor.branch
      return
    }
    const hit = personById.value.get(personId)
    if (hit && 'branch' in hit && hit.branch) newRequest.value.branch = String(hit.branch)
  },
)
const requestSaving = ref(false)
const requestError = ref('')

const previewDays = computed(() => {
  if (newRequest.value.start_date === '' || newRequest.value.end_date === '') return null
  return workingDaysBetween(newRequest.value.start_date, newRequest.value.end_date)
})

async function loadPreview(): Promise<void> {
  previewBalance.value = null
  if (newRequest.value.person === '' || newRequest.value.start_date === '') return
  const year = newRequest.value.start_date.slice(0, 4)
  previewPending.value = true
  try {
    const res = await api.get<{ data: Array<Record<string, unknown>> }>(
      '/api/leave-balances',
      {
        query: { person: newRequest.value.person, year },
      },
    )
    const row = (res.data ?? [])[0]
    previewBalance.value = row
      ? {
          allowance: Number(row.allowance_days ?? 0),
          used: row.used_days === null ? null : Number(row.used_days),
        }
      : { allowance: 0, used: null }
  } catch {
    previewBalance.value = null
  } finally {
    previewPending.value = false
  }
}

watch(
  () => [newRequest.value.person, newRequest.value.start_date],
  () => {
    void loadPreview()
  },
)

async function createRequest(): Promise<void> {
  if (newRequest.value.person === '') {
    requestError.value = 'Choose the Pastor this leave request is for.'
    return
  }
  if (newRequest.value.start_date === '' || newRequest.value.end_date === '') {
    requestError.value = 'Give the leave a start and an end date.'
    return
  }
  if (newRequest.value.reason.trim() === '') {
    requestError.value = 'Give a reason for the leave.'
    return
  }
  requestSaving.value = true
  requestError.value = ''
  try {
    await api.post('/api/leave-requests', {
      ...(newRequest.value.branch === '' ? {} : { branch: newRequest.value.branch }),
      requester_person: newRequest.value.person,
      start_date: newRequest.value.start_date,
      end_date: newRequest.value.end_date,
      leave_type: newRequest.value.leave_type,
      reason: newRequest.value.reason.trim(),
    })
    newRequest.value = {
      person: '',
      branch: newRequest.value.branch,
      start_date: '',
      end_date: '',
      leave_type: 'annual',
      reason: '',
    }
    await loadRequests()
  } catch (cause) {
    requestError.value =
      (cause as { message?: string }).message ?? 'Could not file the request'
  } finally {
    requestSaving.value = false
  }
}

async function decide(id: string, status: 'approved' | 'rejected'): Promise<void> {
  if (decidingId.value) return
  decidingId.value = id
  actionError.value = ''
  try {
    await api.patch(`/api/leave-requests/${id}`, { status })
    await loadApprovals()
    await loadRequests()
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not record the decision'
  } finally {
    decidingId.value = null
  }
}

async function deleteLeave(row: LeaveRow): Promise<void> {
  const ok = await confirmAction({
    title: 'Delete leave request?',
    message: `Delete this leave request for ${row.requester_name ?? 'this Pastor'}? This cannot be undone.`,
    confirmLabel: 'Delete request',
  })
  if (!ok) return
  if (leaveDeletingId.value) return
  leaveDeletingId.value = row.id
  actionError.value = ''
  try {
    await api.remove(`/api/leave-requests/${row.id}`)
    await Promise.all([loadApprovals(), loadRequests()])
  } catch (cause) {
    actionError.value =
      (cause as { message?: string }).message ?? 'Could not delete the leave request'
  } finally {
    leaveDeletingId.value = null
  }
}

/** Edit modal: pending rows only, requester-owned (server is truth). */
const editing = ref<LeaveRow | null>(null)
const editForm = ref({
  leave_type: 'annual' as LeaveType | string,
  start_date: '',
  end_date: '',
  reason: '',
})
const editError = ref('')
const saving = ref(false)

function openEdit(row: LeaveRow) {
  editing.value = row
  editError.value = ''
  editForm.value = {
    leave_type: row.leave_type,
    start_date: row.start_date,
    end_date: row.end_date,
    reason: row.reason ?? '',
  }
}

async function saveEdit() {
  if (!editing.value) return
  editError.value = ''
  if (editForm.value.start_date > editForm.value.end_date) {
    editError.value = 'The end date must be on or after the start date.'
    return
  }
  saving.value = true
  try {
    await api.patch(`/api/leave-requests/${editing.value.id}`, {
      leave_type: editForm.value.leave_type,
      start_date: editForm.value.start_date,
      end_date: editForm.value.end_date,
      reason: editForm.value.reason,
    })
    editing.value = null
    await loadRequests()
  } catch (cause) {
    editError.value =
      (cause as { message?: string }).message ?? 'Could not save the changes'
  } finally {
    saving.value = false
  }
}

const shownTabs = computed<(typeof TABS)[number][]>(() =>
  TABS.filter((entry) =>
    entry.id === 'balances' ? canSeeBalances.value : canSeeRequests.value,
  ),
)

/** Active tab from `?tab=`, falling back to the first visible tab. */
const tab = computed<TabId>(() => {
  const raw = route.query.tab
  const value = Array.isArray(raw) ? raw[0] : raw
  return shownTabs.value.some((entry: (typeof TABS)[number]) => entry.id === value)
    ? (value as TabId)
    : (shownTabs.value[0]?.id ?? 'balances')
})

function goTab(next: TabId): void {
  void router.replace({ query: { ...route.query, tab: next } })
}

onMounted(() => {
  void loadBalances()
  void loadSettings()
  void loadRequests()
  void loadApprovals()
})

watch(yearFilter, () => {
  void loadBalances()
})

watch([requestsQuery, canSeeRequests], () => {
  void loadRequests()
})

watch([approvalsQuery, canApprove], () => {
  void loadApprovals()
})
</script>

<template>
  <div>
    <PageHeader
      title="Leave"
      description="Pastor leave requests and approvals, with balances auto-created from a global or department duration. Leave days include weekends and public holidays."
    />
    <SectionHubTabs group="office" active="/leave" />
    <!-- Tabs (AFC-896): one section, `?tab=` deep-links (events detail precedent). -->
    <nav aria-label="Leave sections" class="mt-4">
      <div
        class="flex gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
      >
        <button
          v-for="entry in shownTabs"
          :key="entry.id"
          type="button"
          :aria-current="tab === entry.id ? 'page' : undefined"
          :class="[
            'flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2.5 text-sm',
            tab === entry.id
              ? 'bg-primary-950 font-medium text-white'
              : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800',
          ]"
          @click="goTab(entry.id)"
        >
          <UIcon :name="entry.icon" class="size-4" />{{ entry.label }}
        </button>
      </div>
    </nav>

    <!-- BALANCES (Dec 2026): auto-created from global/department duration -->
    <section v-if="tab === 'balances'" aria-label="Leave balances" class="mt-4">
      <div class="flex flex-wrap items-end gap-2">
        <UFormField label="Year" class="w-40">
          <USelect v-model="yearFilter" :items="yearItems" class="w-full" />
        </UFormField>
      </div>
      <UAlert
        v-if="balanceError"
        class="mt-3"
        color="error"
        variant="subtle"
        title="Leave settings error"
        :description="balanceError"
      />
      <UAlert
        v-if="balanceNotice"
        class="mt-3"
        color="success"
        variant="subtle"
        :title="balanceNotice"
      />

      <div class="mt-4 grid gap-3 lg:grid-cols-2">
        <UCard v-if="canManage">
          <template #header>
            <h3 class="font-semibold">Global leave duration</h3>
          </template>
          <p class="text-xs text-gray-500 dark:text-gray-400">
            Set days per year for every active person in your scope. Applying creates
            missing balances and updates allowances for {{ yearFilter }} — no manual entry
            per person. Department rules below override this.
          </p>
          <div class="mt-3 flex flex-wrap items-end gap-2">
            <UFormField label="Days per year" class="w-40">
              <UInput
                v-model="globalDays"
                type="number"
                min="0"
                class="w-full"
                aria-label="Global leave days per year"
              />
            </UFormField>
            <UButton
              icon="i-lucide-save"
              label="Save & auto-create balances"
              :loading="settingsSaving"
              @click="saveGlobal"
            />
          </div>
          <p class="mt-2 text-xs text-gray-500">
            Current global duration: {{ leaveSettings.default_days }} days
          </p>
        </UCard>

        <UCard v-if="canManage">
          <template #header>
            <h3 class="font-semibold">Group leave duration (department)</h3>
          </template>
          <p class="text-xs text-gray-500 dark:text-gray-400">
            Override the global duration for a department; active members get balances
            created/updated automatically.
          </p>
          <div class="mt-3 grid gap-2 sm:grid-cols-[1fr_120px_auto]">
            <UFormField label="Department">
              <EntitySelect
                v-model="groupDept"
                :items="departmentOptions"
                placeholder="Select department…"
                class="w-full"
              />
            </UFormField>
            <UFormField label="Days">
              <UInput v-model="groupDays" type="number" min="0" class="w-full" />
            </UFormField>
            <UButton
              class="self-end"
              icon="i-lucide-users"
              label="Apply to department"
              :loading="groupSaving"
              :disabled="!groupDept"
              @click="applyGroup"
            />
          </div>
          <ul
            v-if="leaveSettings.rules.length > 0"
            class="mt-3 divide-y divide-gray-100 text-sm dark:divide-gray-800"
          >
            <li
              v-for="rule in leaveSettings.rules"
              :key="rule.id"
              class="flex items-center justify-between gap-2 py-2"
            >
              <span>
                {{ rule.department_name || rule.department }} ·
                <strong>{{ rule.allowance_days }} days</strong>
              </span>
              <UButton
                size="xs"
                color="neutral"
                variant="ghost"
                icon="i-lucide-x"
                :aria-label="`Remove rule for ${rule.department_name || rule.department}`"
                @click="removeGroupRule(rule.id)"
              />
            </li>
          </ul>
        </UCard>
      </div>

      <UCard class="mt-4">
        <template #header>
          <h3 class="font-semibold">Auto-created leave balances — {{ yearFilter }}</h3>
        </template>
        <p
          v-if="balancesPending"
          role="status"
          aria-live="polite"
          class="text-sm text-gray-500"
        >
          Loading leave balances…
        </p>
        <p v-else-if="balancesError !== ''" class="text-sm text-red-600">
          {{ balancesError }}
        </p>
        <EmptyState
          v-else-if="balances.length === 0"
          title="No balances yet"
          description="Set a global or department leave duration above to auto-create balances."
        />
        <ul v-else class="divide-y divide-gray-100 dark:divide-gray-800">
          <li
            v-for="row in balances"
            :key="row.id"
            class="flex items-center gap-2 rounded-lg px-1 py-2 text-sm"
          >
            <span class="min-w-0 flex-1 truncate font-medium">{{
              row.name ?? 'Unknown'
            }}</span>
            <UBadge color="neutral" variant="subtle">{{ row.year }}</UBadge>
            <span class="text-gray-600 dark:text-gray-400"
              >{{ row.allowance_days }} allowed</span
            >
            <span v-if="row.used_days !== null" class="text-gray-600 dark:text-gray-400"
              >{{ row.used_days }} used &middot; {{ row.remaining_days }} left</span
            >
            <span v-else class="text-xs text-gray-400">used n/a</span>
          </li>
        </ul>
      </UCard>

      <UCard class="mt-4">
        <template #header>
          <h3 class="font-semibold">Leave days calculator</h3>
          <p class="mt-1 text-xs text-gray-500">
            Counts all calendar days including weekends and public holidays.
          </p>
        </template>
        <div class="grid gap-2 sm:grid-cols-2">
          <UFormField label="Start">
            <UInput v-model="calcStart" type="date" class="w-full" />
          </UFormField>
          <UFormField label="End">
            <UInput v-model="calcEnd" type="date" class="w-full" />
          </UFormField>
        </div>
        <p class="mt-3 text-sm">
          <span v-if="calcDays === null" class="text-gray-500">Pick both dates.</span>
          <span v-else class="font-semibold">{{ calcDays }} days</span>
        </p>
      </UCard>
    </section>

    <!-- REQUESTS: Mine-default, avatars + names, pending-row edit -->
    <section v-else-if="tab === 'requests'" aria-label="Leave requests" class="mt-4">
      <UCard>
        <div class="grid gap-3 lg:grid-cols-[220px_220px_1fr_auto]">
          <USelect
            v-model="requestStatus"
            :items="statusOptions"
            class="w-full"
            aria-label="Filter by status"
          />
          <UInput
            v-model="requestSearch"
            placeholder="Search requester…"
            class="w-full"
            aria-label="Search requester"
          />
          <UCheckbox v-model="mine" label="Mine only" name="mine" />
        </div>

        <div class="mt-4 flex flex-wrap justify-end gap-2">
          <ColumnVisibilityMenu v-model="leaveVisibleKeys" :columns="leaveColumns" />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-download"
            label="Export CSV"
            aria-label="Export filtered leave requests as CSV"
            @click="exportLeaveCsv(filteredRequests, 'mine')"
          />
        </div>

        <div
          v-if="requestsPending"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="mt-8 flex justify-center py-10"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>

        <EmptyState
          v-else-if="requests.length === 0"
          title="No leave requests match these filters"
          description="Requests you make will appear here with their current status."
        />

        <div v-else class="mt-4 overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th v-if="leaveColumnVisible('requester')" class="px-3 py-2 font-medium">
                  Requester
                </th>
                <th v-if="leaveColumnVisible('type')" class="px-3 py-2 font-medium">
                  Type
                </th>
                <th v-if="leaveColumnVisible('dates')" class="px-3 py-2 font-medium">
                  Dates
                </th>
                <th v-if="leaveColumnVisible('status')" class="px-3 py-2 font-medium">
                  Status
                </th>
                <th v-if="leaveColumnVisible('reason')" class="px-3 py-2 font-medium">
                  Reason
                </th>
                <th class="px-3 py-2"><span class="sr-only">Edit</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="row in filteredRequests"
                :key="row.id"
                class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
              >
                <td v-if="leaveColumnVisible('requester')" class="px-3 py-3">
                  <span class="flex items-center gap-2">
                    <PersonAvatar
                      :name="row.requester_name"
                      :photo="row.requester_photo"
                    />
                    <span class="font-medium text-gray-900 dark:text-white">
                      {{ row.requester_name ?? '—' }}
                    </span>
                  </span>
                </td>
                <td
                  v-if="leaveColumnVisible('type')"
                  class="px-3 py-3 capitalize text-gray-600 dark:text-gray-300"
                >
                  {{ row.leave_type }}
                </td>
                <td
                  v-if="leaveColumnVisible('dates')"
                  class="px-3 py-3 text-gray-600 tabular-nums dark:text-gray-300"
                >
                  {{ dateRange(row) }}
                  <span v-if="rowDays(row) !== null" class="text-gray-400"
                    >({{ rowDays(row) }}d)</span
                  >
                </td>
                <td v-if="leaveColumnVisible('status')" class="px-3 py-3">
                  <UBadge :color="statusColor(row.status)" variant="subtle">
                    {{ statusLabel(row) }}
                  </UBadge>
                </td>
                <td
                  v-if="leaveColumnVisible('reason')"
                  class="max-w-64 truncate px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ row.reason ?? '—' }}
                </td>
                <td class="px-3 py-3 text-right">
                  <UButton
                    v-if="row.can_edit"
                    color="neutral"
                    variant="ghost"
                    size="xs"
                    icon="i-lucide-pencil"
                    aria-label="Edit request"
                    @click="openEdit(row)"
                  />
                  <UButton
                    v-if="row.can_delete"
                    color="error"
                    variant="ghost"
                    size="xs"
                    icon="i-lucide-trash-2"
                    aria-label="Delete request"
                    :loading="leaveDeletingId === row.id"
                    :disabled="leaveDeletingId !== null"
                    @click="deleteLeave(row)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="requestsError !== ''" class="mt-3 text-sm text-red-600">
          {{ requestsError }}
        </p>
      </UCard>

      <UCard v-if="canCreate" class="mt-4">
        <template #header>
          <h3 class="font-semibold">Submit leave request for Pastors</h3>
          <p class="mt-1 text-xs text-gray-500">
            Individual self-service leave requests are disabled. Choose the Pastor the
            leave is for; the filing officer is stamped from your session. Day counts are
            computed over all calendar days including weekends and public holidays, never
            typed.
          </p>
        </template>
        <div class="grid gap-2 sm:grid-cols-2">
          <UFormField label="Pastor" class="sm:col-span-2">
            <USelect
              v-model="newRequest.person"
              :items="
                pastorOptions.map((pastor: PastorOption) => ({
                  label: pastor.branch_name
                    ? `${pastor.name} · ${pastor.branch_name}`
                    : pastor.name,
                  value: pastor.id,
                }))
              "
              placeholder="Select a Pastor…"
              :loading="pastorsLoading"
              class="w-full"
              aria-label="Pastor for this leave request"
            />
          </UFormField>
          <UFormField label="Start date">
            <UInput v-model="newRequest.start_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="End date">
            <UInput v-model="newRequest.end_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Type">
            <USelect
              v-model="newRequest.leave_type"
              :items="leaveTypeOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Reason">
            <UInput v-model="newRequest.reason" placeholder="Required" class="w-full" />
          </UFormField>
        </div>
        <p v-if="previewPending" class="mt-3 text-sm text-gray-500">Checking balance…</p>
        <p
          v-else-if="previewBalance && previewDays !== null"
          class="mt-3 text-sm text-gray-600 dark:text-gray-400"
        >
          Balance: {{ previewBalance.allowance }} allowed<template
            v-if="previewBalance.used !== null"
          >
            · {{ previewBalance.used }} used</template
          >
          · this request {{ previewDays }} working day<template v-if="previewDays !== 1"
            >s</template
          ><template v-if="previewBalance.used !== null">
            → {{ previewBalance.allowance - previewBalance.used - previewDays }} left
            after</template
          >.
        </p>
        <UButton
          class="mt-3"
          label="Submit Pastor leave request"
          icon="i-lucide-plus"
          :loading="requestSaving"
          @click="createRequest"
        />
        <p v-if="requestError !== ''" class="mt-2 text-sm text-red-600">
          {{ requestError }}
        </p>
      </UCard>
    </section>

    <!-- APPROVALS: update-grant queue, restricted notice otherwise -->
    <section v-else-if="tab === 'approvals'" aria-label="Leave approvals" class="mt-4">
      <UCard v-if="canApprove">
        <div class="grid gap-3 lg:grid-cols-[220px_220px_1fr_auto]">
          <USelect
            v-model="approvalStatus"
            :items="statusOptions"
            class="w-full"
            aria-label="Filter by status"
          />
        </div>

        <div class="mt-4 flex flex-wrap justify-end gap-2">
          <ColumnVisibilityMenu v-model="leaveVisibleKeys" :columns="leaveColumns" />
          <UButton
            color="neutral"
            variant="outline"
            icon="i-lucide-download"
            label="Export CSV"
            aria-label="Export filtered approval queue as CSV"
            @click="exportLeaveCsv(filteredApprovals, 'approvals')"
          />
        </div>

        <div
          v-if="approvalsPending"
          role="status"
          aria-live="polite"
          aria-label="Loading"
          class="mt-8 flex justify-center py-10"
        >
          <UIcon
            name="i-lucide-loader-circle"
            class="size-6 animate-spin text-gray-400"
          />
        </div>

        <EmptyState
          v-else-if="approvals.length === 0"
          title="The approvals queue is clear"
          description="Pending requests in your scope will appear here for decision."
        />

        <div v-else class="mt-4 overflow-x-auto">
          <table class="min-w-full divide-y divide-gray-200 text-sm dark:divide-gray-800">
            <thead>
              <tr
                class="text-left text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400"
              >
                <th v-if="leaveColumnVisible('requester')" class="px-3 py-2 font-medium">
                  Requester
                </th>
                <th v-if="leaveColumnVisible('type')" class="px-3 py-2 font-medium">
                  Type
                </th>
                <th v-if="leaveColumnVisible('dates')" class="px-3 py-2 font-medium">
                  Dates
                </th>
                <th v-if="leaveColumnVisible('status')" class="px-3 py-2 font-medium">
                  Status
                </th>
                <th v-if="leaveColumnVisible('reason')" class="px-3 py-2 font-medium">
                  Reason
                </th>
                <th class="px-3 py-2"><span class="sr-only">Decide</span></th>
              </tr>
            </thead>
            <tbody class="divide-y divide-gray-100 dark:divide-gray-800">
              <tr
                v-for="row in filteredApprovals"
                :key="row.id"
                class="hover:bg-gray-50 dark:hover:bg-gray-900/60"
              >
                <td v-if="leaveColumnVisible('requester')" class="px-3 py-3">
                  <span class="flex items-center gap-2">
                    <PersonAvatar
                      :name="row.requester_name"
                      :photo="row.requester_photo"
                    />
                    <span class="font-medium text-gray-900 dark:text-white">
                      {{ row.requester_name ?? '—' }}
                    </span>
                  </span>
                </td>
                <td
                  v-if="leaveColumnVisible('type')"
                  class="px-3 py-3 capitalize text-gray-600 dark:text-gray-300"
                >
                  {{ row.leave_type }}
                </td>
                <td
                  v-if="leaveColumnVisible('dates')"
                  class="px-3 py-3 text-gray-600 tabular-nums dark:text-gray-300"
                >
                  {{ dateRange(row) }}
                  <span v-if="rowDays(row) !== null" class="text-gray-400"
                    >({{ rowDays(row) }}d)</span
                  >
                </td>
                <td v-if="leaveColumnVisible('status')" class="px-3 py-3">
                  <UBadge :color="statusColor(row.status)" variant="subtle">
                    {{ statusLabel(row) }}
                  </UBadge>
                </td>
                <td
                  v-if="leaveColumnVisible('reason')"
                  class="max-w-64 truncate px-3 py-3 text-gray-600 dark:text-gray-300"
                >
                  {{ row.reason ?? '—' }}
                </td>
                <td class="px-3 py-3 text-right">
                  <span v-if="row.can_decide" class="flex justify-end gap-1">
                    <UButton
                      size="xs"
                      color="success"
                      variant="soft"
                      :label="row.status === 'pending' ? 'Approve → area' : 'Approve'"
                      :loading="decidingId === row.id"
                      :disabled="decidingId !== null"
                      @click="decide(row.id, 'approved')"
                    />
                    <UButton
                      size="xs"
                      color="error"
                      variant="soft"
                      label="Reject"
                      :loading="decidingId === row.id"
                      :disabled="decidingId !== null"
                      @click="decide(row.id, 'rejected')"
                    />
                  </span>
                  <UButton
                    v-if="row.can_delete"
                    size="xs"
                    color="error"
                    variant="ghost"
                    icon="i-lucide-trash-2"
                    aria-label="Delete request"
                    :loading="leaveDeletingId === row.id"
                    :disabled="leaveDeletingId !== null"
                    @click="deleteLeave(row)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-if="approvalsError !== ''" class="mt-3 text-sm text-red-600">
          {{ approvalsError }}
        </p>
        <p v-if="actionError !== ''" class="mt-3 text-sm text-red-600">
          {{ actionError }}
        </p>
      </UCard>

      <UAlert
        v-else
        color="warning"
        variant="subtle"
        title="Restricted"
        description="The approvals queue is visible to deciding officers only. Your own requests are on the Requests tab."
      />
    </section>

    <UModal
      :dismissible="false"
      :open="editing !== null"
      title="Edit leave request"
      description="Only pending requests can be edited. The end date must be on or after the start date."
      @update:open="editing = $event ? editing : null"
    >
      <template #body>
        <div class="grid gap-3">
          <UFormField label="Leave type">
            <USelect
              v-model="editForm.leave_type"
              :items="leaveTypeOptions"
              class="w-full"
            />
          </UFormField>
          <UFormField label="Start date">
            <UInput v-model="editForm.start_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="End date">
            <UInput v-model="editForm.end_date" type="date" class="w-full" />
          </UFormField>
          <UFormField label="Reason">
            <UTextarea v-model="editForm.reason" class="w-full" :rows="3" />
          </UFormField>
        </div>
        <UAlert
          v-if="editError"
          class="mt-4"
          color="error"
          variant="subtle"
          title="Could not save the changes"
          :description="editError"
        />
        <div class="mt-4 flex justify-end gap-2">
          <UButton
            label="Cancel"
            color="neutral"
            variant="ghost"
            @click="editing = null"
          />
          <UButton
            label="Save changes"
            icon="i-lucide-check"
            :loading="saving"
            @click="saveEdit"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
