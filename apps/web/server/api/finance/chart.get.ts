import { getPortalScope, listItems, mergeFilters, requireCan } from '../../utils/portal'

const ACCOUNT_FIELDS = [
  'id',
  'sage_code',
  'qb_code',
  'name',
  'section',
  'scope_level',
  'sort_order',
  'active',
]

/** GET /api/finance/chart — workbook-derived finance chart of accounts. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'finance_account_codes', 'read')
  const query = getQuery(event)
  const section =
    typeof query.section === 'string' && query.section !== 'all'
      ? query.section
      : undefined
  const scopeLevel =
    typeof query.scope_level === 'string' && query.scope_level !== 'all'
      ? query.scope_level
      : undefined
  const active = typeof query.active === 'string' ? query.active : 'all'
  const search =
    typeof query.search === 'string' && query.search.trim().length > 0
      ? query.search.trim().slice(0, 120)
      : undefined
  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_accounts',
    {
      filter: mergeFilters(
        section ? { section: { _eq: section } } : undefined,
        scopeLevel ? { scope_level: { _eq: scopeLevel } } : undefined,
        active === 'active'
          ? { active: { _eq: true } }
          : active === 'inactive'
            ? { active: { _eq: false } }
            : undefined,
      ),
      fields: ACCOUNT_FIELDS,
      sort: 'sort_order,name',
      search,
      limit: -1,
    },
  )
  return { data: result.data, meta: result.meta }
})
