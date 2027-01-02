<script setup lang="ts">
/**
 * Approval Flow (restructure Phase 3) — central human approval inbox.
 *
 * Aggregates the approval queues already owned by each module through their
 * existing scoped endpoints and decision routes; this page never introduces a
 * parallel permission or writes approvals directly. Only actions with a
 * single-step module endpoint are offered inline — complex reviews (marriage
 * gates, worker matching) open the owning register.
 */
import {
  APPROVAL_CHAINS,
  APPROVAL_MODULE_LABELS,
  COLLECTIONS,
  approvalChainFor,
  approvalStatusLabel,
  type ApprovalFlowItem,
  type ApprovalModuleKey,
} from '@afc/shared'
import SectionHubTabs from '~/components/SectionHubTabs.vue'
import ApprovalFlowItemRow from '~/components/ApprovalFlowItemRow.vue'
import { formatInt } from '~/utils/format'

definePageMeta({ middleware: 'staff' })

const api = useApi()
const permissions = usePermissions()
const route = useRoute()
const router = useRouter()

type FlowTab = 'my' | 'all' | 'chains' | 'audit'
const FLOW_TABS: Array<{ id: FlowTab; label: string; icon: string }> = [
  { id: 'my', label: 'My approvals', icon: 'i-lucide-inbox' },
  { id: 'all', label: 'All requests', icon: 'i-lucide-list' },
  { id: 'chains', label: 'Approval chains', icon: 'i-lucide-git-branch' },
  { id: 'audit', label: 'Approval audit', icon: 'i-lucide-history' },
]

const tab = computed<FlowTab>(() => {
  const raw = route.query.tab
  const value = Array.isArray(raw) ? raw[0] : raw
  return FLOW_TABS.some((entry) => entry.id === value) ? (value as FlowTab) : 'my'
})

function goTab(next: FlowTab): void {
  const query = { ...route.query }
  if (next === 'my') delete query.tab
  else query.tab = next
  void router.replace({ query })
}

function openChainRequests(key: ApprovalModuleKey): void {
  allModule.value = key
  allState.value = 'all'
  goTab('all')
}

const items = ref<ApprovalFlowItem[]>([])
const loading = ref(true)
const loadErrors = ref<string[]>([])
const actionError = ref('')
const notice = ref('')
const actingKey = ref('')

const moduleOptions = [
  { label: 'All approval types', value: 'all' },
  ...APPROVAL_CHAINS.map((chain) => ({ label: chain.label, value: chain.key })),
]
const stateOptions = [
  { label: 'All states', value: 'all' },
  { label: 'Pending', value: 'pending' },
  { label: 'Decided', value: 'decided' },
]
const allModule = ref('all')
const allState = ref('all')
const allSearch = ref('')
const auditModule = ref('all')

function errorMessage(cause: unknown, fallback: string): string {
  if (cause instanceof Error && cause.message) return cause.message
  const value = (cause as { message?: unknown })?.message
  return typeof value === 'string' && value.length > 0 ? value : fallback
}

function sourceStatus(cause: unknown): number | null {
  const row = cause as { status?: unknown; statusCode?: unknown } | null
  const status = Number(row?.status ?? row?.statusCode ?? 0)
  return Number.isFinite(status) ? status : null
}

function recordSourceError(label: string, cause: unknown, fallback: string): void {
  const status = sourceStatus(cause)
  // A lack of grant on an optional source is already reflected by the
  // capability-gated navigation; do not turn it into a page-level failure.
  if (status === 403 || status === 404) return
  const message = errorMessage(cause, fallback)
  const line = `${label}: ${message}`
  if (!loadErrors.value.includes(line)) loadErrors.value.push(line)
}

function shortId(value: unknown): string {
  const text = String(value ?? '').trim()
  return text.length > 8 ? `${text.slice(0, 8)}…` : text || '—'
}

async function loadLeave(): Promise<ApprovalFlowItem[]> {
  if (!permissions.can(COLLECTIONS.leaveRequests, 'read')) return []
  try {
    const res = await api.get<{ data: Array<Record<string, unknown>> }>(
      '/api/leave-requests',
      { query: { limit: 100, sort: '-created_at' } },
    )
    const canDecide = permissions.can(COLLECTIONS.leaveRequests, 'update')
    return (res.data ?? []).map((row) => {
      const status = String(row.status ?? 'pending')
      const pending = status === 'pending'
      return {
        key: `leave:${String(row.id)}`,
        module: 'leave' as const,
        sourceId: String(row.id),
        title: String(row.requester_name ?? 'Leave request'),
        subtitle: `${String(row.leave_type ?? 'Leave').replace(/_/g, ' ')} · ${String(row.start_date ?? '—')} → ${String(row.end_date ?? '—')}`,
        requester: String(row.requester_name ?? ''),
        status,
        date: row.created_at ? String(row.created_at) : null,
        decidedAt: row.decided_at ? String(row.decided_at) : null,
        decidedBy: null,
        amount: null,
        link: '/leave?tab=approvals',
        pending,
        canApprove: pending && canDecide,
        canReject: pending && canDecide,
        canDisburse: false,
      }
    })
  } catch (cause) {
    recordSourceError('Leave', cause, 'Could not load leave requests')
    return []
  }
}

