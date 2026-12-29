import { financeWeeklyApprovalSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../../../utils/portal'
import { canApproveLateWeek } from '../../../../utils/finance-summary'

/** PATCH /api/finance/weekly-remittances/:id/approval — zone/area late approval. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  if (!canApproveLateWeek(scope)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only zone or area treasurers can approve a delayed past week',
      data: { code: 'zone_approval_required' },
    })
  }
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A remittance id is required' })
  const existing = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'finance_weekly_remittances',
    id,
    { fields: ['id', 'approval_status', 'late_approval_required', 'status'] },
  )
  if (existing.approval_status !== 'pending') {
    throw createError({
      statusCode: 409,
      statusMessage: 'That week is not awaiting zone approval',
      data: { code: 'not_pending_approval' },
    })
  }
  const parsed = financeWeeklyApprovalSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const approved = form.approval_status === 'approved'
  const body: Record<string, unknown> = {
    approval_status: form.approval_status,
    late_reason: form.late_reason ?? null,
    approved_by: scope.session.user.id,
    approved_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    ...(approved ? {} : { status: 'draft' }),
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'finance_weekly_remittances',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id) } }
})
