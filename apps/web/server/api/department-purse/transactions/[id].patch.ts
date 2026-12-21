import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import {
  can,
  getPortalScope,
  requirePositionalDepartmentModule,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'
import { initiativeToken } from '../../../utils/youth-initiatives'
import {
  DEPARTMENT_DISBURSE_ROLES,
  ensureDepartmentFundsEnabled,
  getVisibleDepartment,
  loadDepartmentApprovers,
  loadDepartmentPurseActor,
  loadDepartmentRoleIds,
} from '../../../utils/department-purse'

const schema = z.object({
  action: z.enum(['approve', 'disburse', 'reject', 'reset']),
  approver_name: z.string().trim().min(1).max(160).optional(),
  disburser_name: z.string().trim().min(1).max(160).optional(),
})

/** PATCH /api/department-purse/transactions/:id — approve, disburse, reject or reset. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An entry id is required' })
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const token = await initiativeToken(event)
  try {
    const txRes = await directusFetch<{
      data:
        | (Record<string, unknown> & {
            id?: string
            account?: string | null
            entry_type?: string | null
            approval_status?: string | null
            approver_person?: string | null
            approved_by?: string | null
            approved_by_name?: string | null
            approved_at?: string | null
          })
        | null
    }>(event, `/items/department_purse_transactions/${id}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    const tx = txRes.data
    if (!tx?.account) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That entry was not found',
        data: { code: 'not_found' },
      })
    }
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/department_purse_accounts/${String(tx.account)}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    const department = accountRes.data
      ? await getVisibleDepartment(
          event,
          scope,
          token,
          String(accountRes.data.department ?? ''),
        )
      : null
    if (!accountRes.data || !department) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That entry was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    requirePositionalDepartmentModule(scope, department.id, 'purse')
    ensureDepartmentFundsEnabled(department)
    const actor = await loadDepartmentPurseActor(event, scope, token)
    const [approvers, secretaryIds] = await Promise.all([
      loadDepartmentApprovers(event, token, department),
      loadDepartmentRoleIds(event, token, department.id, DEPARTMENT_DISBURSE_ROLES),
    ])
    const isAdmin = actor.isAdmin
    const hasEdit =
      can(scope, 'departments', 'create') || can(scope, 'departments', 'update')
    const isSecretary = Boolean(actor.personId && secretaryIds.has(actor.personId))
    const isApproverEligible = Boolean(
      actor.personId && approvers.some((approver) => approver.person === actor.personId),
    )
    const isOutflow = tx.entry_type === 'outflow'
    const status = String(tx.approval_status ?? 'pending')
    const assignedApprover = tx.approver_person ? String(tx.approver_person) : ''
    const now = new Date().toISOString()
    const body: Record<string, unknown> = { updated_at: now }

    if (form.action === 'approve' || form.action === 'reject') {
      if (isOutflow) {
        if (!assignedApprover) {
          throw createError({
            statusCode: 409,
            statusMessage:
              'Assign a Group/Department Leader or Assistant approver before reviewing this outflow',
            data: { code: 'approver_required' },
          })
        }
        if (!actor.personId || actor.personId !== assignedApprover) {
          throw createError({
            statusCode: 403,
            statusMessage:
              'Only the assigned approver can approve or reject this outflow',
            data: { code: 'forbidden' },
          })
        }
        if (!isApproverEligible) {
          throw createError({
            statusCode: 403,
            statusMessage:
              'The assigned approver is no longer an active leader or assistant for this group/department',
            data: { code: 'forbidden' },
          })
        }
      } else if (!hasEdit && !isAdmin) {
        throw createError({
          statusCode: 403,
          statusMessage: 'Your role cannot review this entry',
          data: { code: 'forbidden' },
        })
      }
      if (status !== 'pending') {
        throw createError({
          statusCode: 409,
          statusMessage: 'This entry is not awaiting approval',
          data: { code: 'invalid_state' },
        })
      }
      body.approval_status = form.action === 'approve' ? 'approved' : 'rejected'
      body.approved_by = actor.personId
      body.approved_by_name = actor.name
      body.approved_at = now
      body.disbursed_by = null
      body.disbursed_by_name = null
      body.disbursed_at = null
    } else if (form.action === 'disburse') {
      if (!isOutflow) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Only outflow entries are disbursed',
          data: {
            code: 'validation_error',
            fields: { action: 'Disburse outflows only' },
          },
        })
      }
      if (!isAdmin && !isSecretary) {
        throw createError({
          statusCode: 403,
          statusMessage:
            'Only a Group/Department Treasurer, Leader, Assistant, Secretary or an administrator can disburse funds',
          data: { code: 'only_secretary_or_admin' },
        })
      }
      if (status !== 'approved') {
        throw createError({
          statusCode: 409,
          statusMessage:
            'This outflow must be approved by its linked approver before it can be disbursed',
          data: { code: 'approval_required' },
        })
      }
      body.approval_status = 'disbursed'
      body.approved_by = tx.approved_by ?? null
      body.approved_by_name = tx.approved_by_name ?? null
      body.approved_at = tx.approved_at ?? null
      body.disbursed_by = actor.personId
      body.disbursed_by_name = actor.name
      body.disbursed_at = now
    } else {
      if (!isAdmin && !isSecretary && !hasEdit) {
        throw createError({
          statusCode: 403,
          statusMessage: 'Your role cannot reset this entry',
          data: { code: 'forbidden' },
        })
      }
      if (status !== 'rejected') {
        throw createError({
          statusCode: 409,
          statusMessage: 'Only rejected entries can be reset for approval',
          data: { code: 'invalid_state' },
        })
      }
      body.approval_status = 'pending'
      body.approved_by = null
      body.approved_by_name = null
      body.approved_at = null
      body.disbursed_by = null
      body.disbursed_by_name = null
      body.disbursed_at = null
    }
    const updated = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/department_purse_transactions/${id}`,
      { method: 'PATCH', accessToken: token, body },
    )
    return { data: { ...updated.data, id: String(updated.data.id ?? id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'department_purse', '0211')
  }
})
