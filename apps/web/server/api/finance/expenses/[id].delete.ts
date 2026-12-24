import { deleteItem, getPortalScope, listItems, requireCan } from '../../../utils/portal'

/** DELETE /api/finance/expenses/:id — remove an expense entry. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'delete')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An expense id is required' })
  const existingRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_expenses',
    { filter: { id: { _eq: id } }, fields: ['id', 'scope_type', 'scope_id'], limit: 1 },
  )
  const existing = existingRes.data[0]
  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'That expense was not found' })
  }
  const type = String(existing.scope_type)
  const scopeId = String(existing.scope_id)
  if (
    type === 'branch'
      ? !scope.isArea && !scope.branchIds.includes(scopeId)
      : !scope.isArea
  ) {
    throw createError({ statusCode: 404, statusMessage: 'That expense was not found' })
  }
  await deleteItem(event, scope, 'finance_expenses', id)
  return { data: { deleted: true, id } }
})
