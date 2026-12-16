import { getPortalScope, requireCan } from '../../../utils/portal'
import { enrichOfficers, fetchAllOfficers } from '../../../utils/youth-officers'

/** GET /api/youth/officers?scope_level=&role=&area=&zone=&branch=&status=&search= */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_officers', 'read')
  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }
  const scopeLevel = text('scope_level')
  const role = text('role')
  const area = text('area')
  const zone = text('zone')
  const branch = text('branch')
  const status = text('status')
  const search = (text('search') ?? '').toLowerCase()
  const rows = await fetchAllOfficers(event, scope)
  const enriched = await enrichOfficers(event, rows)
  const data = enriched
    .filter((row) => {
      if (scopeLevel && row.scope_level !== scopeLevel) return false
      if (role && row.role !== role) return false
      if (area && String(row.area ?? '') !== area) return false
      if (zone && String(row.zone ?? '') !== zone) return false
      if (branch && String(row.branch ?? '') !== branch) return false
      if (status && row.status !== status) return false
      if (search) {
        const hay =
          `${row.person_name ?? ''} ${row.person_phone ?? ''} ${row.role ?? ''} ${row.branch_name ?? ''} ${row.zone_name ?? ''} ${row.area_name ?? ''}`.toLowerCase()
        if (!hay.includes(search)) return false
      }
      return true
    })
    .sort((a, b) => {
      const order: Record<string, number> = { area: 0, zone: 1, branch: 2 }
      const da = order[String(a.scope_level)] ?? 9
      const db = order[String(b.scope_level)] ?? 9
      if (da !== db) return da - db
      return `${a.branch_name ?? a.zone_name ?? a.area_name ?? ''} ${a.role ?? ''} ${a.person_name ?? ''}`.localeCompare(
        `${b.branch_name ?? b.zone_name ?? b.area_name ?? ''} ${b.role ?? ''} ${b.person_name ?? ''}`,
      )
    })
  return { data, meta: { total: data.length } }
})
