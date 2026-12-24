import { z } from 'zod'
import { getPortalScope, requireCan, throwValidation } from '../../../utils/portal'
import { assertBudgetScopeTarget } from '../../../utils/finance-real'
import { adminFetch } from '../../../utils/finance-templates'

const schema = z.object({
  branch: z.string().uuid(),
  period_month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  allocations: z.record(z.string(), z.coerce.number().min(0)).default({}),
})

/** POST /api/finance/weekly-budgets — save monthly opening allocation per head. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  assertBudgetScopeTarget(scope, 'branch', form.branch, [])
  const existing = await adminFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/finance_weekly_budgets',
    {
      query: {
        filter: {
          _and: [
            { branch: { _eq: form.branch } },
            { period_month: { _eq: form.period_month } },
          ],
        },
        fields: 'id',
        limit: 1,
      },
    },
  )
  const payload = {
    branch: form.branch,
    period_month: form.period_month,
    allocations: form.allocations,
    updated_by: scope.session.user.id,
    updated_at: new Date().toISOString(),
  }
  const id = existing.data[0]?.id
  const saved = id
    ? await adminFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/finance_weekly_budgets/${id}`,
        { method: 'PATCH', body: payload },
      )
    : await adminFetch<{ data: Record<string, unknown> }>(
        event,
        '/items/finance_weekly_budgets',
        {
          method: 'POST',
          body: {
            ...payload,
            created_by: scope.session.user.id,
            created_at: new Date().toISOString(),
          },
        },
      )
  return { data: { ...saved.data, id: String(saved.data.id) } }
})
