import type { H3Event } from 'h3'
import { COLLECTIONS } from '@afc/shared'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import { updateItem, type PortalScope } from './portal'
import { writeOfficeAudit } from './office'
import { notifyTelegramPeople, notifyTelegramUser } from './telegram-notify'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
  type TelegramMiniAccess,
} from './telegram-mini-access'

export type LeaveDecisionStage = 'zonal' | 'area'

export async function requireTelegramLeaveAccess(
  event: H3Event,
  options: { requireUser?: boolean } = {},
): Promise<TelegramMiniAccess> {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.canViewLeave) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot manage leave',
      data: { code: 'forbidden' },
    })
  }
  if (options.requireUser && !access.userId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your Telegram link has no portal login attached',
      data: { code: 'no_user_link' },
    })
  }
  return access
}

export function telegramBranchAllowed(
  access: TelegramMiniAccess,
  branchId: string | null,
): boolean {
  if (access.allBranches) return true
  if (!branchId) return false
  return access.branches.some((entry) => entry.id === branchId)
}

export interface LeaveUnit {
  branchId: string | null
  branchName: string | null
  zoneId: string | null
  zoneName: string | null
  zoneLeaderPerson: string | null
  areaId: string | null
  areaName: string | null
  areaOverseerPerson: string | null
}

interface BranchLookup {
  id: string
  name?: string | null
  zone?: string | null
  area?: string | null
}
interface ZoneLookup {
  id: string
  name?: string | null
  leader?: string | null
  area?: string | null
}
interface AreaLookup {
  id: string
  name?: string | null
  overseer?: string | null
}

function emptyLeaveUnit(): LeaveUnit {
  return {
    branchId: null,
    branchName: null,
    zoneId: null,
    zoneName: null,
    zoneLeaderPerson: null,
    areaId: null,
    areaName: null,
    areaOverseerPerson: null,
  }
}

async function fetchBranchLookup(
  event: H3Event,
  token: string,
  branchId: string,
): Promise<BranchLookup | null> {
  const res = await directusFetch<{ data: BranchLookup | null }>(
    event,
    `/items/branches/${branchId}`,
    { accessToken: token, query: { fields: 'id,name,zone,area' } },
  ).catch(() => ({ data: null }))
  return res.data
}

async function fetchZoneLookup(
  event: H3Event,
  token: string,
  zoneId: string,
): Promise<ZoneLookup | null> {
  const res = await directusFetch<{ data: ZoneLookup | null }>(
    event,
    `/items/zones/${zoneId}`,
    { accessToken: token, query: { fields: 'id,name,leader,area' } },
  ).catch(() => ({ data: null }))
  return res.data
}

async function fetchAreaLookup(
  event: H3Event,
  token: string,
  areaId: string,
): Promise<AreaLookup | null> {
  const res = await directusFetch<{ data: AreaLookup | null }>(
    event,
    `/items/areas/${areaId}`,
    { accessToken: token, query: { fields: 'id,name,overseer' } },
  ).catch(() => ({ data: null }))
  return res.data
}

/** Stage currently awaiting a decision, or null when the row is final. */
export function leaveDecisionStage(status: unknown): LeaveDecisionStage | null {
  if (status === 'pending') return 'zonal'
  if (status === 'pending_area') return 'area'
  return null
}

export function leaveStageLabel(status: unknown): string {
  if (status === 'pending') return 'Awaiting zonal pastor'
  if (status === 'pending_area') return 'Awaiting area approval'
  if (status === 'approved') return 'Approved'
  if (status === 'rejected') return 'Rejected'
  return String(status ?? '')
}

function applyBranchLookup(unit: LeaveUnit, branch: BranchLookup | null): void {
  if (!branch) return
  unit.branchName = branch.name ? String(branch.name) : null
  unit.zoneId = branch.zone ? String(branch.zone) : unit.zoneId
  unit.areaId = branch.area ? String(branch.area) : unit.areaId
}

function applyZoneLookup(unit: LeaveUnit, zone: ZoneLookup | null): void {
  if (!zone) return
  unit.zoneName = zone.name ? String(zone.name) : null
  unit.zoneLeaderPerson = zone.leader ? String(zone.leader) : null
  unit.areaId = zone.area ? String(zone.area) : unit.areaId
}

