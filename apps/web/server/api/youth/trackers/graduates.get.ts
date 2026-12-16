import { getPortalScope, requireCan } from '../../../utils/portal'
import { campusTrackerRows } from '../../../utils/youth-trackers'

/**
 * GET /api/youth/trackers/graduates?nysc=&afcmf=
 * Graduate tracker: awaiting NYSC callup, serving the nation, AFCMF
 * handshake and completed service (via nysc_status + afcmf_linked).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'campus_students', 'read')
  const query = getQuery(event)
  const text = (name: string): string | null => {
    const value = query[name]
    return typeof value === 'string' && value.length > 0 ? value : null
  }
  const nysc = text('nysc')
  const afcmf = text('afcmf')
  const rows = await campusTrackerRows(event, scope)
  const data = rows.filter((row) => {
    const isGraduated =
      row.status === 'graduated' ||
      row.level === 'graduated' ||
      ['waiting_callup', 'deployed', 'serving', 'completed', 'exempt'].includes(
        String(row.nysc_status ?? ''),
      )
    if (!isGraduated) return false
    if (nysc && row.nysc_status !== nysc) return false
    if (afcmf === 'yes' && row.afcmf_linked !== true) return false
    if (afcmf === 'no' && row.afcmf_linked === true) return false
    return true
  })
  return { data, meta: { total: data.length } }
})
