import { getPortalScope, listItems, requireCan } from '../../../utils/portal'

const ALLOWANCE_FIELDS = [
  'id',
  'region',
  'district',
  'serial_no',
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
  const scope = await getPortalScope(event)
  requireCan(scope, 'finance_allowances', 'read')
  const query = getQuery(event)
  const region =
    typeof query.region === 'string' && query.region !== '' ? query.region : undefined
  const district =
    typeof query.district === 'string' && query.district !== ''
      ? query.district
      : undefined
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
        ...(district ? { district: { _eq: district } } : {}),
        ...(active === 'active'
          ? { active: { _eq: true } }
          : active === 'inactive'
            ? { active: { _eq: false } }
            : {}),
      },
      fields: ALLOWANCE_FIELDS,
      sort: 'district,serial_no,name',
      search,
      limit: -1,
    },
  )
  return {
    data: result.data.map((row) => ({ ...row, id: String(row.id) })),
    meta: { total: result.meta.total },
  }
})
