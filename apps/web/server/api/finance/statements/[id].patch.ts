import { financeStatementPatchSchema } from '@afc/shared'
import {
  getPortalScope,
  listItems,
  requireCan,
  resolveBranch,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import {
  assertStatementAccountScope,
  assertStatementScopeTarget,
  computeStatementTotals,
  loadActiveFinanceAccounts,
} from '../../../utils/finance-real'

const TRANSITIONS: Record<string, string | undefined> = {
  draft: 'submitted',
  submitted: 'confirmed',
}

/** PATCH /api/finance/statements/:id — edit or advance a monthly statement. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'update')
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A statement id is required' })
  const existingRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_monthly_statements',
    { filter: { id: { _eq: id } }, fields: ['*'], limit: 1 },
  )
  const existing = existingRes.data[0]
  if (!existing) {
    throw createError({ statusCode: 404, statusMessage: 'That statement was not found' })
  }
  const existingType = String(existing.scope_type) as 'branch' | 'area'
  const existingScopeId = String(existing.scope_id)
  if (existingType === 'branch') {
    if (!scope.isArea && !scope.branchIds.includes(existingScopeId)) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That statement was not found',
      })
    }
  } else {
    assertStatementScopeTarget(scope, 'area', existingScopeId)
  }
  const currentStatus = String(existing.status ?? 'draft')
  if (currentStatus === 'confirmed') {
    throw createError({
      statusCode: 409,
      statusMessage: 'A confirmed statement cannot be edited',
      data: { code: 'statement_confirmed' },
    })
  }
  const parsed = financeStatementPatchSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const patch = parsed.data
  const body: Record<string, unknown> = { updated_at: new Date().toISOString() }
  const contentKeys = [
    'scope_type',
    'scope_id',
    'period_month',
    'lines',
    'bank_accounts',
    'cash_in_hand',
    'reconciliation',
    'notes',
  ] as const
  const changesContent = contentKeys.some((key) => patch[key] !== undefined)
  if (changesContent && currentStatus !== 'draft') {
    throw createError({
      statusCode: 409,
      statusMessage:
        'Submitted statements are locked for editing; only status can advance',
      data: { code: 'statement_locked' },
    })
  }
  const nextType = (patch.scope_type ?? existingType) as 'branch' | 'area'
  const nextScopeId = patch.scope_id ?? existingScopeId
  const nextPeriod = patch.period_month ?? String(existing.period_month).slice(0, 10)
  if (patch.scope_type !== undefined || patch.scope_id !== undefined) {
    if (nextType === 'branch') {
      const branch = resolveBranch(scope, nextScopeId)
      if (!branch || branch !== nextScopeId) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That branch is outside your scope',
        })
      }
    } else {
      assertStatementScopeTarget(scope, 'area', nextScopeId)
    }
    body.scope_type = nextType
    body.scope_id = nextScopeId
  }
  if (patch.period_month !== undefined) body.period_month = nextPeriod
  if (
    patch.scope_type !== undefined ||
    patch.scope_id !== undefined ||
    patch.period_month !== undefined
  ) {
    const collision = await listItems<{ id: string }>(
      event,
      scope,
      'finance_monthly_statements',
      {
        filter: {
          _and: [
            { id: { _neq: id } },
            { scope_type: { _eq: nextType } },
            { scope_id: { _eq: nextScopeId } },
            { period_month: { _eq: nextPeriod } },
          ],
        },
        fields: ['id'],
        limit: 1,
      },
    )
    if (collision.data[0]) {
      throw createError({
        statusCode: 409,
        statusMessage: 'A statement already exists for that scope and month',
        data: { code: 'statement_exists' },
      })
    }
  }
  if (patch.lines !== undefined) {
    const accounts = await loadActiveFinanceAccounts(event, scope)
    const allowed = assertStatementAccountScope(accounts, nextType)
    for (const accountId of Object.keys(patch.lines)) {
      if (!allowed.has(accountId)) {
        throw createError({
          statusCode: 400,
          statusMessage:
            'One of the statement accounts is not in the active chart for this scope',
          data: { code: 'account_invalid', account: accountId },
        })
      }
    }
    body.lines = patch.lines
  }
  if (patch.bank_accounts !== undefined) body.bank_accounts = patch.bank_accounts
  if (patch.cash_in_hand !== undefined) body.cash_in_hand = patch.cash_in_hand
  if (patch.notes !== undefined) body.notes = patch.notes ?? null
  if (patch.reconciliation !== undefined) body.reconciliation = patch.reconciliation
  if (changesContent) {
    const totals = computeStatementTotals(
      (patch.lines ?? existing.lines) as Record<string, unknown>,
      patch.bank_accounts ?? existing.bank_accounts,
      patch.cash_in_hand ?? existing.cash_in_hand,
    )
    const baseReconciliation = (patch.reconciliation ??
      existing.reconciliation ??
      {}) as Record<string, unknown>
    body.reconciliation = { ...baseReconciliation, computed: totals }
  }
  if (patch.status !== undefined && patch.status !== currentStatus) {
    if (TRANSITIONS[currentStatus] !== patch.status) {
      throw createError({
        statusCode: 409,
        statusMessage: `A ${currentStatus} statement moves to ${TRANSITIONS[currentStatus] ?? 'nowhere'} next`,
        data: { code: 'invalid_transition', status: currentStatus },
      })
    }
    body.status = patch.status
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'finance_monthly_statements',
    id,
    body,
  )
  return { data: { ...updated, id: String(updated.id) } }
})
