import { COLLECTIONS, leaveRequestFormSchema } from '@afc/shared'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  resolveBranch,
  throwValidation,
} from '../../utils/portal'
import { logScopedQuery, writeOfficeAudit } from '../../utils/office'
import { notifyTelegramScope, telegramPortalLink } from '../../utils/telegram-notify'
import { isPastorPerson } from '../../utils/pastor-people'
import {
  initialLeaveStatus,
  leaveLookupToken,
  leaveStageLabel,
  loadLeaveUnit,
  notifyLeaveApprovers,
} from '../../utils/leave-workflow'

/**
 * POST /api/leave-requests — file a leave request (AFC-1058 cutover over
 * AFC-930, ADR-0012; forward-port onto the main route path).
 *
 * The requester is the session user, stamped server-side and never trusted
 * from the client. No day count is accepted either: used/remaining compute
 * via workingDaysBetween. `requester_person` optionally links the person
 * register row the leave is for (HR filing on behalf — verified
 * route-side, NULL for self-filed rows). Branch resolves at write time
 * from the scope default unless the filer names an in-scope branch
 * (0044 choice-8). The route writes the `created` audit row.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, COLLECTIONS.leaveRequests, 'create')

  const parsed = leaveRequestFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.end_date < form.start_date) {
    throw createError({
      statusCode: 400,
      statusMessage: 'The end date cannot come before the start date',
      data: {
        code: 'validation_error',
        fields: { end_date: 'Must not precede start date' },
      },
    })
  }
  if (!form.requester_person) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Choose the Pastor this leave request is for',
      data: {
        code: 'validation_error',
        fields: { requester_person: 'Choose the Pastor' },
      },
    })
  }
  const pastorCheck = await isPastorPerson(event, scope, form.requester_person)
  if (!pastorCheck.person) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That Pastor record was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  if (!pastorCheck.isPastor) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Leave requests can only be submitted for Pastors',
      data: {
        code: 'pastor_only',
        fields: { requester_person: 'Choose a Pastor' },
      },
    })
  }
  let branch = resolveBranch(scope, form.branch)
  if (!branch) {
    // Derive from the person the leave belongs to (linked record first,
    // then the filer's own linked person) before refusing — area staff
    // filing without naming a branch still land on the person's branch.
    const deriveFrom = async (personId: string | null | undefined) => {
      if (!personId) return null
      const row = await findScopedItem<Record<string, unknown>>(
        event,
        scope,
        COLLECTIONS.people,
        personId,
        { fields: ['id', 'branch'] },
      )
      return row.branch ? String(row.branch) : null
    }
    branch =
      (await deriveFrom(form.requester_person)) ??
      (await deriveFrom(scope.session.user.personId ?? null))
  }
  if (!branch) {
    throw createError({
      statusCode: 400,
      statusMessage:
        'No branch in scope: area staff name the branch the request belongs to',
      data: { code: 'branch_out_of_scope', fields: { branch: 'Required' } },
    })
  }

  if (form.requester_person) {
    await findScopedItem(event, scope, COLLECTIONS.people, form.requester_person, {
      fields: ['id'],
    })
  }

  const parent = await listItems<Record<string, unknown>>(event, scope, 'branches', {
    filter: { id: { _eq: branch } },
    fields: ['zone'],
    limit: 1,
  })
  const rawZone = parent.data[0]?.zone
  const zone = typeof rawZone === 'string' && rawZone.length > 0 ? rawZone : null

  const now = new Date().toISOString()
  const lookupToken = await leaveLookupToken(event, scope)
  const unit = await loadLeaveUnit(event, lookupToken, branch, zone)
  const status = initialLeaveStatus(form.requester_person, unit)
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    COLLECTIONS.leaveRequests,
    {
      requester_user: scope.session.user.id,
      requester_person: form.requester_person ?? null,
      branch: unit.branchId ?? branch,
      zone: unit.zoneId ?? zone,
      start_date: form.start_date,
      end_date: form.end_date,
      leave_type: form.leave_type,
      reason: form.reason,
      status,
      created_by: scope.session.user.id,
    },
  )
  await writeOfficeAudit(event, scope, COLLECTIONS.leaveRequestEvents, {
    leave_request: created.id,
    event_type: 'created',
    detail: `Request filed — ${leaveStageLabel(status)}`,
    actor_user: scope.session.user.id,
    created_at: now,
  })
  logScopedQuery(scope, 'leave-requests.create', { id: String(created.id), status })
  const openLink = telegramPortalLink(event, '/leave')
  const notifyText = [
    `📝 New Pastor leave request — ${leaveStageLabel(status)}`,
    `Pastor: ${String(pastorCheck.person.last_name ?? '')} ${String(pastorCheck.person.first_name ?? '')}`.trim(),
    `Filed by: ${scope.session.user.firstName || scope.session.user.email}`,
    `Dates: ${form.start_date} to ${form.end_date} (${form.leave_type})`,
    `Open: ${openLink}`,
  ].join('\n')
  void notifyTelegramScope(event, {
    branchIds: [unit.branchId ?? branch],
    extraPersonIds: [form.requester_person, scope.session.user.personId],
    text: notifyText,
  }).catch(() => undefined)
  void notifyLeaveApprovers(
    event,
    unit,
    status === 'pending' ? 'zonal' : 'area',
    notifyText,
  ).catch(() => undefined)
  return { data: { ...created, id: String(created.id), status } }
})
