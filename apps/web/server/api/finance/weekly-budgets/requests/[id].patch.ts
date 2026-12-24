import { z } from 'zod'
import { getPortalScope, requireCan, throwValidation } from '../../../../utils/portal'
import { assertBudgetScopeTarget, moneyNumber } from '../../../../utils/finance-real'
import { adminFetch } from '../../../../utils/finance-templates'

const schema = z.object({
  action: z.enum([
    'branch_approve',
    'branch_reject',
    'zonal_approve',
    'zonal_reject',
    'witness',
  ]),
  approved_amount: z.coerce.number().min(0).optional(),
  reject_reason: z.string().trim().max(500).optional(),
  witness_name: z.string().trim().max(160).optional(),
})

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  const id = String(getRouterParam(event, 'id') ?? '')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const request = await adminFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/finance_weekly_budget_requests/${encodeURIComponent(id)}`,
  ).then((res) => res.data)
  if (!request) throw createError({ statusCode: 404, statusMessage: 'Request not found' })
  const branchId = String(request.branch)
  assertBudgetScopeTarget(scope, 'branch', branchId, [])
  const branch = await adminFetch<{
    data: { id: string; zone?: string | null; pastor?: string | null } | null
  }>(event, `/items/branches/${branchId}`, { query: { fields: 'id,zone,pastor' } }).then(
    (res) => res.data,
  )
  const zoneId = String(branch?.zone ?? '')
  const zone = zoneId
    ? await adminFetch<{ data: { id: string; leader?: string | null } | null }>(
        event,
        `/items/zones/${zoneId}`,
        { query: { fields: 'id,leader' } },
      ).then((res) => res.data)
    : null
  const personId = scope.session.user.personId
  const isBranchPastor = Boolean(
    branch?.pastor && personId && String(branch.pastor) === personId,
  )
  const isZonalPastor = Boolean(
    zone?.leader && personId && String(zone.leader) === personId,
  )
  const isZoneTreasurer = Boolean(
    zoneId &&
    scope.positionalAccess?.treasurerScopes?.some(
      (entry) => entry.role === 'zone_treasurer' && entry.zone === zoneId,
    ),
  )
  const now = new Date().toISOString()
  const actorName =
    [scope.session.user.firstName].filter(Boolean).join(' ') || scope.session.user.email
  let body: Record<string, unknown>
  if (form.action === 'branch_approve') {
    if (!isBranchPastor && !scope.roles.includes('super_admin')) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Only the branch Pastor can approve this request',
      })
    }
    if (String(request.status) !== 'pending_pastor') {
      throw createError({
        statusCode: 409,
        statusMessage: 'This request is no longer awaiting branch Pastor approval',
      })
    }
    const approved = form.approved_amount ?? moneyNumber(request.requested_amount)
    const over =
      request.over_budget === true || approved > moneyNumber(request.requested_amount)
    body = {
      approved_amount: approved,
      status: over ? 'pending_zonal' : 'approved',
      branch_pastor_by: scope.session.user.id,
      branch_pastor_name: actorName,
      branch_pastor_at: now,
      reject_reason: null,
    }
  } else if (form.action === 'branch_reject') {
    if (!isBranchPastor && !scope.roles.includes('super_admin')) {
      throw createError({
        statusCode: 403,
        statusMessage: 'Only the branch Pastor can reject this request',
      })
    }
    body = {
      status: 'rejected',
      reject_reason: form.reject_reason || 'Rejected by branch Pastor',
      branch_pastor_by: scope.session.user.id,
      branch_pastor_name: actorName,
      branch_pastor_at: now,
    }
  } else if (form.action === 'zonal_approve') {
    if (!isZonalPastor && !isZoneTreasurer && !scope.roles.includes('super_admin')) {
      throw createError({
        statusCode: 403,
        statusMessage:
          'Only the Zonal Pastor or Zone Treasurer can approve this over-budget request',
      })
    }
    if (String(request.status) !== 'pending_zonal') {
      throw createError({
        statusCode: 409,
        statusMessage: 'This request is not awaiting zonal approval',
      })
    }
    body = {
      status: 'approved',
      zonal_approver_role: isZonalPastor ? 'zonal_pastor' : 'zone_treasurer',
      zonal_approved_by: scope.session.user.id,
      zonal_approved_name: actorName,
      zonal_approved_at: now,
      reject_reason: null,
    }
  } else if (form.action === 'zonal_reject') {
    if (!isZonalPastor && !isZoneTreasurer && !scope.roles.includes('super_admin')) {
      throw createError({
        statusCode: 403,
        statusMessage:
          'Only the Zonal Pastor or Zone Treasurer can reject this over-budget request',
      })
    }
    body = {
      status: 'rejected',
      reject_reason: form.reject_reason || 'Over-budget request rejected at zonal level',
      zonal_approver_role: isZonalPastor ? 'zonal_pastor' : 'zone_treasurer',
      zonal_approved_by: scope.session.user.id,
      zonal_approved_name: actorName,
      zonal_approved_at: now,
    }
  } else {
    const isWitness = scope.positionalAccess?.treasurerRoles?.includes('witness') === true
    if (!isWitness && !scope.roles.includes('super_admin')) {
      requireCan(scope, 'branch_financial_records', 'update')
    }
    body = {
      witness_name: form.witness_name || actorName,
      witness_by: scope.session.user.id,
      witness_at: now,
    }
  }
  const saved = await adminFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/finance_weekly_budget_requests/${encodeURIComponent(id)}`,
    { method: 'PATCH', body: { ...body, updated_at: now } },
  )
  return { data: { ...saved.data, id: String(saved.data.id) } }
})
