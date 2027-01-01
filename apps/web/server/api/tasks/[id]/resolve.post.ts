import { z } from 'zod'
import {
  departmentLeaderTaskScopeFilter,
  findScopedItem,
  getPortalScope,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import { writeOfficeAudit } from '../../../utils/office'

const resolveSchema = z
  .object({
    decision: z.enum(['approve', 'decline']),
    reason: z.string().trim().max(500).optional().or(z.literal('')),
  })
  .superRefine((value, ctx) => {
    if (value.decision === 'decline' && !value.reason) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['reason'],
        message: 'Give a reason so the record shows why the details were restored',
      })
    }
  })

const OPEN = ['todo', 'in_progress', 'blocked']

/**
 * POST /api/tasks/:id/resolve — settle a person verification task.
 *
 * The member-supplied values are already live on the person row; this
 * route only judges them. Approve confirms the live values (clears the
 * review flag, closes the task). Decline restores the snapshot `from`
 * side captured before the overwrite, then clears and closes the same
 * way. Both write the audit trail with the reviewer and the reason.
 * Branch scope mirrors the worker-claim review: area staff settle any
 * branch, others only their own.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'tasks', 'update')

  const parsed = resolveSchema.safeParse((await readBody(event)) ?? {})
  if (!parsed.success) throwValidation(parsed.error)
  // throwValidation ends the request; the assertion below is for the
  // compiler, which cannot see the never-return.
  const input = parsed.data as { decision: 'approve' | 'decline'; reason?: string }

  const id = String(getRouterParam(event, 'id'))
  const deptScope = await departmentLeaderTaskScopeFilter(event, scope)
  const task = await findScopedItem<Record<string, unknown>>(event, scope, 'tasks', id, {
    scope: mergeFilters(scopeFilter(scope), deptScope),
  })
  const personId =
    typeof task.related_id === 'string' && task.related_id !== '' ? task.related_id : null
  if (
    task.related_type !== 'person' ||
    !personId ||
    !OPEN.includes(String(task.status))
  ) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Only an open person verification task can be settled here',
      data: { code: 'review_not_applicable' },
    })
  }
  if (
    !scope.isArea &&
    typeof task.branch === 'string' &&
    task.branch !== '' &&
    !scope.branchIds.includes(task.branch)
  ) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That task was not found',
      data: { code: 'not_found' },
    })
  }

  const now = new Date().toISOString()
  const snapshot =
    task.review_snapshot && typeof task.review_snapshot === 'object'
      ? (task.review_snapshot as Record<string, { from?: unknown; to?: unknown }>)
      : null

  if (input.decision === 'decline') {
    const restore: Record<string, unknown> = {}
    if (snapshot) {
      for (const [field, sides] of Object.entries(snapshot)) {
        restore[field] =
          sides && typeof sides === 'object' && 'from' in sides ? sides.from : null
      }
    }
    await updateItem(event, scope, 'people', personId, {
      ...restore,
      profile_review_pending: false,
    })
  } else {
    await updateItem(event, scope, 'people', personId, {
      profile_review_pending: false,
    })
  }
  await updateItem(event, scope, 'tasks', id, { status: 'done', updated_at: now })
  const detail =
    input.decision === 'decline'
      ? `Verification declined — restored ${Object.keys(snapshot ?? {}).length} field(s): ${input.reason ?? ''}`
      : 'Verification approved — member-supplied details stand'
  await writeOfficeAudit(event, scope, 'task_events', {
    task: id,
    event_type: 'status_changed',
    detail,
    actor_user: scope.session.user.id,
    created_at: now,
  })

  return { data: { id, decision: input.decision, status: 'done' } }
})