const TRANSFER_PENDING = new Set([
  'requested',
  'zonal_approved',
  'area_approved',
  'hq_escalated',
])

async function loadTransfers(): Promise<ApprovalFlowItem[]> {
  if (!permissions.can(COLLECTIONS.transfers, 'read')) return []
  try {
    const res = await api.get<{ data: Array<Record<string, unknown>> }>(
      '/api/transfers',
      {
        query: { limit: 100, sort: '-request_date' },
      },
    )
    const canDecide = permissions.can(COLLECTIONS.transfers, 'update')
    return (res.data ?? []).map((row) => {
      const status = String(row.status ?? 'requested')
      const pending = TRANSFER_PENDING.has(status)
      const destination = row.to_branch
        ? shortId(row.to_branch)
        : String(row.other_branch ?? 'Outside area')
      return {
        key: `transfer:${String(row.id)}`,
        module: 'transfer' as const,
        sourceId: String(row.id),
        title: `Transfer ${shortId(row.from_branch)} → ${destination}`,
        subtitle: [
          row.transfer_type ? String(row.transfer_type).replace(/_/g, ' ') : '',
          row.reason ? String(row.reason) : '',
          row.effective_date ? `effective ${String(row.effective_date)}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        requester: '',
        status,
        date: row.request_date
          ? String(row.request_date)
          : row.created_at
            ? String(row.created_at)
            : null,
        decidedAt:
          !pending && row.updated_at
            ? String(row.updated_at)
            : !pending && row.request_date
              ? String(row.request_date)
              : null,
        decidedBy: null,
        amount: null,
        link: `/transfers/${String(row.id)}`,
        pending,
        canApprove: pending && canDecide,
        canReject: pending && canDecide,
        canDisburse: false,
      }
    })
  } catch (cause) {
    recordSourceError('Transfers', cause, 'Could not load transfers')
    return []
  }
}

async function loadWorkerClaims(): Promise<ApprovalFlowItem[]> {
  if (!permissions.can(COLLECTIONS.workerClaims, 'read')) return []
  try {
    const res = await api.get<{ data: Array<Record<string, unknown>> }>(
      '/api/workers/claims',
      { query: { status: 'all' } },
    )
    const canDecide = permissions.can(COLLECTIONS.workerClaims, 'update')
    return (res.data ?? []).map((row) => {
      const status = String(row.status ?? 'pending')
      const pending = status === 'pending'
      const title =
        String(row.person_name ?? '').trim() ||
        String(row.surname ?? '').trim() ||
        'Worker claim'
      return {
        key: `claim:${String(row.id)}`,
        module: 'worker_claim' as const,
        sourceId: String(row.id),
        title,
        subtitle: [row.branch_name, row.phone, row.email]
          .map((value) => String(value ?? '').trim())
          .filter(Boolean)
          .join(' · '),
        requester: '',
        status,
        date: row.created_at ? String(row.created_at) : null,
        decidedAt: row.reviewed_at ? String(row.reviewed_at) : null,
        decidedBy: null,
        amount: null,
        link: '/workers/claims',
        pending,
        canApprove: pending && canDecide,
        canReject: pending && canDecide,
        rejectNeedsReason: true,
        canDisburse: false,
      }
    })
  } catch (cause) {
    recordSourceError('Worker claims', cause, 'Could not load worker claims')
    return []
  }
}

async function loadFunerals(): Promise<ApprovalFlowItem[]> {
  if (!permissions.can(COLLECTIONS.funeralCases, 'read')) return []
  try {
    const res = await api.get<{ data: Array<Record<string, unknown>> }>('/api/funerals')
    const canDecide = permissions.can(COLLECTIONS.funeralCases, 'update')
    return (res.data ?? [])
      .filter((row) => ['reported', 'approved'].includes(String(row.stage ?? '')))
      .map((row) => {
        const status = String(row.stage ?? 'reported')
        const pending = status === 'reported'
        return {
          key: `funeral:${String(row.id)}`,
          module: 'funeral' as const,
          sourceId: String(row.id),
          title: `Funeral programme — ${String(row.deceased_display ?? 'Unnamed')}`,
          subtitle: [
            row.branch_name,
            row.service_of_songs_date ? `Songs ${String(row.service_of_songs_date)}` : '',
            row.funeral_date ? `Funeral ${String(row.funeral_date)}` : '',
          ]
            .map((value) => String(value ?? '').trim())
            .filter(Boolean)
            .join(' · '),
          requester: '',
          status,
          date: row.created_at ? String(row.created_at) : null,
          decidedAt: row.programme_approved_at ? String(row.programme_approved_at) : null,
          decidedBy: null,
          amount: null,
          link: `/funerals/${String(row.id)}?tab=programme`,
          pending,
          canApprove: pending && canDecide,
          canReject: false,
          canDisburse: false,
        }
      })
  } catch (cause) {
    recordSourceError('Funerals', cause, 'Could not load funeral cases')
    return []
  }
}

const MARRIAGE_PENDING = new Set(['zonal_review', 'overseer_review'])

async function loadMarriageCases(): Promise<ApprovalFlowItem[]> {
  if (!permissions.can(COLLECTIONS.marriageCases, 'read')) return []
  try {
    const res = await api.get<{ data: Array<Record<string, unknown>> }>(
      '/api/marriage-cases',
      { query: { limit: 100, sort: '-created_at' } },
    )
    return (res.data ?? [])
      .filter((row) => MARRIAGE_PENDING.has(String(row.stage ?? '')))
      .map((row) => {
        const brother = row.brother_name
          ? String(row.brother_name)
          : `Brother ${shortId(row.brother_person)}`
        const sister = row.sister_name
          ? String(row.sister_name)
          : `Sister ${shortId(row.sister_person)}`
        return {
          key: `marriage:${String(row.id)}`,
          module: 'marriage' as const,
          sourceId: String(row.id),
          title: `${brother} & ${sister}`,
          subtitle: row.wedding_date ? `Wedding ${String(row.wedding_date)}` : '',
          requester: '',
          status: String(row.stage ?? ''),
          date: row.created_at ? String(row.created_at) : null,
          decidedAt: null,
          decidedBy: null,
          amount: null,
          link: `/marriage-cases/${String(row.id)}`,
          pending: true,
          canApprove: false,
          canReject: false,
          // Marriage gate signatures stay on the case page (role-gated route).
          inlineActions: false,
          canDisburse: false,
        }
      })
  } catch (cause) {
    recordSourceError('Marriage', cause, 'Could not load marriage cases')
    return []
  }
}

async function loadEventResources(): Promise<ApprovalFlowItem[]> {
  if (!permissions.can(COLLECTIONS.eventResources, 'update')) return []
  try {
    const res = await api.get<{ data: Array<Record<string, unknown>> }>(
      '/api/approvals/resources',
      { query: { status: 'all' } },
    )
    const canDecide = permissions.can(COLLECTIONS.eventResources, 'update')
    return (res.data ?? []).map((row) => {
      const status = String(row.status ?? 'pending')
      const pending = status === 'pending'
      const eventId = String(row.event ?? '')
      return {
        key: `resource:${String(row.id)}`,
        module: 'event_resource' as const,
        sourceId: String(row.id),
        title: String(row.title ?? 'Resource'),
        subtitle: [
          String(row.event_title ?? 'Event'),
          String(row.kind ?? 'document'),
          row.visibility ? `${String(row.visibility)} visibility` : '',
        ]
          .filter(Boolean)
          .join(' · '),
        requester: '',
        status,
        date: row.created_at ? String(row.created_at) : null,
        decidedAt: row.decided_at ? String(row.decided_at) : null,
        decidedBy: null,
        amount: null,
        link: `/events/${eventId}?tab=resources`,
        pending,
        canApprove: pending && canDecide,
        canReject: pending && canDecide,
        canDisburse: false,
        eventId,
      }
    })
  } catch (cause) {
    recordSourceError('Event resources', cause, 'Could not load event resources')
    return []
  }
}

async function loadInvites(): Promise<ApprovalFlowItem[]> {
  if (!permissions.can(COLLECTIONS.eventInvites, 'read')) return []
  try {
    const res = await api.get<{ data: Array<Record<string, unknown>> }>('/api/invites', {
      query: { limit: 100 },
    })
    const canDecide = permissions.can(COLLECTIONS.eventInvites, 'update')
    return (res.data ?? [])
      .filter((row) => {
        const status = String(row.status ?? '')
        return (
          ['pending_approval', 'blocked_rate_limit', 'blocked_optout'].includes(status) ||
          Boolean(row.approved_at) ||
          row.approval_required === true
        )
      })
      .map((row) => {
        const status = String(row.status ?? 'pending_approval')
        const pending = ['pending_approval', 'blocked_rate_limit'].includes(status)
        const eventId = String(row.event ?? '')
        return {
          key: `invite:${String(row.id)}`,
          module: 'invite' as const,
          sourceId: String(row.id),
          title: `Invitation — ${String(row.invitee_name ?? 'Unnamed invitee')}`,
          subtitle: [
            row.channel_choice ? String(row.channel_choice) : 'auto',
            row.blocked_reason ? String(row.blocked_reason) : '',
          ]
            .filter(Boolean)
            .join(' · '),
          requester: '',
          status,
          date: row.created_at ? String(row.created_at) : null,
          decidedAt: row.approved_at ? String(row.approved_at) : null,
          decidedBy: null,
          amount: null,
          link: `/events/${eventId}?tab=invitations`,
          pending,
          canApprove: pending && canDecide,
          canReject: false,
          canDisburse: false,
          eventId,
        }
      })
  } catch (cause) {
    // Roles without the invite capability simply see no invite rows.
    const status = sourceStatus(cause)
    if (status !== 403 && status !== 404)
      recordSourceError('Invitations', cause, 'Could not load invitations')
    return []
  }
}

interface PurseAccount {
  id: string
  display_name?: string
  name?: string | null
}

interface PurseTransaction {
  id: string
  entry_type?: string
  category?: string | null
  description?: string | null
  amount?: number | string
  entry_date?: string | null
  created_at?: string | null
  approval_status?: string | null
  approved_by_name?: string | null
  approved_at?: string | null
  disbursed_by_name?: string | null
  disbursed_at?: string | null
  can_approve?: boolean
  can_reject?: boolean
  can_disburse?: boolean
}

async function loadPurseModule(
  module: 'youth_purse' | 'department_purse',
): Promise<ApprovalFlowItem[]> {
  const isYouth = module === 'youth_purse'
  const canRead = isYouth
    ? permissions.can(COLLECTIONS.youthProfiles, 'read')
    : permissions.can(COLLECTIONS.departments, 'read')
  if (!canRead) return []
  const accountsUrl = isYouth
    ? '/api/youth/purse/accounts'
    : '/api/department-purse/accounts'
  const transactionsUrl = isYouth
    ? '/api/youth/purse/transactions'
    : '/api/department-purse/transactions'
  const link = isYouth ? '/youth/purse' : '/department-purse'
  const label = isYouth ? 'Youth Purse' : 'Department/Group Purse'
  try {
    const accountsRes = await api.get<{ data: PurseAccount[] }>(accountsUrl)
    const accounts = accountsRes.data ?? []
    const groups = await Promise.all(
      accounts.map(async (account) => {
        try {
          const txRes = await api.get<{ data: PurseTransaction[] }>(transactionsUrl, {
            query: { account: account.id },
          })
          const accountLabel =
            String(account.display_name ?? account.name ?? '').trim() || 'Purse'
          return (txRes.data ?? [])
            .filter(
              (tx) =>
                tx.entry_type === 'outflow' &&
                ['pending', 'approved', 'rejected', 'disbursed'].includes(
                  String(tx.approval_status ?? 'pending'),
                ),
            )
            .map((tx): ApprovalFlowItem => {
              const status = String(tx.approval_status ?? 'pending')
              const pending = status === 'pending'
              return {
                key: `${module}:${String(tx.id)}`,
                module,
                sourceId: String(tx.id),
                title:
                  String(tx.description ?? '').trim() ||
                  `${String(tx.category ?? 'Outflow').replace(/_/g, ' ')} outflow`,
                subtitle: [
                  accountLabel,
                  tx.category ? String(tx.category).replace(/_/g, ' ') : '',
                  tx.entry_date ? String(tx.entry_date) : '',
                ]
                  .filter(Boolean)
                  .join(' · '),
                requester: '',
                status,
                date: tx.created_at
                  ? String(tx.created_at)
                  : tx.entry_date
                    ? String(tx.entry_date)
                    : null,
                decidedAt: tx.disbursed_at
                  ? String(tx.disbursed_at)
                  : tx.approved_at
                    ? String(tx.approved_at)
                    : null,
                decidedBy: tx.disbursed_by_name ?? tx.approved_by_name ?? null,
                amount: Number(tx.amount ?? 0),
                link,
                pending,
                canApprove: pending && Boolean(tx.can_approve),
                canReject: pending && Boolean(tx.can_reject),
                canDisburse: Boolean(tx.can_disburse),
              } as ApprovalFlowItem
            })
        } catch (cause) {
          recordSourceError(
            `${label} transactions`,
            cause,
            'Could not load purse entries',
          )
          return []
        }
      }),
    )
    return groups.flat()
  } catch (cause) {
    recordSourceError(label, cause, 'Could not load purse accounts')
    return []
  }
}

async function loadAll(): Promise<void> {
  loading.value = true
  loadErrors.value = []
  actionError.value = ''
  try {
    const groups = await Promise.all([
      loadLeave(),
      loadTransfers(),
      loadWorkerClaims(),
      loadFunerals(),
      loadMarriageCases(),
      loadEventResources(),
      loadInvites(),
      loadPurseModule('youth_purse'),
      loadPurseModule('department_purse'),
    ])
    items.value = groups
      .flat()
      .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')))
  } finally {
    loading.value = false
  }
}

const myApprovals = computed<ApprovalFlowItem[]>(() =>
  items.value.filter(
    (item: ApprovalFlowItem) =>
      item.inlineActions !== false &&
      ((item.pending && (item.canApprove || item.canReject)) || item.canDisburse),
  ),
)

const pendingCount = computed(
  () => items.value.filter((item: ApprovalFlowItem) => item.pending).length,
)

const pendingByModule = computed(() => {
  const counts = new Map<ApprovalModuleKey, number>()
  for (const item of items.value) {
    if (!item.pending) continue
    counts.set(item.module, (counts.get(item.module) ?? 0) + 1)
  }
  return counts
})

const allFiltered = computed<ApprovalFlowItem[]>(() => {
  const q = allSearch.value.trim().toLowerCase()
  return items.value.filter((item: ApprovalFlowItem) => {
    if (allModule.value !== 'all' && item.module !== allModule.value) return false
    if (allState.value === 'pending' && !item.pending) return false
    if (allState.value === 'decided' && item.pending) return false
    if (!q) return true
    return [
      item.title,
      item.subtitle,
      item.requester,
      item.status,
      approvalStatusLabel(item.status),
      APPROVAL_MODULE_LABELS[item.module],
    ]
      .join(' ')
      .toLowerCase()
      .includes(q)
  })
})

const auditRows = computed<ApprovalFlowItem[]>(() =>
  items.value
    .filter((item: ApprovalFlowItem) => !item.pending)
    .filter(
      (item: ApprovalFlowItem) =>
        auditModule.value === 'all' || item.module === auditModule.value,
    )
    .sort((a: ApprovalFlowItem, b: ApprovalFlowItem) =>
      String(b.decidedAt ?? b.date ?? '').localeCompare(
        String(a.decidedAt ?? a.date ?? ''),
      ),
    ),
)

const chainSummary = computed(() => ({
  total: APPROVAL_CHAINS.length,
  pendingModules: pendingByModule.value.size,
}))

function shortDate(value: string | null): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? value.slice(0, 10)
    : date.toLocaleDateString(undefined, {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
}

function sourceErrorCount(): number {
  return loadErrors.value.length
}

async function runAction(
  item: ApprovalFlowItem,
  action: 'approve' | 'reject' | 'disburse',
): Promise<void> {
  actionError.value = ''
  notice.value = ''
  actingKey.value = `${item.key}:${action}`
  try {
    if (item.module === 'leave') {
      await api.patch(`/api/leave-requests/${item.sourceId}`, {
        status: action === 'approve' ? 'approved' : 'rejected',
      })
    } else if (item.module === 'transfer') {
      await api.patch(`/api/transfers/${item.sourceId}`, {
        status: action === 'approve' ? 'approved' : 'rejected',
      })
    } else if (item.module === 'worker_claim') {
      if (action !== 'approve') {
        await api.post(`/api/workers/claims/${item.sourceId}/reject`, {
          reason: 'Rejected from Approval Flow',
        })
      } else {
        const detail = await api.get<{
          data: Record<string, unknown>
          candidates: Array<{ id: string; display_name?: string; date_of_birth?: string }>
          linked?: { id: string } | null
          sheetMatch?: Record<string, unknown> | null
        }>(`/api/workers/claims/${item.sourceId}`)
        const claimPerson = detail.data?.person
          ? String(detail.data.person)
          : detail.linked?.id
            ? String(detail.linked.id)
            : ''
        if (claimPerson || detail.sheetMatch) {
          await api.post(`/api/workers/claims/${item.sourceId}/approve`, {
            ...(claimPerson ? { person_id: claimPerson } : {}),
          })
        } else {
          const candidates = detail.candidates ?? []
          if (candidates.length === 1 && candidates[0]) {
            await api.post(`/api/workers/claims/${item.sourceId}/approve`, {
              person_id: candidates[0].id,
            })
          } else {
            claimMatchTarget.value = item
            claimMatchCandidates.value = candidates
            claimMatchPerson.value = ''
            claimMatchError.value = ''
            claimMatchOpen.value = true
            return
          }
        }
      }
    } else if (item.module === 'funeral') {
      await api.post(`/api/funerals/${item.sourceId}/approve`, {})
    } else if (item.module === 'event_resource') {
      await api.patch(`/api/events/resources/${item.sourceId}`, {
        status: action === 'approve' ? 'approved' : 'rejected',
      })
    } else if (item.module === 'invite') {
      await api.post(`/api/invites/${item.sourceId}/approve`, {})
    } else if (item.module === 'youth_purse') {
      await api.patch(`/api/youth/purse/transactions/${item.sourceId}`, { action })
    } else if (item.module === 'department_purse') {
      await api.patch(`/api/department-purse/transactions/${item.sourceId}`, {
        action,
      })
    }
    const verb =
      action === 'approve' ? 'Approval' : action === 'reject' ? 'Rejection' : 'Disbursal'
    notice.value = `${verb} recorded for “${item.title}”.`
    await loadAll()
  } catch (cause) {
    actionError.value = errorMessage(
      cause,
      `Could not ${action} that ${APPROVAL_MODULE_LABELS[item.module].toLowerCase()} item`,
    )
  } finally {
    actingKey.value = ''
  }
}

const claimMatchOpen = ref(false)
const claimMatchTarget = ref<ApprovalFlowItem | null>(null)
const claimMatchCandidates = ref<
  Array<{ id: string; display_name?: string; date_of_birth?: string }>
>([])
const claimMatchPerson = ref('')
const claimMatchError = ref('')
const claimMatchSaving = ref(false)

async function submitClaimMatch(): Promise<void> {
  const target = claimMatchTarget.value
  if (!target) return
  if (!claimMatchPerson.value) {
    claimMatchError.value = 'Pick the matching worker record before approving.'
    return
  }
  claimMatchSaving.value = true
  claimMatchError.value = ''
  try {
    await api.post(`/api/workers/claims/${target.sourceId}/approve`, {
      person_id: claimMatchPerson.value,
    })
    notice.value = `Approval recorded for “${target.title}”.`
    claimMatchOpen.value = false
    claimMatchTarget.value = null
    await loadAll()
  } catch (cause) {
    claimMatchError.value = errorMessage(cause, 'Could not approve that worker claim')
  } finally {
    claimMatchSaving.value = false
  }
}

const claimRejectOpen = ref(false)
const claimRejectTarget = ref<ApprovalFlowItem | null>(null)
const claimRejectReason = ref('')
const claimRejectSaving = ref(false)

function openClaimReject(item: ApprovalFlowItem): void {
  claimRejectTarget.value = item
  claimRejectReason.value = ''
  actionError.value = ''
  claimRejectOpen.value = true
}

async function submitClaimReject(): Promise<void> {
  const target = claimRejectTarget.value
  if (!target) return
  if (claimRejectReason.value.trim().length < 2) {
    actionError.value = 'Give a short reason for rejecting this worker claim.'
    return
  }
  actionError.value = ''
  claimRejectSaving.value = true
  try {
    await api.post(`/api/workers/claims/${target.sourceId}/reject`, {
      reason: claimRejectReason.value.trim(),
    })
    notice.value = `Worker claim rejected for “${target.title}”.`
    claimRejectOpen.value = false
    claimRejectTarget.value = null
    await loadAll()
  } catch (cause) {
    actionError.value = errorMessage(cause, 'Could not reject that worker claim')
  } finally {
    claimRejectSaving.value = false
  }
}

onMounted(() => {
  void loadAll()
})
</script>

<template>
  <div>
    <PageHeader
      title="Approval Flow"
      description="One inbox for human approvals across leave, transfers, worker claims, funerals, marriage gates, event resources, invitations and purses. Every decision still runs through its owning module."
    >
      <template #actions>
        <UButton
          color="neutral"
          variant="outline"
          icon="i-lucide-refresh-cw"
          label="Refresh"
          :loading="loading"
          @click="loadAll()"
        />
        <UButton
          v-if="permissions.can(COLLECTIONS.users, 'read')"
          to="/admin/roles"
          color="neutral"
          variant="ghost"
          icon="i-lucide-shield-check"
          label="Roles & permissions"
        />
      </template>
    </PageHeader>
    <SectionHubTabs group="admin" active="/admin/approvals" />

    <nav
      aria-label="Approval Flow sections"
      class="mb-4 flex flex-wrap gap-1 rounded-xl border border-gray-200 bg-white p-1 dark:border-gray-800 dark:bg-gray-900"
    >
      <UButton
        v-for="entry in FLOW_TABS"
        :key="entry.id"
        size="sm"
        :icon="entry.icon"
        :label="
          entry.id === 'my'
            ? `${entry.label} (${myApprovals.length})`
            : entry.id === 'all'
              ? `${entry.label} (${items.length})`
              : entry.label
        "
        :color="tab === entry.id ? 'primary' : 'neutral'"
        :variant="tab === entry.id ? 'soft' : 'ghost'"
        @click="goTab(entry.id)"
      />
    </nav>

    <UAlert
      v-if="loadErrors.length > 0"
      class="mb-3"
      color="warning"
      variant="subtle"
      title="Some approval sources could not load"
      :description="loadErrors.join(' · ')"
    />
    <UAlert
      v-if="actionError"
      class="mb-3"
      color="error"
      variant="subtle"
      title="Approval action failed"
      :description="actionError"
    />
    <UAlert
      v-if="notice"
      class="mb-3"
      color="success"
      variant="subtle"
      title="Decision recorded"
      :description="notice"
    />

    <div
      v-if="loading"
      role="status"
      aria-live="polite"
      aria-label="Loading"
      class="flex justify-center py-16"
    >
      <UIcon name="i-lucide-loader-circle" class="size-6 animate-spin text-gray-400" />
    </div>

    <template v-else>
      <template v-if="tab === 'my'">
        <div class="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <ScoreCard
            label="Waiting for you"
            :value="formatInt(myApprovals.length)"
            accent="amber"
            :hint="
              sourceErrorCount() > 0
                ? `${sourceErrorCount()} source warning(s)`
                : 'Actionable in your scope'
            "
          />
          <ScoreCard
            label="All pending visible"
            :value="formatInt(pendingCount)"
            accent="blue"
            hint="Read-only items open in their module"
          />
          <ScoreCard
            label="Modules with pending"
            :value="formatInt(chainSummary.pendingModules)"
            accent="violet"
            :hint="`${chainSummary.total} approval chains`"
          />
          <ScoreCard
            label="Chains mapped"
            :value="formatInt(APPROVAL_CHAINS.length)"
            accent="green"
            hint="Module-owned decisions"
          />
        </div>

        <UCard v-if="myApprovals.length > 0">
          <template #header>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h2 class="text-sm font-semibold">Waiting for your decision</h2>
              <span class="text-xs text-gray-500">
                Single-step decisions appear here; complex reviews open their own
                register.
              </span>
            </div>
          </template>
          <div class="space-y-2">
            <ApprovalFlowItemRow
              v-for="item in myApprovals"
              :key="item.key"
              :item="item"
              :acting-key="actingKey"
              @action="runAction"
              @reject="openClaimReject"
            />
          </div>
        </UCard>
        <EmptyState
          v-else
          title="No approvals waiting for you"
          description="Pending requests you can act on appear here. Open All requests to see the full scoped approval history, or check Approval chains to see how each module routes decisions."
        />
      </template>

      <template v-else-if="tab === 'all'">
        <UCard class="mb-4">
          <div class="grid gap-3 sm:grid-cols-3">
            <UInput
              v-model="allSearch"
              icon="i-lucide-search"
              placeholder="Search approval items…"
              aria-label="Search approval items"
            />
            <USelect
              v-model="allModule"
              :items="moduleOptions"
              aria-label="Filter by approval type"
            />
            <USelect
              v-model="allState"
              :items="stateOptions"
              aria-label="Filter by approval state"
            />
          </div>
        </UCard>

        <UAlert
          v-if="items.length === 0"
          color="neutral"
          variant="subtle"
          title="No approval requests loaded"
          description="Either there are no requests in your scope or your role does not hold any approval-module read grants yet."
        />
        <template v-else>
          <p class="mb-3 text-xs text-gray-500">
            Showing {{ formatInt(allFiltered.length) }} of {{ formatInt(items.length) }}
            approval items across the modules in your scope.
          </p>
          <div v-if="allFiltered.length > 0" class="space-y-2">
            <ApprovalFlowItemRow
              v-for="item in allFiltered"
              :key="item.key"
              :item="item"
              :acting-key="actingKey"
              @action="runAction"
              @reject="openClaimReject"
            />
          </div>
          <EmptyState
            v-else
            title="No requests match these filters"
            description="Widen the search or switch the approval type/state filters."
          />
        </template>
      </template>

      <template v-else-if="tab === 'chains'">
        <UAlert
          class="mb-4"
          color="info"
          variant="subtle"
          title="How Approval Flow works"
          description="Approval Flow is an inbox, not a second permission layer. Each chain below runs through its own module endpoint, so scope, separation of duties and transition checks are enforced exactly where the record lives."
        />
        <div class="grid gap-4 lg:grid-cols-2">
          <UCard v-for="chain in APPROVAL_CHAINS" :key="chain.key">
            <template #header>
              <div class="flex items-start justify-between gap-3">
                <div class="flex items-start gap-3">
                  <span
                    class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200"
                  >
                    <UIcon :name="chain.icon" class="size-5" />
                  </span>
                  <div>
                    <h2 class="text-sm font-semibold">{{ chain.label }}</h2>
                    <p class="mt-0.5 text-xs text-gray-500">
                      Trigger: {{ chain.trigger }}
                    </p>
                  </div>
                </div>
                <UBadge
                  v-if="pendingByModule.get(chain.key)"
                  color="warning"
                  variant="subtle"
                  size="xs"
                >
                  {{ pendingByModule.get(chain.key) }} pending
                </UBadge>
              </div>
            </template>
            <p class="text-sm text-gray-600 dark:text-gray-300">
              {{ chain.description }}
            </p>
            <ol class="mt-3 space-y-2">
              <li
                v-for="(step, index) in chain.steps"
                :key="step.label"
                class="flex gap-2 text-sm"
              >
                <span
                  class="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-gray-100 text-xs font-semibold text-gray-600 dark:bg-gray-800 dark:text-gray-300"
                  >{{ index + 1 }}</span
                >
                <span>
                  <span class="font-medium">{{ step.label }}</span>
                  <span class="block text-xs text-gray-500">{{ step.detail }}</span>
                </span>
              </li>
            </ol>
            <div class="mt-3 flex flex-wrap items-center gap-1.5">
              <span class="text-xs text-gray-500">Decisions:</span>
              <UBadge
                v-for="decision in chain.decisions"
                :key="decision"
                color="neutral"
                variant="subtle"
                size="xs"
              >
                {{ decision }}
              </UBadge>
            </div>
            <div class="mt-3 flex flex-wrap gap-2">
              <UButton
                :to="chain.sourceRoute"
                size="xs"
                color="neutral"
                variant="outline"
                icon="i-lucide-external-link"
                label="Open source register"
              />
              <UButton
                size="xs"
                color="primary"
                variant="ghost"
                icon="i-lucide-list"
                :label="`View ${chain.label} requests`"
                @click="openChainRequests(chain.key)"
              />
            </div>
          </UCard>
        </div>
      </template>

      <template v-else>
        <UCard class="mb-4">
          <div class="flex flex-wrap items-center gap-3">
            <USelect
              v-model="auditModule"
              :items="moduleOptions"
              aria-label="Filter audit by approval type"
              class="w-64"
            />
            <span class="text-xs text-gray-500">
              {{ formatInt(auditRows.length) }} decided approval item{{
                auditRows.length === 1 ? '' : 's'
              }}
              visible in your scope.
            </span>
          </div>
        </UCard>
        <div v-if="auditRows.length > 0" class="space-y-2">
          <UCard v-for="item in auditRows" :key="item.key">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div class="flex min-w-0 items-start gap-3">
                <span
                  class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-200"
                >
                  <UIcon :name="approvalChainFor(item.module).icon" class="size-5" />
                </span>
                <div class="min-w-0">
                  <p class="text-sm font-semibold">{{ item.title }}</p>
                  <p class="mt-0.5 text-xs text-gray-500">
                    {{ APPROVAL_MODULE_LABELS[item.module] }}
                    <template v-if="item.subtitle"> · {{ item.subtitle }}</template>
                  </p>
                  <p class="mt-1 text-xs text-gray-500">
                    {{ shortDate(item.decidedAt ?? item.date) }}
                    · {{ item.decidedBy ?? 'Recorded in module audit trail' }}
                  </p>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <UBadge color="neutral" variant="subtle" size="xs">
                  {{ approvalStatusLabel(item.status) }}
                </UBadge>
                <UButton
                  :to="item.link"
                  size="xs"
                  color="neutral"
                  variant="ghost"
                  icon="i-lucide-external-link"
                  label="Open"
                />
              </div>
            </div>
          </UCard>
        </div>
        <EmptyState
          v-else
          title="No decisions in the audit view yet"
          description="When a request is approved, rejected, completed or disbursed in your scope it appears here with its module trail."
        />
      </template>
    </template>

    <UModal
      v-model:open="claimMatchOpen"
      title="Match worker record"
      :description="
        claimMatchTarget
          ? `Pick the church register record for ${claimMatchTarget.title} before approving.`
          : 'Pick the matching worker record.'
      "
      :dismissible="false"
    >
      <template #body>
        <p
          v-if="claimMatchCandidates.length === 0"
          class="text-sm text-gray-600 dark:text-gray-300"
        >
          No exact candidate matched this claim. Open the worker claims register to
          compare identity details, then approve there.
        </p>
        <ul v-else class="space-y-2">
          <li
            v-for="candidate in claimMatchCandidates"
            :key="candidate.id"
            class="flex items-center gap-2 rounded-lg border border-gray-200 px-3 py-2 text-sm dark:border-gray-800"
          >
            <input
              v-model="claimMatchPerson"
              type="radio"
              name="claim-match-person"
              :value="candidate.id"
            />
            <span class="font-medium">{{ candidate.display_name || candidate.id }}</span>
            <span v-if="candidate.date_of_birth" class="text-xs text-gray-500">
              · {{ candidate.date_of_birth }}
            </span>
          </li>
        </ul>
        <UAlert
          v-if="claimMatchError"
          class="mt-3"
          color="error"
          variant="subtle"
          :description="claimMatchError"
        />
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="claimMatchOpen = false"
          />
          <UButton
            v-if="claimMatchTarget"
            color="neutral"
            variant="outline"
            label="Open worker claims"
            :to="claimMatchTarget.link"
          />
          <UButton
            color="success"
            label="Approve selected match"
            :disabled="claimMatchCandidates.length === 0"
            :loading="claimMatchSaving"
            @click="submitClaimMatch"
          />
        </div>
      </template>
    </UModal>

    <UModal
      v-model:open="claimRejectOpen"
      title="Reject worker claim"
      :description="
        claimRejectTarget
          ? `Rejecting ${claimRejectTarget.title}`
          : 'Give a reason for the rejection.'
      "
      :dismissible="false"
    >
      <template #body>
        <UFormField label="Reason for rejection" required>
          <UInput
            v-model="claimRejectReason"
            placeholder="For example: details do not match the worker register"
            class="w-full"
          />
        </UFormField>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton
            color="neutral"
            variant="ghost"
            label="Cancel"
            @click="claimRejectOpen = false"
          />
          <UButton
            color="error"
            label="Reject claim"
            :loading="claimRejectSaving"
            @click="submitClaimReject"
          />
        </div>
      </template>
    </UModal>
  </div>
</template>
