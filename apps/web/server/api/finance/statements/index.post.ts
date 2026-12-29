import { financeStatementFormSchema } from '@afc/shared'
import {
  createItem,
  getPortalScope,
  listItems,
  requireCan,
  resolveBranch,
  throwValidation,
} from '../../../utils/portal'
import {
  assertStatementAccountScope,
  assertStatementScopeTarget,
  computeStatementTotals,
  loadActiveFinanceAccounts,
} from '../../../utils/finance-real'

/** POST /api/finance/statements — create a monthly branch/area statement. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'create')
  const parsed = financeStatementFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.scope_type === 'branch') {
    const branch = resolveBranch(scope, form.scope_id)
    if (!branch || branch !== form.scope_id) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
  } else {
    assertStatementScopeTarget(scope, 'area', form.scope_id)
  }
  const accounts = await loadActiveFinanceAccounts(event, scope)
  const allowed = assertStatementAccountScope(accounts, form.scope_type)
  for (const accountId of Object.keys(form.lines)) {
    if (!allowed.has(accountId)) {
      throw createError({
        statusCode: 400,
        statusMessage:
          'One of the statement accounts is not in the active chart for this scope',
        data: { code: 'account_invalid', account: accountId },
      })
    }
  }
  const existing = await listItems<{ id: string }>(
    event,
    scope,
    'finance_monthly_statements',
    {
      filter: {
        _and: [
          { scope_type: { _eq: form.scope_type } },
          { scope_id: { _eq: form.scope_id } },
          { period_month: { _eq: form.period_month } },
        ],
      },
      fields: ['id'],
      limit: 1,
    },
  )
  if (existing.data[0]) {
    throw createError({
      statusCode: 409,
      statusMessage: 'A statement already exists for that scope and month',
      data: { code: 'statement_exists', id: String(existing.data[0].id) },
    })
  }
  const totals = computeStatementTotals(form.lines, form.bank_accounts, form.cash_in_hand)
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'finance_monthly_statements',
    {
      scope_type: form.scope_type,
      scope_id: form.scope_id,
      period_month: form.period_month,
      status: 'draft',
      lines: form.lines,
      bank_accounts: form.bank_accounts,
      cash_in_hand: form.cash_in_hand,
      reconciliation: { ...form.reconciliation, computed: totals },
      notes: form.notes ?? null,
      prepared_by: scope.session.user.id,
    },
  )
  return { data: { ...created, id: String(created.id), totals } }
})
