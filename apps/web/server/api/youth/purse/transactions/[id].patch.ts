import { z } from 'zod'
import { directusFetch } from '../../../../utils/directus'
import {
  can,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../../../utils/portal'
import { initiativeToken } from '../../../../utils/youth-initiatives'
import {
  actorHasPurseOfficerRole,
  fetchActivePurseOfficers,
  isPurseAdmin,
  loadPurseActor,
  loadPurseEntities,
  loadPurseScopeContext,
  officerCoversAccount,
  purseAccountInScope,
  PURSE_APPROVER_ROLES,
  PURSE_SECRETARY_ROLE,
} from '../../../../utils/youth-purse'

const schema = z.object({
  action: z.enum(['approve', 'disburse', 'reject', 'reset']),
  approver_name: z.string().trim().min(1).max(160).optional(),
  disburser_name: z.string().trim().min(1).max(160).optional(),
})

/** PATCH /api/youth/purse/transactions/:id — approve, disburse, reject or reset an entry. */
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
    }>(event, `/items/youth_purse_transactions/${id}`, {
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
    const { allowedBranchIds, allowedZoneIds, allowedAreaIds } = await loadPurseEntities(
      event,
      scope,
      token,
    )
    const accountRes = await directusFetch<{
      data: Record<string, unknown> | null
    }>(event, `/items/youth_purse_accounts/${String(tx.account)}`, {
      accessToken: token,
      query: { fields: '*' },
    }).catch(() => ({ data: null }))
    if (
      !accountRes.data ||
      !purseAccountInScope(accountRes.data, {
        allowedBranchIds,
        allowedZoneIds,
        allowedAreaIds,
      })
    ) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That entry was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    const ctx = await loadPurseScopeContext(event, token, accountRes.data)
    const actor = await loadPurseActor(event, scope, token)
    const [approverOfficers, secretaryOfficers] = await Promise.all([
      fetchActivePurseOfficers(event, token, PURSE_APPROVER_ROLES),
      fetchActivePurseOfficers(event, token, [PURSE_SECRETARY_ROLE]),
    ])
    const isAdmin = isPurseAdmin(scope)
    const hasYouthEdit =
      can(scope, 'youth_profiles', 'create') || can(scope, 'youth_profiles', 'update')
    const isSecretary = actorHasPurseOfficerRole(
      actor.personId,
      secretaryOfficers,
      [PURSE_SECRETARY_ROLE],
      ctx,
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
              'Assign a Youth Leader or Youth Head approver before reviewing this outflow',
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
        const stillOfficer = approverOfficers.some(
          (officer) =>
            officer.person === actor.personId &&
            PURSE_APPROVER_ROLES.includes(
              officer.role as (typeof PURSE_APPROVER_ROLES)[number],
            ) &&
            officerCoversAccount(officer, ctx),
        )
        if (!stillOfficer) {
          throw createError({
            statusCode: 403,
            statusMessage:
              'The assigned approver is no longer an active Youth Leader or Youth Head for this purse',
            data: { code: 'forbidden' },
          })
        }
      } else if (!hasYouthEdit && !isAdmin) {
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
            'Only the Youth Secretary or an administrator can disburse funds',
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
      if (!isAdmin && !isSecretary && !hasYouthEdit) {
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
      `/items/youth_purse_transactions/${id}`,
      { method: 'PATCH', accessToken: token, body },
    )
    return { data: { ...updated.data, id: String(updated.data.id ?? id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_purse', '0210')
  }
})
