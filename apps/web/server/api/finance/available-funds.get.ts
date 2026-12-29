import { z } from 'zod'
import { getPortalScope, requireCan, scopeZoneIds } from '../../utils/portal'
import { assertBudgetScopeTarget } from '../../utils/finance-real'
import { computeAvailableFunds, todayDateKey } from '../../utils/finance-summary'

const querySchema = z.object({
  scope_type: z.enum(['branch', 'area']),
  scope_id: z.string().uuid(),
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
})

/** GET /api/finance/available-funds — bank/cash available for a transfer or expense. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a branch or area to check available funds',
      data: { code: 'validation_error' },
    })
  }
  const { scope_type: scopeType, scope_id: scopeId, date } = parsed.data
  if (scopeType === 'branch') {
    assertBudgetScopeTarget(scope, 'branch', scopeId, await scopeZoneIds(event, scope))
  } else if (!scope.isArea) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Area funds are limited to area administrators',
      data: { code: 'area_out_of_scope' },
    })
  }
  const funds = await computeAvailableFunds(
    event,
    scope,
    scopeType,
    scopeId,
    date ?? todayDateKey(),
  )
  return { data: funds }
})
