import type { FinancialRecordRow } from '../../../../types/finance'
import {
  branchNames,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  stripHiddenMany,
  visibleFields,
  resolveZoneAreaBranchIds,
} from '../../../utils/portal'

const RECORD_FIELDS = [
  'id',
  'branch',
  'month',
  'income',
  'intervention',
  'faith_city',
  'currency',
  'status',
  'submitted_by',
  'confirmed_by',
  'notes',
  'created_at',
  'updated_at',
]

/**
 * GET /api/finance/records — monthly branch capture list (AFC-475, US-F1).
 *
 * Amounts follow the §10 matrix through the shared field restriction
 * (`branch_financial_records` all-amounts → branch admin own / area+); the
 * branch-admin-own scoping is the query predicate (`scopeFilter`), the same
 * split portal.ts documents for every other scoped list.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'branch_financial_records', 'read')

  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25))
  const branch = typeof query.branch === 'string' ? query.branch : undefined
  // Zone/area picks (finance dashboard filter bar): resolve to branch ids;
  // an explicit branch pick is intersected (board Dec 2026 audit).
  const pickBranchIds = await resolveZoneAreaBranchIds(
    event,
    scope,
    typeof query.zone === 'string' && query.zone !== '' ? query.zone : undefined,
    typeof query.area === 'string' && query.area !== '' ? query.area : undefined,
  )
  const branchFilter = pickBranchIds
    ? branch
      ? pickBranchIds.includes(branch)
        ? { branch: { _eq: branch } }
        : { branch: { _in: [] as string[] } }
      : { branch: { _in: pickBranchIds } }
    : branch
      ? { branch: { _eq: branch } }
      : undefined
  const month = typeof query.month === 'string' ? query.month : undefined
  const year =
    typeof query.year === 'string' && /^\d{4}$/.test(query.year) ? query.year : undefined
  const status = typeof query.status === 'string' ? query.status : undefined

  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'branch_financial_records',
    {
      filter: mergeFilters(
        branchFilter,
        month ? { month: { _eq: month } } : undefined,
        year
          ? {
              _and: [
                { month: { _gte: `${year}-01-01` } },
                { month: { _lte: `${year}-12-31` } },
              ],
            }
          : undefined,
        status && status !== 'all' ? { status: { _eq: status } } : undefined,
        scopeFilter(scope),
      ),
      fields: visibleFields(scope, 'branch_financial_records', RECORD_FIELDS),
      sort: '-month',
      page,
      limit,
    },
  )

  const names = await branchNames(event, scope)
  const rows = stripHiddenMany(scope, 'branch_financial_records', result.data).map(
    (row) => {
      const record = row as unknown as FinancialRecordRow
      return {
        ...record,
        id: String(record.id),
        branch_name: record.branch ? (names.get(String(record.branch)) ?? null) : null,
      }
    },
  )

  return { data: rows, meta: result.meta }
})
