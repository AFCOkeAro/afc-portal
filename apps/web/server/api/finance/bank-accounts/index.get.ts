import { z } from 'zod'
import { getPortalScope, listItems, requireCan } from '../../../utils/portal'
import {
  assertBudgetScopeTarget,
  financeVisibleZoneIds,
} from '../../../utils/finance-real'

const querySchema = z.object({
  scope_type: z.enum(['branch', 'zone', 'area']),
  scope_id: z.string().uuid(),
})

/** GET /api/finance/bank-accounts?scope_type=&scope_id= — configured bank accounts. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a branch, zone or area to list its bank accounts',
      data: { code: 'validation_error' },
    })
  }
  const { scope_type: scopeType, scope_id: scopeId } = parsed.data
  assertBudgetScopeTarget(
    scope,
    scopeType,
    scopeId,
    await financeVisibleZoneIds(event, scope),
  )
  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_bank_accounts',
    {
      filter: {
        _and: [
          { scope_type: { _eq: scopeType } },
          { scope_id: { _eq: scopeId } },
          { active: { _eq: true } },
        ],
      },
      fields: [
        'id',
        'scope_type',
        'scope_id',
        'bank_name',
        'account_name',
        'account_number',
        'opening_balance',
        'sort_order',
        'active',
      ],
      sort: 'sort_order,bank_name',
      limit: -1,
    },
  )
  return {
    data: result.data.map((row) => ({
      ...row,
      id: String(row.id),
      opening_balance: Number(row.opening_balance ?? 0),
    })),
  }
})
