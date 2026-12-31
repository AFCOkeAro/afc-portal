import { COLLECTIONS, leaveDecisionSchema, leaveEditSchema } from '@afc/shared'
import type { PortalScope } from '../../utils/portal'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwValidation,
  updateItem,
} from '../../utils/portal'
import { logScopedQuery, officeBranchScope, writeOfficeAudit } from '../../utils/office'
import { telegramPortalLink } from '../../utils/telegram-notify'
import {
  decideLeaveRequest,
  leaveLookupToken,
  loadLeaveUnit,
} from '../../utils/leave-workflow'

async function handleDecision(
  event: Parameters<typeof getPortalScope>[0],
  scope: PortalScope,
  row: Record<string, unknown>,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  requireCan(scope, COLLECTIONS.leaveRequests, 'update')
  const parsed = leaveDecisionSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  if (row.requester_user === scope.session.user.id) {
    throw createError({
      statusCode: 403,
      statusMessage:
        'A deciding officer cannot decide their own request — direct it to another officer',
      data: { code: 'not_own_decision' },
    })
  }
  const lookupToken = await leaveLookupToken(event, scope)
  const unit = await loadLeaveUnit(
    event,
    lookupToken,
    typeof row.branch === 'string' ? row.branch : null,
    typeof row.zone === 'string' ? row.zone : null,
  )
  const result = await decideLeaveRequest(event, {
    scope,
    row,
    decision: parsed.data.status,
    unit,
    portalLink: telegramPortalLink(event, '/leave'),
  })
  return result.row
}

function assertEditable(scope: PortalScope, row: Record<string, unknown>): void {
  if (row.status !== 'pending' && row.status !== 'pending_area') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Only a pending request can be changed',
      data: { code: 'not_pending' },
    })
  }
  if (row.requester_user !== scope.session.user.id) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only the requester can edit a pending request',
      data: { code: 'not_requester' },
    })
  }
}

function assertValidEdit(
  row: Record<string, unknown>,
  parsed: { data: Record<string, unknown> },
): void {
  if (Object.keys(parsed.data).length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update',
      data: { code: 'empty_patch' },
    })
  }
  const start = (parsed.data.start_date ?? row.start_date) as string
  const end = (parsed.data.end_date ?? row.end_date) as string
  if (start > end) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The end date must be on or after the start date',
      data: {
        code: 'invalid_dates',
        fields: { end_date: 'End date is before start date' },
      },
    })
  }
}

async function handleEdit(
  event: Parameters<typeof getPortalScope>[0],
  scope: PortalScope,
  row: Record<string, unknown>,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  assertEditable(scope, row)
  const parsed = leaveEditSchema.safeParse(body)
  if (!parsed.success) throwValidation(parsed.error)
  assertValidEdit(row, parsed)
  const id = String(row.id)
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    COLLECTIONS.leaveRequests,
    id,
    { ...parsed.data },
  )
  await writeOfficeAudit(event, scope, COLLECTIONS.leaveRequestEvents, {
    leave_request: id,
    event_type: 'updated',
    detail: `Edited ${Object.keys(parsed.data).join(', ')}`,
    actor_user: scope.session.user.id,
    created_at: new Date().toISOString(),
  })
  return updated
}

/**
 * PATCH /api/leave-requests/:id — requester edits or staged officer decisions.
 * `pending` awaits the zonal pastor; `pending_area` awaits area approval. The
 * decision path delegates to leave-workflow so portal and Telegram share the
 * same escalation, audit and notification rules.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, COLLECTIONS.leaveRequests, 'read')
  const body = (await readBody(event)) as Record<string, unknown>
  const id = String(getRouterParam(event, 'id'))
  const row = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    COLLECTIONS.leaveRequests,
    id,
    { scope: officeBranchScope(scope) },
  )
  const isDecision = body.status !== undefined
  logScopedQuery(scope, 'leave-requests.patch', {
    id,
    kind: isDecision ? 'decision' : 'edit',
  })
  const updated = isDecision
    ? await handleDecision(event, scope, row, body)
    : await handleEdit(event, scope, row, body)
  return { data: updated }
})
