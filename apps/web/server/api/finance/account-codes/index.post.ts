import { validateFinanceAccountCode } from '../../../utils/finance-account-codes'
import { createItem, getPortalScope, listItems, requireCan } from '../../../utils/portal'

/** POST /api/finance/account-codes — add a chart-of-accounts code. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'finance_account_codes', 'create')
  const body = (await readBody<Record<string, unknown>>(event)) ?? {}
  const parsed = validateFinanceAccountCode(body)
  if (Object.keys(parsed.errors).length > 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Check the account code fields',
      data: { code: 'invalid_account_code', fields: parsed.errors },
    })
  }
  const values = parsed.values as Record<string, unknown>
  const duplicate = await listItems<{ id: string }>(
    event,
    scope,
    'finance_account_codes',
    {
      filter: { code: { _eq: values.code } },
      fields: ['id'],
      limit: 1,
    },
  )
  if ((duplicate.data ?? []).length > 0) {
    throw createError({
      statusCode: 409,
      statusMessage: `Account code ${String(values.code)} already exists`,
      data: { code: 'duplicate_code', fields: { code: 'Already exists' } },
    })
  }
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'finance_account_codes',
    values,
  )
  return { data: created }
})
