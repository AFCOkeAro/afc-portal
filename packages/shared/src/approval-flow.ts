import type { CollectionName } from './collections'

/**
 * Approval Flow catalogue (restructure Phase 3, Admin → Approval Flow).
 *
 * The portal's approvals remain owned by their source modules — this
 * catalogue only describes the chains and labels the central inbox shows.
 * No approval can be granted here that the module route would refuse: the
 * inbox calls the same module endpoints and inherits their scope,
 * separation-of-duties and transition checks.
 */
export type ApprovalModuleKey =
  | 'leave'
  | 'transfer'
  | 'worker_claim'
  | 'funeral'
  | 'marriage'
  | 'event_resource'
  | 'invite'
  | 'youth_purse'
  | 'department_purse'

export interface ApprovalChainStep {
  label: string
  detail: string
}

export interface ApprovalChainDefinition {
  key: ApprovalModuleKey
  label: string
  icon: string
  description: string
  trigger: string
  steps: readonly ApprovalChainStep[]
  /** Source collection whose read/update grants gate the central view. */
  collection: CollectionName | null
  /** Route that owns the full register. */
  sourceRoute: string
  /** Short statement of the terminal decisions the source route accepts. */
  decisions: readonly string[]
}

export const APPROVAL_CHAINS: readonly ApprovalChainDefinition[] = [
  {
    key: 'leave',
    label: 'Leave requests',
    icon: 'i-lucide-calendar-range',
    description:
      'Staff leave filed on the Leave page waits for a deciding officer in the same scope; the requester cannot decide their own request.',
    trigger: 'pending leave request',
    steps: [
      { label: 'Pending', detail: 'Requester submits dates and reason.' },
      {
        label: 'Deciding officer',
        detail:
          'A different staff member with leave update in branch/zone/area scope approves or rejects.',
      },
      {
        label: 'Decided',
        detail: 'The status, decider and timestamp are stamped and the trail recorded.',
      },
    ],
    collection: 'leave_requests' as CollectionName,
    sourceRoute: '/leave?tab=approvals',
    decisions: ['approved', 'rejected'],
  },
  {
    key: 'transfer',
    label: 'Branch transfers',
    icon: 'i-lucide-arrow-right-left',
    description:
      'Transfer requests move a person to another branch or an outside-area destination; approval also moves the person’s home branch.',
    trigger: 'requested / escalated transfer',
    steps: [
      { label: 'Requested', detail: 'Office records the move and reason.' },
      {
        label: 'Review',
        detail:
          'Requested, zonal, area or HQ-escalated rows remain open until a transfers updater decides.',
      },
      {
        label: 'Approved / rejected / completed',
        detail: 'Approval moves the home branch where a destination exists.',
      },
    ],
    collection: 'transfers' as CollectionName,
    sourceRoute: '/transfers',
    decisions: ['approved', 'rejected', 'completed'],
  },
  {
    key: 'worker_claim',
    label: 'Worker claims',
    icon: 'i-lucide-badge-check',
    description:
      'A worker claim is reviewed against the worker register; approval links or imports the person, stores a headshot and may issue a login.',
    trigger: 'pending worker claim',
    steps: [
      { label: 'Pending', detail: 'Worker-submitted or desk-assisted claim.' },
      {
        label: 'Reviewer',
        detail:
          'A worker-claims updater in scope approves, matching or importing the person, or rejects with a reason.',
      },
      {
        label: 'Recorded',
        detail:
          'Approval/rejection is stamped on the claim and the sheet mirrors when configured.',
      },
    ],
    collection: 'worker_claims' as CollectionName,
    sourceRoute: '/workers/claims',
    decisions: ['approved', 'rejected'],
  },
  {
    key: 'funeral',
    label: 'Funeral programme songs',
    icon: 'i-lucide-music',
    description:
      'A funeral programme needs both family documents and at least one song before the music director approves its songs.',
    trigger: 'reported funeral case',
    steps: [
      {
        label: 'Reported',
        detail: 'Papers and the song programme are built in the case.',
      },
      {
        label: 'Music director',
        detail:
          'Approval is refused until both documents exist and the programme has at least one song.',
      },
      {
        label: 'Approved',
        detail:
          'The stage moves to approved; later document edits return it for re-approval.',
      },
    ],
    collection: 'funeral_cases' as CollectionName,
    sourceRoute: '/funerals',
    decisions: ['approved'],
  },
  {
    key: 'marriage',
    label: 'Marriage gates',
    icon: 'i-lucide-heart-handshake',
    description:
      'The marriage pipeline records a zonal review signature and an Area Overseer review signature as the case passes those gates.',
    trigger: 'zonal_review or overseer_review case',
    steps: [
      {
        label: 'Zonal review',
        detail: 'A zonal pastor, Area staff member or above signs the zonal gate.',
      },
      {
        label: 'Overseer review',
        detail: 'An Area Overseer or above signs the overseer gate.',
      },
      {
        label: 'Audit',
        detail:
          'Each signature is appended to the case event trail without moving the stage.',
      },
    ],
    collection: 'marriage_cases' as CollectionName,
    sourceRoute: '/marriage?tab=pipeline',
    decisions: ['zonal approval signed', 'overseer approval signed'],
  },
  {
    key: 'event_resource',
    label: 'Participant resources',
    icon: 'i-lucide-folder-open',
    description:
      'Contributors submit links or uploads to an event’s participant Resources; only approved items appear on the attendee shelf.',
    trigger: 'pending event resource',
    steps: [
      { label: 'Pending', detail: 'Link or upload waits in the event’s resource queue.' },
      {
        label: 'Event manager',
        detail: 'An event_resources updater approves or rejects the item in event scope.',
      },
      {
        label: 'Approved / rejected',
        detail: 'Approved items become visible; rejected items stay off the shelf.',
      },
    ],
    collection: 'event_resources' as CollectionName,
    sourceRoute: '/events',
    decisions: ['approved', 'rejected'],
  },
  {
    key: 'invite',
    label: 'Event invitations',
    icon: 'i-lucide-mail-plus',
    description:
      'Invites that need event-level approval or exceed a member’s rate limit wait as pending or blocked-rate-limit until branch admin and above approve them.',
    trigger: 'pending_approval or blocked_rate_limit invite',
    steps: [
      { label: 'Held', detail: 'The invite cannot send while held for approval.' },
      {
        label: 'Branch admin and above',
        detail: 'Approval moves the invite to queued; opt-outs have no approval path.',
      },
      { label: 'Queued', detail: 'The normal delivery path sends it.' },
    ],
    collection: 'event_invites' as CollectionName,
    sourceRoute: '/events',
    decisions: ['queued'],
  },
  {
    key: 'youth_purse',
    label: 'Youth Purse outflows',
    icon: 'i-lucide-wallet',
    description:
      'Youth Purse outflows need their assigned Youth Leader/Head approver first, then the Youth Secretary or an administrator to disburse.',
    trigger: 'pending Youth Purse outflow',
    steps: [
      { label: 'Pending', detail: 'Outflow waits for its assigned approver.' },
      { label: 'Approved', detail: 'The assigned active approver approves it.' },
      {
        label: 'Disbursed',
        detail: 'The Youth Secretary or administrator disburses approved funds.',
      },
    ],
    collection: 'youth_profiles' as CollectionName,
    sourceRoute: '/youth/purse',
    decisions: ['approved', 'rejected', 'disbursed'],
  },
  {
    key: 'department_purse',
    label: 'Department / Group Purse outflows',
    icon: 'i-lucide-landmark',
    description:
      'Department and Group purse outflows follow the group’s approvers then a treasurer, secretary, leader or administrator for disbursement.',
    trigger: 'pending Department / Group Purse outflow',
    steps: [
      {
        label: 'Pending',
        detail: 'Outflow waits for an eligible approver for that purse.',
      },
      { label: 'Approved', detail: 'An eligible group/department approver approves it.' },
      {
        label: 'Disbursed',
        detail: 'A permitted treasurer, leader, secretary or administrator disburses it.',
      },
    ],
    collection: 'departments' as CollectionName,
    sourceRoute: '/department-purse',
    decisions: ['approved', 'rejected', 'disbursed'],
  },
]

