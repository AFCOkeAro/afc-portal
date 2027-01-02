import type { H3Event } from 'h3'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import type { TelegramMiniAccess } from '../../../utils/telegram-mini-access'
import { loadPastorLeaveOptions } from '../../../utils/pastor-people'
import {
  canDecideLeaveStage,
  leaveDecisionStage,
  leaveStageLabel,
  loadLeaveUnit,
  requireTelegramLeaveAccess,
  type LeaveUnit,
} from '../../../utils/leave-workflow'

interface LeaveRow {
  id: string
  requester_user: string | null
  requester_person: string | null
  leave_type: string
  start_date: string
  end_date: string
  reason: string | null
  status: string
  branch: string | null
  zone: string | null
  decided_by: string | null
  decided_at: string | null
  zonal_decided_by: string | null
  zonal_decided_at: string | null
  created_at: string | null
}
interface PersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
}

function displayName(row: PersonRow | undefined): string {
  if (!row) return 'Pastor'
  const first = row.preferred_name || row.first_name
  return [first, row.last_name].filter(Boolean).join(' ') || 'Pastor'
}

function leaveScopeFilter(access: TelegramMiniAccess): Record<string, unknown> {
  const branchIds = access.allBranches ? null : access.branches.map((branch) => branch.id)
  const scopeOr: Array<Record<string, unknown>> = []
  if (branchIds === null) scopeOr.push({ id: { _nnull: true } })
  else if (branchIds.length > 0) scopeOr.push({ branch: { _in: branchIds } })
  if (access.userId) scopeOr.push({ requester_user: { _eq: access.userId } })
  if (access.personId) scopeOr.push({ requester_person: { _eq: access.personId } })
  return scopeOr.length > 0
    ? { _or: scopeOr }
    : { id: { _eq: '00000000-0000-0000-0000-000000000000' } }
}

async function loadLeaveRows(
  event: H3Event,
  token: string,
  access: TelegramMiniAccess,
): Promise<LeaveRow[]> {
  const res = await directusFetch<{ data: LeaveRow[] }>(event, '/items/leave_requests', {
    accessToken: token,
    query: {
      filter: leaveScopeFilter(access),
      fields:
        'id,requester_user,requester_person,leave_type,start_date,end_date,reason,status,branch,zone,decided_by,decided_at,zonal_decided_by,zonal_decided_at,created_at',
      sort: '-created_at',
      limit: 100,
    },
  }).catch(() => ({ data: [] as LeaveRow[] }))
  return res.data ?? []
}

async function loadRequesterNames(
  event: H3Event,
  token: string,
  rows: LeaveRow[],
): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      rows
        .map((row) => row.requester_person)
        .filter((value): value is string => Boolean(value)),
    ),
  ]
  const names = new Map<string, string>()
  if (ids.length === 0) return names
  const res = await directusFetch<{ data: PersonRow[] }>(event, '/items/people', {
    accessToken: token,
    query: {
      filter: { id: { _in: ids } },
      fields: 'id,first_name,last_name,preferred_name',
      limit: ids.length,
    },
  }).catch(() => ({ data: [] as PersonRow[] }))
  for (const person of res.data ?? []) names.set(String(person.id), displayName(person))
  return names
}

function createUnitLoader(event: H3Event, token: string) {
  const cache = new Map<string, LeaveUnit>()
  return async (row: LeaveRow): Promise<LeaveUnit> => {
    const key = `${row.branch ?? ''}|${row.zone ?? ''}`
    const cached = cache.get(key)
    if (cached) return cached
    const unit = await loadLeaveUnit(event, token, row.branch, row.zone)
    cache.set(key, unit)
    return unit
  }
}

async function enrichLeaveRow(
  row: LeaveRow,
  access: TelegramMiniAccess,
  names: Map<string, string>,
  unitFor: (row: LeaveRow) => Promise<LeaveUnit>,
): Promise<Record<string, unknown>> {
  const unit = await unitFor(row)
  const stage = leaveDecisionStage(row.status)
  return {
    ...row,
    requester_name: row.requester_person
      ? (names.get(String(row.requester_person)) ?? 'Pastor')
      : 'Pastor',
    approval_stage: stage,
    stage_label: leaveStageLabel(row.status),
    can_decide: stage ? canDecideLeaveStage(access.scope, unit, stage) : false,
    is_own_pastor: Boolean(access.personId && row.requester_person === access.personId),
    branch_name: unit.branchName,
    zone_name: unit.zoneName,
    area_name: unit.areaName,
  }
}

async function loadVisiblePastors(
  event: H3Event,
  access: TelegramMiniAccess,
): Promise<Awaited<ReturnType<typeof loadPastorLeaveOptions>>> {
  try {
    const options = await loadPastorLeaveOptions(event, access.scope)
    if (access.allBranches) return options ?? []
    const allowed = new Set(access.branches.map((branch) => branch.id))
    return (options ?? []).filter((row) => row.branch !== null && allowed.has(row.branch))
  } catch {
    return []
  }
}

/** GET /api/telegram/mini/leave — leave requests and approval queue. */
export default defineEventHandler(async (event) => {
  const access = await requireTelegramLeaveAccess(event)
  const token = await directusAdminToken(event)
  const [rows, pastors] = await Promise.all([
    loadLeaveRows(event, token, access),
    loadVisiblePastors(event, access),
  ])
  const names = await loadRequesterNames(event, token, rows)
  const unitFor = createUnitLoader(event, token)
  const requests = await Promise.all(
    rows.map((row) => enrichLeaveRow(row, access, names, unitFor)),
  )
  return {
    data: {
      requests,
      pastors,
      can_create: Boolean(access.userId || access.personId),
      my_person_id: access.personId,
      my_user_id: access.userId,
      my_role_label: access.roleLabel,
    },
  }
})
