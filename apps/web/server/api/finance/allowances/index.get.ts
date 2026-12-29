import { branchNames, getPortalScope, listItems, requireCan } from '../../../utils/portal'

const ALLOWANCE_FIELDS = [
  'id',
  'region',
  'area',
  'person',
  'branch',
  'name',
  'designation',
  'zone_branch',
  'basic_stipend',
  'data_allowance',
  'housekeep_allowance',
  'vehicle_allowance',
  'driver_allowance',
  'fuel_allowance',
  'newspaper_allowance',
  'others_allowance',
  'active',
  'notes',
  'created_at',
  'updated_at',
]

/** GET /api/finance/allowances — sensitive staff allowance schedule (area+). */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event, { audience: 'finance' })
  requireCan(scope, 'finance_allowances', 'read')
  const query = getQuery(event)
  const region =
    typeof query.region === 'string' && query.region !== '' ? query.region : undefined
  const area =
    typeof query.area === 'string' && query.area !== '' ? query.area : undefined
  const active = typeof query.active === 'string' ? query.active : 'all'
  const search =
    typeof query.search === 'string' && query.search.trim().length > 0
      ? query.search.trim().slice(0, 120)
      : undefined
  const result = await listItems<Record<string, unknown>>(
    event,
    scope,
    'finance_allowances',
    {
      filter: {
        ...(region ? { region: { _eq: region } } : {}),
        ...(area ? { area: { _eq: area } } : {}),
        ...(active === 'active'
          ? { active: { _eq: true } }
          : active === 'inactive'
            ? { active: { _eq: false } }
            : {}),
      },
      fields: ALLOWANCE_FIELDS,
      sort: 'area,name',
      search,
      limit: -1,
    },
  )
  let branchLookup = new Map<string, string>()
  try {
    branchLookup = await branchNames(event, scope)
  } catch {
    branchLookup = new Map()
  }
  return {
    data: result.data.map((row) => ({
      ...row,
      id: String(row.id),
      branch_name: row.branch
        ? (branchLookup.get(String(row.branch)) ?? row.zone_branch ?? null)
        : (row.zone_branch ?? null),
    })),
    meta: { total: result.meta.total },
  }
})