function applyAreaLookup(unit: LeaveUnit, area: AreaLookup | null): void {
  if (!area) return
  unit.areaName = area.name ? String(area.name) : null
  unit.areaOverseerPerson = area.overseer ? String(area.overseer) : null
}

export async function loadLeaveUnit(
  event: H3Event,
  token: string,
  branchId: string | null | undefined,
  fallbackZoneId?: string | null,
): Promise<LeaveUnit> {
  const unit = emptyLeaveUnit()
  unit.branchId = branchId ? String(branchId) : null
  unit.zoneId = fallbackZoneId ? String(fallbackZoneId) : null
  if (unit.branchId) {
    applyBranchLookup(unit, await fetchBranchLookup(event, token, unit.branchId))
  }
  if (unit.zoneId) {
    applyZoneLookup(unit, await fetchZoneLookup(event, token, unit.zoneId))
  }
  if (unit.areaId) {
    applyAreaLookup(unit, await fetchAreaLookup(event, token, unit.areaId))
  }
  return unit
}

/** The first stage a new request lands on (skip zonal when there is no
 * different zonal pastor to review it). */
export function initialLeaveStatus(
  requesterPersonId: string | null | undefined,
  unit: LeaveUnit,
): 'pending' | 'pending_area' {
  if (!unit.zoneId || !unit.zoneLeaderPerson) return 'pending_area'
  if (requesterPersonId && unit.zoneLeaderPerson === String(requesterPersonId)) {
    return 'pending_area'
  }
  return 'pending'
}

function rolesOfScope(scope: PortalScope): Set<string> {
  return new Set([...(scope.roles ?? []), scope.role].map((entry) => String(entry)))
}

function isZonalApprover(
  scope: PortalScope,
  unit: LeaveUnit,
  roles: Set<string>,
  personId: string,
): boolean {
  if (personId && unit.zoneLeaderPerson && personId === unit.zoneLeaderPerson) {
    return true
  }
  if (!roles.has('zone_admin')) return false
  if (unit.zoneId && (scope.zoneIds ?? []).includes(unit.zoneId)) return true
  return Boolean(unit.branchId && (scope.branchIds ?? []).includes(unit.branchId))
}

function isAreaApprover(
  scope: PortalScope,
  unit: LeaveUnit,
  roles: Set<string>,
  personId: string,
): boolean {
  if (personId && unit.areaOverseerPerson && personId === unit.areaOverseerPerson) {
    return true
  }
  if (!roles.has('area_admin')) return false
  if (!unit.areaId) return scope.isArea
  return scope.isArea && (!scope.areaId || scope.areaId === unit.areaId)
}

export function canDecideLeaveStage(
  scope: PortalScope,
  unit: LeaveUnit,
  stage: LeaveDecisionStage,
): boolean {
  const roles = rolesOfScope(scope)
  if (roles.has('super_admin')) return true
  const personId = scope.session.user.personId ? String(scope.session.user.personId) : ''
  return stage === 'zonal'
    ? isZonalApprover(scope, unit, roles, personId)
    : isAreaApprover(scope, unit, roles, personId)
}

export async function leaveLookupToken(
  event: H3Event,
  scope: PortalScope,
): Promise<string> {
  return directusAdminToken(event).catch(() => scope.token)
}

export async function notifyLeaveApprovers(
  event: H3Event,
  unit: LeaveUnit,
  stage: LeaveDecisionStage,
  text: string,
): Promise<void> {
  const personId = stage === 'zonal' ? unit.zoneLeaderPerson : unit.areaOverseerPerson
  if (!personId) return
  await notifyTelegramPeople(event, [personId], text).catch(() => 0)
}

export async function notifyLeaveRequester(
  event: H3Event,
  requesterUserId: string | null | undefined,
  requesterPersonId: string | null | undefined,
  text: string,
): Promise<void> {
  if (requesterPersonId) {
    const sent = await notifyTelegramPeople(event, [requesterPersonId], text).catch(
      () => 0,
    )
    if (sent > 0) return
  }
  if (requesterUserId) {
    await notifyTelegramUser(event, requesterUserId, text).catch(() => 0)
  }
}

export interface LeaveDecisionResult {
  row: Record<string, unknown>
  status: string
  stage: LeaveDecisionStage
  final: boolean
}

