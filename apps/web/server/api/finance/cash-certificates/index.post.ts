import { z } from 'zod'
import { getPortalScope, requireCan, throwValidation } from '../../../utils/portal'
import { assertBudgetScopeTarget } from '../../../utils/finance-real'
import { adminFetch, sumNumbers } from '../../../utils/finance-templates'

const schema = z.object({
  branch: z.string().uuid(),
  period_month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  week_no: z.coerce.number().int().min(1).max(5),
  service_date: z.string().nullable().optional(),
  denomination_counts: z.record(z.string(), z.coerce.number().min(0)).default({}),
  other_contributions: z.record(z.string(), z.coerce.number().min(0)).default({}),
  cash_before_bank: z.coerce.number().min(0).default(0),
  bank_balance: z.coerce.number().min(0).default(0),
  prepared_by_name: z.string().trim().max(160).optional(),
  treasurer_name: z.string().trim().max(160).optional(),
  witness_name: z.string().trim().max(160).optional(),
})

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  assertBudgetScopeTarget(scope, 'branch', form.branch, [])
  const existing = await adminFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/finance_weekly_cash_certificates',
    {
      query: {
        filter: {
          _and: [
            { branch: { _eq: form.branch } },
            { period_month: { _eq: form.period_month } },
            { week_no: { _eq: form.week_no } },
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
    week_no: form.week_no,
    service_date: form.service_date || null,
    denomination_counts: form.denomination_counts,
    other_contributions: form.other_contributions,
    cash_before_bank: form.cash_before_bank,
    bank_balance: form.bank_balance,
    total_cash: sumNumbers([form.cash_before_bank, form.bank_balance]),
    prepared_by_name: form.prepared_by_name || null,
    treasurer_name: form.treasurer_name || null,
    witness_name: form.witness_name || null,
    updated_by: scope.session.user.id,
    updated_at: new Date().toISOString(),
  }
  const id = existing.data[0]?.id
  const saved = id
    ? await adminFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/finance_weekly_cash_certificates/${id}`,
        { method: 'PATCH', body: payload },
      )
    : await adminFetch<{ data: Record<string, unknown> }>(
        event,
        '/items/finance_weekly_cash_certificates',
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
