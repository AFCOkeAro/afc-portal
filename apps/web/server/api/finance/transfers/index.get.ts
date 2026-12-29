import { branchNames, getPortalScope, listItems, requireCan } from '../../../utils/portal'
import { parseFiscalYear, parseQuartersQuery } from '../../../utils/finance-real'
import { financeQuarterSetMonths } from '@afc/shared'

/** GET /api/finance/transfers — bank withdrawals and cash lodgements. */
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
  const conditions: Array<Record<string, unknown>> = [{ period_month: { _in: dates } }]
  const scopeType =
    query.scope_type === 'area'
      ? 'area'
      : query.scope_type === 'branch'
        ? 'branch'
        : undefined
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
    'finance_transfers',
    {
      filter: { _and: conditions },
      fields: [
        'id',
        'scope_type',
        'scope_id',
        'period_month',
        'transfer_date',
        'kind',
        'amount',
        'reference',
        'note',
        'created_at',
        'updated_at',
      ],
      sort: '-transfer_date,created_at',
      limit: -1,
    },
  )
  const names = await branchNames(event, scope).catch(() => new Map<string, string>())
  return {
    data: result.data.map((row) => ({
      ...row,
      id: String(row.id),
      scope_name:
        row.scope_type === 'branch' ? (names.get(String(row.scope_id)) ?? null) : null,
    })),
    meta: {
      total: result.data.length,
      quarters,
      months: financeQuarterSetMonths(quarters),
    },
  }
})
