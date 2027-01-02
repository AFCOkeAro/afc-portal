import type { H3Event } from 'h3'
import { z } from 'zod'
import { LEAVE_TYPES } from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import type { TelegramMiniAccess } from '../../../utils/telegram-mini-access'
import { isPastorPerson } from '../../../utils/pastor-people'
import {
  initialLeaveStatus,
  leaveStageLabel,
  loadLeaveUnit,
  notifyLeaveApprovers,
  requireTelegramLeaveAccess,
  telegramBranchAllowed,
} from '../../../utils/leave-workflow'
import { telegramPortalLink } from '../../../utils/telegram-notify'

const schema = z.object({
  requester_person: z.string().uuid(),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  end_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  leave_type: z.enum(LEAVE_TYPES),
  reason: z.string().trim().min(1).max(1000),
})

interface PersonBranchRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  branch?: string | null
}

function personDisplayName(row: PersonBranchRow | null | undefined): string {
  if (!row) return 'Pastor'
  return (
    [row.preferred_name || row.first_name, row.last_name].filter(Boolean).join(' ') ||
    'Pastor'
  )
}

function validationError(statusMessage: string, code: string): never {
  throw createError({ statusCode: 422, statusMessage, data: { code } })
}

async function resolvePastorBranch(
  event: H3Event,
  token: string,
  access: TelegramMiniAccess,
  personId: string,
): Promise<{ name: string; branch: string }> {
  const pastorCheck = await isPastorPerson(event, access.scope, personId)
  if (!pastorCheck.person) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That Pastor record was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  if (!pastorCheck.isPastor) {
    validationError('Leave requests can only be submitted for Pastors', 'pastor_only')
  }
  const res = await directusFetch<{ data: PersonBranchRow | null }>(
    event,
    `/items/people/${personId}`,
    {
      accessToken: token,
      query: { fields: 'id,first_name,last_name,preferred_name,branch' },
    },
  ).catch(() => ({ data: null }))
  const branch = res.data?.branch ? String(res.data.branch) : null
  if (!branch) validationError('That Pastor has no branch on record', 'branch_missing')
  if (!telegramBranchAllowed(access, branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That Pastor is outside your church scope',
      data: { code: 'branch_out_of_scope' },
    })
  }
  return { name: personDisplayName(res.data), branch }
}

async function insertLeaveRequest(
  event: H3Event,
  token: string,
  access: TelegramMiniAccess,
  input: {
    form: z.infer<typeof schema>
    branch: string
    zone: string | null
    status: string
    now: string
  },
): Promise<Record<string, unknown>> {
  const res = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/leave_requests',
    {
      method: 'POST',
      accessToken: token,
      body: {
        requester_user: access.userId ?? null,
        requester_person: input.form.requester_person,
        branch: input.branch,
        zone: input.zone,
        start_date: input.form.start_date,
        end_date: input.form.end_date,
        leave_type: input.form.leave_type,
        reason: input.form.reason,
        status: input.status,
        created_by: access.userId ?? null,
      },
    },
  )
  return res.data
}

async function auditCreated(
  event: H3Event,
  input: {
    token: string
    rowId: string
    access: TelegramMiniAccess
    status: string
    now: string
  },
): Promise<void> {
  await directusFetch(event, '/items/leave_request_events', {
    method: 'POST',
    accessToken: input.token,
    body: {
      leave_request: input.rowId,
      event_type: 'created',
      detail: `Request filed from Telegram — ${leaveStageLabel(input.status)}`,
      actor_user: input.access.userId ?? null,
      created_at: input.now,
    },
  }).catch(() => undefined)
}

function leaveNotificationText(
  event: H3Event,
  form: z.infer<typeof schema>,
  personName: string,
  status: string,
): string {
  return [
    `📝 New Pastor leave request — ${leaveStageLabel(status)}`,
    `Pastor: ${personName}`,
    `Dates: ${form.start_date} to ${form.end_date} (${form.leave_type})`,
    `Open: ${telegramPortalLink(event, '/leave')}`,
  ].join('\n')
}

async function createTelegramLeave(
  event: H3Event,
  access: TelegramMiniAccess,
  token: string,
  form: z.infer<typeof schema>,
): Promise<Record<string, unknown>> {
  const pastor = await resolvePastorBranch(event, token, access, form.requester_person)
  const unit = await loadLeaveUnit(event, token, pastor.branch, null)
  const status = initialLeaveStatus(form.requester_person, unit)
  const now = new Date().toISOString()
  const created = await insertLeaveRequest(event, token, access, {
    form,
    branch: pastor.branch,
    zone: unit.zoneId,
    status,
    now,
  })
  const rowId = String(created.id)
  await auditCreated(event, { token, rowId, access, status, now })
  void notifyLeaveApprovers(
    event,
    unit,
    status === 'pending' ? 'zonal' : 'area',
    leaveNotificationText(event, form, pastor.name, status),
  ).catch(() => undefined)
  return {
    ...created,
    id: rowId,
    requester_name: pastor.name,
    approval_stage: status === 'pending' ? 'zonal' : 'area',
    stage_label: leaveStageLabel(status),
  }
}

/** POST /api/telegram/mini/leave — file a Pastor leave request from Telegram. */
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
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a Pastor, dates, type and reason',
      data: { code: 'validation_error' },
    })
  }
  if (parsed.data.end_date < parsed.data.start_date) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The end date must be on or after the start date',
      data: { code: 'invalid_dates' },
    })
  }
  const token = await directusAdminToken(event)
  return { data: await createTelegramLeave(event, access, token, parsed.data) }
})
