import { deleteItem, getPortalScope, listItems, requireCan } from '../../../utils/portal'
import {
  assertBudgetScopeTarget,
  financeVisibleZoneIds,
} from '../../../utils/finance-real'

/** DELETE /api/finance/bank-accounts/:id — remove a configured bank account. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An account id is required' })
  const existingRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_bank_accounts',
    { filter: { id: { _eq: id } }, fields: ['id', 'scope_type', 'scope_id'], limit: 1 },
  )
  const existing = existingRes.data[0]
  if (!existing) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That bank account was not found',
    })
  }
  assertBudgetScopeTarget(
    scope,
    String(existing.scope_type) as 'branch' | 'zone' | 'area',
    String(existing.scope_id),
    await financeVisibleZoneIds(event, scope),
  )
  await deleteItem(event, scope, 'finance_bank_accounts', id)
  return { data: { deleted: true, id } }
})
