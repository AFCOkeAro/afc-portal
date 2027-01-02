import type { H3Event } from 'h3'
import { z } from 'zod'
import { directusFetch } from '../../../../../utils/directus'
import { directusAdminToken } from '../../../../../utils/directus-admin'
import type { TelegramMiniAccess } from '../../../../../utils/telegram-mini-access'
import {
  decideLeaveRequest,
  loadLeaveUnit,
  requireTelegramLeaveAccess,
  telegramBranchAllowed,
} from '../../../../../utils/leave-workflow'
import { telegramPortalLink } from '../../../../../utils/telegram-notify'

const schema = z.object({ decision: z.enum(['approved', 'rejected']) })

async function loadRequestRow(
  event: H3Event,
  token: string,
  id: string,
): Promise<Record<string, unknown>> {
  const res = await directusFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/leave_requests/${id}`,
    {
      accessToken: token,
      query: {
        fields:
          'id,requester_user,requester_person,leave_type,start_date,end_date,reason,status,branch,zone,decided_by,decided_at,zonal_decided_by,zonal_decided_at,created_at',
      },
    },
  ).catch(() => ({ data: null }))
  if (!res.data) {
    throw createError({ statusCode: 404, statusMessage: 'Leave request not found' })
  }
  return res.data
}

function assertRowInScope(
  access: TelegramMiniAccess,
  row: Record<string, unknown>,
): void {
  const branchId = row.branch ? String(row.branch) : null
  if (!telegramBranchAllowed(access, branchId)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That leave request is outside your church scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
}

/** POST /api/telegram/mini/leave/:id/decision — zonal/area stage decision. */
export default defineEventHandler(async (event) => {
  const access = await requireTelegramLeaveAccess(event)
  if (!access.userId && !access.personId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Link this Telegram chat to a Pastor profile first',
      data: { code: 'no_user_link' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Choose approve or reject' })
  }
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid leave request id' })
  }
  const token = await directusAdminToken(event)
  const row = await loadRequestRow(event, token, id)
  assertRowInScope(access, row)
  const unit = await loadLeaveUnit(
    event,
    token,
    row.branch ? String(row.branch) : null,
    row.zone ? String(row.zone) : null,
  )
  const actorId = String(access.userId ?? access.personId ?? '')
  const scope = {
    ...access.scope,
    session: {
      ...access.scope.session,
      user: { ...access.scope.session.user, id: actorId },
    },
  }
  const result = await decideLeaveRequest(event, {
    scope,
    row,
    decision: parsed.data.decision,
    unit,
    portalLink: telegramPortalLink(event, '/leave'),
  })
  return { data: { ...result.row, status: result.status, final: result.final } }
})
