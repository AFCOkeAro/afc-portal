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
  loadPurseEntities,
  PURSE_APPROVER_NAME,
  PURSE_DISBURSER_NAME,
  purseAccountInScope,
} from '../../../../utils/youth-purse'

const schema = z.object({
  action: z.enum(['approve', 'disburse', 'reject', 'reset']),
  approver_name: z.string().trim().min(1).max(160).optional(),
  disburser_name: z.string().trim().min(1).max(160).optional(),
})

/** PATCH /api/youth/purse/transactions/:id — approve, disburse, reject or reset an entry. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot approve Youth Purse entries',
      data: { code: 'forbidden' },
    })
  }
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
            approved_at?: string | null
            disbursed_at?: string | null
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
    const now = new Date().toISOString()
    const body: Record<string, unknown> = { updated_at: now }
    if (form.action === 'approve') {
      body.approval_status = 'approved'
      body.approved_by_name = form.approver_name || PURSE_APPROVER_NAME
      body.approved_at = now
    } else if (form.action === 'disburse') {
      if (tx.entry_type !== 'outflow') {
        throw createError({
          statusCode: 400,
          statusMessage: 'Only outflow entries are disbursed',
          data: {
            code: 'validation_error',
            fields: { action: 'Disburse outflows only' },
          },
        })
      }
      body.approval_status = 'disbursed'
      body.approved_by_name =
        tx.approved_by_name ?? form.approver_name ?? PURSE_APPROVER_NAME
      body.approved_at = tx.approved_at ?? now
      body.disbursed_by_name = form.disburser_name || PURSE_DISBURSER_NAME
      body.disbursed_at = now
    } else if (form.action === 'reject') {
      body.approval_status = 'rejected'
      body.approved_by_name = form.approver_name || PURSE_APPROVER_NAME
      body.approved_at = now
      body.disbursed_by_name = null
      body.disbursed_at = null
    } else {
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
    throwStoreUnavailable(error, 'youth_purse', '0200')
  }
})
