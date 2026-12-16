import { getPortalScope, requireCan } from '../../../utils/portal'
import { campusTrackerRows } from '../../../utils/youth-trackers'

/**
 * GET /api/youth/trackers/undergraduate?branch=&level=&afcf=&search=
 * Undergraduate tracker: institution, course, level, admission year,
 * expected graduation year, AFCF handshake, YDD check-in, home branch,
 * school branch church and campus coordinator/phone.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'read')
  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }
  const rows = await campusTrackerRows(event, scope)
  const level = text('level')
  const branch = text('branch')
  const afcf = text('afcf')
  const search = text('search')?.toLowerCase() ?? ''
  const data = rows.filter((row) => {
    if (row.level === 'graduated' || row.status === 'graduated') return false
    if (level && row.level !== level) return false
    if (branch && row.branch !== branch) return false
    if (afcf && row.afcf_handshake_status !== afcf) return false
    if (search) {
      const hay =
        `${row.person_name ?? ''} ${row.course ?? ''} ${row.institution_name ?? ''}`.toLowerCase()
      if (!hay.includes(search)) return false
    }
    return true
  })
  return { data, meta: { total: data.length } }
})
