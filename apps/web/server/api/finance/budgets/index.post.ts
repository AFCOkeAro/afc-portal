import { financeBudgetFormSchema } from '@afc/shared'
import {
  createItem,
  deleteItem,
  getPortalScope,
  listItems,
  requireCan,
  scopeZoneIds,
  throwValidation,
} from '../../../utils/portal'
import {
  assertBudgetScopeTarget,
  loadActiveFinanceAccounts,
} from '../../../utils/finance-real'

/** POST /api/finance/budgets — create a budget for a scope and fiscal year. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'create')
  const parsed = financeBudgetFormSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (form.scope_type === 'zone') {
    throw createError({
      statusCode: 422,
      statusMessage:
        'Zone budgets are calculated from the sum of branch budgets; capture branch budgets or an area budget instead.',
      data: { code: 'budget_zone_consolidated' },
    })
  }
  const visibleZones = await scopeZoneIds(event, scope)
  assertBudgetScopeTarget(scope, form.scope_type, form.scope_id, visibleZones)
  const accounts = await loadActiveFinanceAccounts(event, scope)
  const accountById = new Map(accounts.map((row) => [String(row.id), row]))
  const seenAccounts = new Set<string>()
  for (const line of form.lines) {
    const account = accountById.get(line.account)
    const levelOk =
      account &&
      (account.scope_level === form.scope_type || account.scope_level === 'both')
    if (!account || !levelOk) {
      throw createError({
        statusCode: 400,
        statusMessage: 'One of the budget account lines is not in the active chart',
        data: { code: 'account_invalid', account: line.account },
      })
    }
    if (seenAccounts.has(line.account)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A budget can only have one line per account',
        data: { code: 'account_duplicate', account: line.account },
      })
    }
    seenAccounts.add(line.account)
  }
  const existing = await listItems<{ id: string }>(event, scope, 'finance_budgets', {
    filter: {
      _and: [
        { scope_type: { _eq: form.scope_type } },
        { scope_id: { _eq: form.scope_id } },
        { fiscal_year: { _eq: form.fiscal_year } },
      ],
    },
    fields: ['id'],
    limit: 1,
  })
  if (existing.data[0]) {
    throw createError({
      statusCode: 409,
      statusMessage: 'A budget already exists for that scope and year',
      data: { code: 'budget_exists', id: String(existing.data[0].id) },
    })
  }
  const created = await createItem<Record<string, unknown>>(
    event,
    scope,
    'finance_budgets',
    {
      scope_type: form.scope_type,
      scope_id: form.scope_id,
      fiscal_year: form.fiscal_year,
      status: 'draft',
      notes: form.notes ?? null,
      created_by: scope.session.user.id,
    },
  )
  const budgetId = String(created.id)
  const lineIds: string[] = []
  try {
    for (const line of form.lines) {
      if (Number(line.amount) === 0) continue
      const createdLine = await createItem<Record<string, unknown>>(
        event,
        scope,
        'finance_budget_lines',
        {
          budget: budgetId,
          account: line.account,
          amount: line.amount,
          monthly_phasing: line.monthly_phasing ?? [],
        },
      )
      lineIds.push(String(createdLine.id))
    }
  } catch (error) {
    for (const lineId of lineIds) {
      await deleteItem(event, scope, 'finance_budget_lines', lineId).catch(
        () => undefined,
      )
    }
    await deleteItem(event, scope, 'finance_budgets', budgetId).catch(() => undefined)
    throw error
  }
  return { data: { ...created, id: budgetId } }
})
