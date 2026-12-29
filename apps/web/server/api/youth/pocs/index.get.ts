import {
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  branchNames,
} from '../../../utils/portal'
import { youthScopeFilter } from '../../../utils/youth-feed'
import { resolveZonesMap } from '../../../utils/youth-trackers'
import { syncPocsFromYouthOfficers } from '../../../utils/youth-poc-sync'

/** GET /api/youth/pocs?role=&status=&branch=&zone=&search= — POC directory. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_pocs', 'read')
  await syncPocsFromYouthOfficers(event)
  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }
  const role = text('role')
  const status = text('status')
  const search = text('search')?.toLowerCase() ?? ''
  const filter = mergeFilters(
    await youthScopeFilter(event, scope, {
      branch: text('branch'),
      zone: text('zone'),
    }),
    role ? { role: { _eq: role } } : undefined,
    status ? { status: { _eq: status } } : undefined,
  )
  const res = await listItems<Record<string, unknown>>(event, scope, 'youth_pocs', {
    filter,
    fields: [
      'id',
      'name',
      'role',
      'person',
      'email',
      'phone',
      'zone',
      'branch',
      'status',
      'notes',
      'source',
      'youth_officer',
      'created_at',
      'updated_at',
    ],
    sort: 'name',
    limit: 500,
  })
  const branches = await branchNames(event, scope)
  const zones = await resolveZonesMap(event, scope)
  const data = res.data
    .filter((row) => {
      if (!search) return true
      const hay =
        `${row.name ?? ''} ${row.email ?? ''} ${row.phone ?? ''} ${row.role ?? ''} ${row.notes ?? ''}`.toLowerCase()
      return hay.includes(search)
    })
    .map((row) => ({
      ...row,
      id: String(row.id),
      branch_name: row.branch ? (branches.get(String(row.branch)) ?? null) : null,
      zone_name: row.zone ? (zones.get(String(row.zone)) ?? null) : null,
    }))
  return { data, meta: { total: data.length } }
})
