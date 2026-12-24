import { financeBudgetPatchSchema } from '@afc/shared'
import {
  createItem,
  deleteItem,
  getPortalScope,
  listItems,
  requireCan,
  scopeZoneIds,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import {
  assertBudgetScopeTarget,
  loadActiveFinanceAccounts,
} from '../../../utils/finance-real'

const TRANSITIONS: Record<string, string | undefined> = {
  draft: 'submitted',
  submitted: 'approved',
  approved: 'locked',
}

/** PATCH /api/finance/budgets/:id — edit budget lines, notes or status. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A budget id is required' })
  const existingRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_budgets',
    { filter: { id: { _eq: id } }, fields: ['*'], limit: 1 },
  )
  const existing = existingRes.data[0]
  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'That budget was not found' })
  }
  if (String(existing.scope_type) === 'zone') {
    throw createError({
      statusCode: 422,
      statusMessage:
        'Zone budgets are calculated from the sum of branch budgets and cannot be edited directly.',
      data: { code: 'budget_zone_consolidated' },
    })
  }
  const visibleZones = await scopeZoneIds(event, scope)
  assertBudgetScopeTarget(
    scope,
    existing.scope_type as 'branch' | 'zone' | 'area',
    String(existing.scope_id),
    visibleZones,
  )
  const currentStatus = String(existing.status ?? 'draft')
  if (currentStatus === 'locked') {
    throw createError({
      statusCode: 409,
      statusMessage: 'A locked budget cannot be edited',
      data: { code: 'budget_locked' },
    })
  }
  const parsed = financeBudgetPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const patch = parsed.data
  if (patch.scope_type !== undefined && patch.scope_type === 'zone') {
    throw createError({
      statusCode: 422,
      statusMessage:
        'Zone budgets are calculated from the sum of branch budgets and cannot be edited directly.',
      data: { code: 'budget_zone_consolidated' },
    })
  }
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  const nextType = (patch.scope_type ?? existing.scope_type) as 'branch' | 'zone' | 'area'
  const nextScopeId = patch.scope_id ?? String(existing.scope_id)
  const nextYear = patch.fiscal_year ?? Number(existing.fiscal_year)
  const scopeChanged =
    patch.scope_type !== undefined ||
    patch.scope_id !== undefined ||
    patch.fiscal_year !== undefined
  if (scopeChanged) {
    assertBudgetScopeTarget(scope, nextType, nextScopeId, visibleZones)
    const collision = await listItems<{ id: string }>(event, scope, 'finance_budgets', {
      filter: {
        _and: [
          { id: { _neq: id } },
          { scope_type: { _eq: nextType } },
          { scope_id: { _eq: nextScopeId } },
          { fiscal_year: { _eq: nextYear } },
        ],
      },
      fields: ['id'],
      limit: 1,
    })
    if (collision.data[0]) {
      throw createError({
        statusCode: 409,
        statusMessage: 'A budget already exists for that scope and year',
        data: { code: 'budget_exists' },
      })
    }
    body.scope_type = nextType
    body.scope_id = nextScopeId
    body.fiscal_year = nextYear
  }
  if (patch.notes !== undefined) body.notes = patch.notes ?? null
  const contentEdit =
    scopeChanged || patch.lines !== undefined || patch.notes !== undefined
  if (contentEdit && currentStatus !== 'draft' && currentStatus !== 'submitted') {
    throw createError({
      statusCode: 409,
      statusMessage: 'Approved budgets are locked for editing; only status can advance',
      data: { code: 'budget_locked' },
    })
  }
  if (patch.lines !== undefined) {
    const accounts = await loadActiveFinanceAccounts(event, scope)
    const accountById = new Map(accounts.map((row) => [String(row.id), row]))
    const seen = new Set<string>()
    for (const line of patch.lines) {
      const account = accountById.get(line.account)
      const levelOk =
        account && (account.scope_level === nextType || account.scope_level === 'both')
      if (!account || !levelOk) {
        throw createError({
          statusCode: 400,
          statusMessage: 'One of the budget account lines is not in the active chart',
          data: { code: 'account_invalid', account: line.account },
        })
      }
      if (seen.has(line.account)) {
        throw createError({
          statusCode: 400,
          statusMessage: 'A budget can only have one line per account',
          data: { code: 'account_duplicate', account: line.account },
        })
      }
      seen.add(line.account)
    }
    const currentLines = await listItems<{ id: string }>(
      event,
      scope,
      'finance_budget_lines',
      { filter: { budget: { _eq: id } }, fields: ['id'], limit: -1 },
    )
    for (const line of currentLines.data) {
      await deleteItem(event, scope, 'finance_budget_lines', String(line.id))
    }
    for (const line of patch.lines) {
      if (Number(line.amount) === 0) continue
      await createItem(event, scope, 'finance_budget_lines', {
        budget: id,
        account: line.account,
        amount: line.amount,
        monthly_phasing: line.monthly_phasing ?? [],
      })
    }
  }
  if (patch.status !== undefined && patch.status !== currentStatus) {
    if (TRANSITIONS[currentStatus] !== patch.status) {
      throw createError({
        statusCode: 409,
        statusMessage: `A ${currentStatus} budget moves to ${TRANSITIONS[currentStatus] ?? 'nowhere'} next`,
        data: { code: 'invalid_transition', status: currentStatus },
      })
    }
    body.status = patch.status
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'finance_budgets',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id) } }
})
