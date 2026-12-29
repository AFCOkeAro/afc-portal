import { z } from 'zod'
import {
  createItem,
  getPortalScope,
  requireCan,
  throwValidation,
} from '../../../utils/portal'
import {
  assertBudgetScopeTarget,
  financeVisibleZoneIds,
} from '../../../utils/finance-real'

const formSchema = z.object({
  scope_type: z.enum(['branch', 'zone', 'area']),
  scope_id: z.string().uuid(),
  bank_name: z.string().trim().min(1).max(160),
  account_name: z.string().trim().min(1).max(200),
  account_number: z
    .string()
    .trim()
    .max(80)
    .optional()
    .transform((value) => (value === '' ? undefined : value)),
  opening_balance: z.coerce.number().min(0).default(0),
  sort_order: z.coerce.number().int().min(0).max(9999).optional(),
})

/** POST /api/finance/bank-accounts — add a configured bank account for a scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const parsed = formSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  assertBudgetScopeTarget(
    scope,
    form.scope_type,
    form.scope_id,
    await financeVisibleZoneIds(event, scope),
  )
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'finance_bank_accounts',
    {
      scope_type: form.scope_type,
      scope_id: form.scope_id,
      bank_name: form.bank_name,
      account_name: form.account_name,
      account_number: form.account_number ?? null,
      opening_balance: form.opening_balance,
      sort_order: form.sort_order ?? 0,
      active: true,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    },
  )
  return { data: { ...created, id: String(created.id) } }
})
