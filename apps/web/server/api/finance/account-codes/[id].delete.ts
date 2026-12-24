import { deleteItem, getPortalScope, requireCan } from '../../../utils/portal'

/** DELETE /api/finance/account-codes/:id — remove an unused account code. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'finance_account_codes', 'delete')
  const id = String(getRouterParam(event, 'id') ?? '')
  try {
    await deleteItem(event, scope, 'finance_account_codes', id)
  } catch {
    throw createError({
      statusCode: 404,
      statusMessage: 'Account code not found',
      data: { code: 'not_found' },
    })
  }
  return { data: { deleted: true, id } }
})
