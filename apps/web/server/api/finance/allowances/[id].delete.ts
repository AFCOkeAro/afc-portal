import { deleteItem, getPortalScope, listItems, requireCan } from '../../../utils/portal'

/** DELETE /api/finance/allowances/:id — remove an allowance schedule row. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'finance_allowances', 'delete')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An allowance id is required' })
  const existing = await listItems<{ id: string }>(event, scope, 'finance_allowances', {
    filter: { id: { _eq: id } },
    fields: ['id'],
    limit: 1,
  })
  if (!existing.data[0]) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That allowance row was not found',
    })
  }
  await deleteItem(event, scope, 'finance_allowances', id)
  return { data: { id, deleted: true } }
})
