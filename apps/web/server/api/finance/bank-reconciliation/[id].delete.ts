import { getPortalScope, requireCan } from '../../../utils/portal'
import { assertBudgetScopeTarget } from '../../../utils/finance-real'
import { adminFetch } from '../../../utils/finance-templates'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  const existing = await adminFetch<{
    data: { id: string; scope_type: string; scope_id: string } | null
  }>(event, `/items/finance_bank_statements/${encodeURIComponent(id)}`, {
    query: { fields: 'id,scope_type,scope_id' },
  }).then((res) => res.data)
  if (!existing) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That bank statement was not found',
    })
  }
  assertBudgetScopeTarget(
    scope,
    existing.scope_type as 'branch' | 'zone' | 'area',
    String(existing.scope_id),
    [],
  )
  await adminFetch(event, `/items/finance_bank_statements/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  })
  return { data: { deleted: true, id } }
})
