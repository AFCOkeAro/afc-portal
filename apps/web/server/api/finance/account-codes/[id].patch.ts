import { validateFinanceAccountCode } from '../../../utils/finance-account-codes'
import { getPortalScope, listItems, requireCan, updateItem } from '../../../utils/portal'

/** PATCH /api/finance/account-codes/:id — edit or deactivate an account code. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'finance_account_codes', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  const existing = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_account_codes',
    { filter: { id: { _eq: id } }, limit: 1 },
  )
  if (!existing.data?.[0]) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Account code not found',
      data: { code: 'not_found' },
    })
  }
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const parsed = validateFinanceAccountCode(body, { partial: true })
  if (Object.keys(parsed.errors).length > 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the account code fields',
      data: { code: 'invalid_account_code', fields: parsed.errors },
    })
  }
  if (typeof body.code === 'string' && typeof parsed.values.code === 'string') {
    const duplicate = await listItems<{ id: string }>(
      event,
      scope,
      'finance_account_codes',
      { filter: { code: { _eq: parsed.values.code } }, fields: ['id'], limit: 2 },
    )
    if ((duplicate.data ?? []).some((row) => String(row.id) !== id)) {
      throw createError({
        statusCode: 409,
        statusMessage: `Account code ${parsed.values.code} already exists`,
        data: { code: 'duplicate_code', fields: { code: 'Already exists' } },
      })
    }
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'finance_account_codes',
    id,
    { ...parsed.values, updated_at: new Date().toISOString() },
  )
  return { data: updated }
})
