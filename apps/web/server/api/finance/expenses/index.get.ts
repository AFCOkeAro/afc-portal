import { branchNames, getPortalScope, listItems, requireCan } from '../../../utils/portal'
import {
  mergeFinanceFilters,
  parseFiscalYear,
  parseQuartersQuery,
} from '../../../utils/finance-real'
import { financeQuarterSetMonths } from '@afc/shared'

const FIELDS = [
  'id',
  'scope_type',
  'scope_id',
  'period_month',
  'expense_date',
  'week_no',
  'account',
  'bank_amount',
  'cash_amount',
  'payee',
  'reference',
  'bank',
  'note',
  'status',
  'created_at',
  'updated_at',
]

/** GET /api/finance/expenses — branch/area expenses grouped by month and code. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')
  const query = getQuery(event)
  const year = parseFiscalYear(query.year)
  const quarters = parseQuartersQuery(event)
  const month =
    typeof query.month === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(query.month)
      ? query.month
      : undefined
  const dates = month
    ? [`${month}-01`]
    : financeQuarterSetMonths(quarters).map(
        (m) => `${year}-${String(m).padStart(2, '0')}-01`,
      )
  const scopeType =
    query.scope_type === 'area'
      ? 'area'
      : query.scope_type === 'branch'
        ? 'branch'
        : undefined
  const conditions: Array<Record<string, unknown>> = [{ period_month: { _in: dates } }]
  if (scopeType) conditions.push({ scope_type: { _eq: scopeType } })
  if (
    typeof query.scope_id === 'string' &&
    query.scope_id.length > 0 &&
    query.scope_id !== 'all'
  ) {
    conditions.push({ scope_id: { _eq: query.scope_id } })
  } else if (
    typeof query.branch === 'string' &&
    query.branch.length > 0 &&
    query.branch !== 'all'
  ) {
    conditions.push(
      { scope_type: { _eq: 'branch' } },
      { scope_id: { _eq: query.branch } },
    )
  } else if (!scope.isArea) {
    conditions.push(
      { scope_type: { _eq: 'branch' } },
      { scope_id: { _in: scope.branchIds } },
    )
  }
  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_expenses',
    {
      filter: mergeFinanceFilters(...conditions),
      fields: FIELDS,
      sort: '-expense_date,created_at',
      limit: -1,
    },
  )
  const names = await branchNames(event, scope).catch(() => new Map<string, string>())
  const accountsRes = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_accounts',
    {
      fields: ['id', 'sage_code', 'qb_code', 'name', 'section'],
      limit: -1,
    },
  )
  const accountById = new Map(accountsRes.data.map((row) => [String(row.id), row]))
  const areaNames = new Map(
    (
      await listItems<{ id: string; name: string }>(event, scope, 'areas', {
        fields: ['id', 'name'],
        limit: -1,
      }).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
    ).data.map((row) => [row.id, row.name]),
  )
  const data = result.data.map((row) => {
    const account = accountById.get(String(row.account))
    const scopeId = String(row.scope_id)
    return {
      ...row,
      id: String(row.id),
      account_name: account ? String(account.name) : 'Unknown account',
      sage_code: account?.sage_code ?? null,
      qb_code: account?.qb_code ?? null,
      section: account?.section ?? null,
      scope_name:
        row.scope_type === 'area'
          ? (areaNames.get(scopeId) ?? null)
          : (names.get(scopeId) ?? null),
    }
  })
  return {
    data,
    meta: {
      total: data.length,
      quarters,
      months: financeQuarterSetMonths(quarters),
    },
  }
})
