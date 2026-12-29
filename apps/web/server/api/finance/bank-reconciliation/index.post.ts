import { z } from 'zod'
import {
  getPortalScope,
  listItems,
  requireCan,
  throwValidation,
} from '../../../utils/portal'
import { assertBudgetScopeTarget } from '../../../utils/finance-real'
import { adminFetch } from '../../../utils/finance-templates'

const lineSchema = z.object({
  date: z.string().trim().max(40).nullable().optional(),
  transaction_no: z.string().trim().max(120).nullable().optional(),
  details: z.string().trim().max(500).nullable().optional(),
  withdrawal: z.coerce.number().min(0).optional().default(0),
  deposit: z.coerce.number().min(0).optional().default(0),
})
const schema = z.object({
  id: z.string().uuid().optional(),
  branch: z.string().uuid(),
  bank_account: z.string().uuid(),
  period_month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/),
  opening_balance: z.coerce.number().finite().default(0),
  transaction_from: z.string().nullable().optional(),
  transaction_to: z.string().nullable().optional(),
  remittance_paid_next_month: z
    .union([z.coerce.number().min(0), z.null(), z.literal('')])
    .optional(),
  source: z.enum(['manual', 'csv', 'excel']).optional().default('manual'),
  status: z.enum(['draft', 'confirmed']).optional().default('draft'),
  lines: z.array(lineSchema).max(5000).default([]),
})

/** POST /api/finance/bank-reconciliation — save one bank account statement + lines. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  assertBudgetScopeTarget(scope, 'branch', form.branch, [])
  const account = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_bank_accounts',
    {
      filter: {
        _and: [
          { id: { _eq: form.bank_account } },
          { scope_type: { _eq: 'branch' } },
          { scope_id: { _eq: form.branch } },
        ],
      },
      fields: ['id'],
      limit: 1,
    },
  )
  if (!account.data[0]) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That bank account is not configured for this branch',
    })
  }
  const payload: Record<string, unknown> = {
    scope_type: 'branch',
    scope_id: form.branch,
    bank_account: form.bank_account,
    period_month: form.period_month,
    opening_balance: form.opening_balance,
    transaction_from: form.transaction_from || null,
    transaction_to: form.transaction_to || null,
    remittance_paid_next_month:
      form.remittance_paid_next_month === '' ||
      form.remittance_paid_next_month === undefined
        ? null
        : form.remittance_paid_next_month,
    source: form.source,
    status: form.status,
    lines: form.lines,
    updated_by: scope.session.user.id,
    updated_at: new Date().toISOString(),
  }
  const saved = form.id
    ? await adminFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/finance_bank_statements/${form.id}`,
        { method: 'PATCH', body: payload },
      )
    : await adminFetch<{ data: Record<string, unknown> }>(
        event,
        '/items/finance_bank_statements',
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