interface DecisionBuild {
  patch: Record<string, unknown>
  nextStatus: string
  detail: string
  final: boolean
}

function buildDecisionPatch(
  stage: LeaveDecisionStage,
  decision: 'approved' | 'rejected',
  actor: string,
  now: string,
): DecisionBuild {
  if (stage === 'area') {
    return {
      patch: { status: decision, decided_by: actor, decided_at: now },
      nextStatus: decision,
      detail: `Area ${decision === 'approved' ? 'approved' : 'rejected'}`,
      final: true,
    }
  }
  if (decision === 'approved') {
    return {
      patch: {
        status: 'pending_area',
        zonal_decided_by: actor,
        zonal_decided_at: now,
      },
      nextStatus: 'pending_area',
      detail: 'Zonal pastor approved — awaiting area approval',
      final: false,
    }
  }
  return {
    patch: {
      status: 'rejected',
      zonal_decided_by: actor,
      zonal_decided_at: now,
      decided_by: actor,
      decided_at: now,
    },
    nextStatus: 'rejected',
    detail: 'Rejected by zonal pastor',
    final: true,
  }
}

function throwWrongStage(stage: LeaveDecisionStage): never {
  throw createError({
    statusCode: 403,
    statusMessage:
      stage === 'zonal'
        ? 'Only the zonal pastor (or zone admin) can review this stage'
        : 'Only the area overseer (or area admin) can give final approval for a Pastor',
    data: { code: 'wrong_approval_stage', stage },
  })
}

async function notifyAfterDecision(
  event: H3Event,
  input: {
    stage: LeaveDecisionStage
    decision: 'approved' | 'rejected'
    nextStatus: string
    row: Record<string, unknown>
    unit: LeaveUnit
    portalLink: string
  },
): Promise<void> {
  if (input.stage === 'zonal' && input.decision === 'approved') {
    await notifyLeaveApprovers(
      event,
      input.unit,
      'area',
      [
        '📝 Pastor leave request awaiting area approval',
        `Pastor: ${String(input.row.requester_name ?? input.row.requester_person ?? '')}`,
        `Dates: ${String(input.row.start_date ?? '')} to ${String(input.row.end_date ?? '')}`,
        `Open: ${input.portalLink}`,
      ].join('\n'),
    )
    return
  }
  await notifyLeaveRequester(
    event,
    input.row.requester_user as string | null,
    input.row.requester_person as string | null,
    [
      `📝 Leave request ${input.nextStatus === 'rejected' ? 'rejected' : 'approved'}`,
      `${String(input.row.start_date ?? '')} to ${String(input.row.end_date ?? '')}`,
      `Open: ${input.portalLink}`,
    ].join('\n'),
  )
}

function requireDecidableStage(
  row: Record<string, unknown>,
  scope: PortalScope,
  unit: LeaveUnit,
): LeaveDecisionStage {
  const stage = leaveDecisionStage(row.status)
  if (!stage) {
    throw createError({
      statusCode: 409,
      statusMessage: 'This leave request has already been decided',
      data: { code: 'not_pending' },
    })
  }
  if (!canDecideLeaveStage(scope, unit, stage)) throwWrongStage(stage)
  return stage
}

/** Apply a zonal or area decision to a leave request row. */
export async function decideLeaveRequest(
  event: H3Event,
  input: {
    scope: PortalScope
    row: Record<string, unknown>
    decision: 'approved' | 'rejected'
    unit: LeaveUnit
    portalLink: string
  },
): Promise<LeaveDecisionResult> {
  const { scope, row, decision, unit, portalLink } = input
  const stage = requireDecidableStage(row, scope, unit)
  const now = new Date().toISOString()
  const actor = scope.session.user.id
  const built = buildDecisionPatch(stage, decision, actor, now)
  const id = String(row.id)
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    COLLECTIONS.leaveRequests,
    id,
    built.patch,
  )
  await writeOfficeAudit(event, scope, COLLECTIONS.leaveRequestEvents, {
    leave_request: id,
    event_type: 'status_changed',
    detail: built.detail,
    actor_user: actor,
    created_at: now,
  })
  await notifyAfterDecision(event, {
    stage,
    decision,
    nextStatus: built.nextStatus,
    row,
    unit,
    portalLink,
  })
  return {
    row: updated,
    status: built.nextStatus,
    stage,
    final: built.final,
  }
}
