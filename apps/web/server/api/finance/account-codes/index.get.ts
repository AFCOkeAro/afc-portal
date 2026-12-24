import {
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
} from '../../../utils/portal'

/**
 * GET /api/finance/account-codes — finance chart of accounts.
 * Global staff read; optional search/type/active filters.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'finance_account_codes', 'read')
  const query = getQuery(event)
  const type = typeof query.account_type === 'string' ? query.account_type : ''
  const active = typeof query.active === 'string' ? query.active : ''
  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_account_codes',
    {
      filter: mergeFilters(
        type ? { account_type: { _eq: type } } : undefined,
        active === 'true' || active === 'false'
          ? { active: { _eq: active === 'true' } }
          : undefined,
      ),
      fields: [
        'id',
        'code',
        'name',
        'account_type',
        'category',
        'description',
        'active',
        'sort',
        'created_at',
        'updated_at',
      ],
      sort: 'sort,code',
      limit: -1,
    },
  )
  return { data: result.data, meta: result.meta }
})