export interface ApprovalFlowItem {
  key: string
  module: ApprovalModuleKey
  sourceId: string
  title: string
  subtitle: string
  requester: string
  status: string
  date: string | null
  decidedAt: string | null
  decidedBy: string | null
  amount: number | null
  link: string
  pending: boolean
  canApprove: boolean
  canReject: boolean
  canDisburse: boolean
  rejectNeedsReason?: boolean
  inlineActions?: boolean
  eventId?: string
}

export const APPROVAL_MODULE_LABELS: Record<ApprovalModuleKey, string> =
  Object.fromEntries(APPROVAL_CHAINS.map((chain) => [chain.key, chain.label])) as Record<
    ApprovalModuleKey,
    string
  >

export function approvalChainFor(key: ApprovalModuleKey): ApprovalChainDefinition {
  return APPROVAL_CHAINS.find((chain) => chain.key === key) ?? APPROVAL_CHAINS[0]!
}

export const APPROVAL_STATUS_LABELS: Record<string, string> = {
  pending: 'Pending',
  approved: 'Approved',
  rejected: 'Rejected',
  completed: 'Completed',
  cancelled: 'Cancelled',
  requested: 'Requested',
  zonal_approved: 'Zonal approved',
  area_approved: 'Area approved',
  hq_escalated: 'HQ escalated',
  reported: 'Reported',
  scheduled: 'Scheduled',
  held: 'Held',
  zonal_review: 'Zonal review',
  overseer_review: 'Overseer review',
  pending_approval: 'Pending approval',
  blocked_rate_limit: 'Blocked — rate limit',
  blocked_optout: 'Blocked — opt-out',
  queued: 'Queued',
  disbursed: 'Disbursed',
}

export function approvalStatusLabel(status: string | null | undefined): string {
  if (!status) return 'Unknown'
  return APPROVAL_STATUS_LABELS[status] ?? status.replace(/_/g, ' ')
}
