import { getPortalScope, requireCan } from '../../../utils/portal'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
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
  const filtered = rows.filter((row) => {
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
  const studentIds = filtered.map((row) => String(row.id))
  const contactSummary = new Map<
    string,
    { count: number; last_date: string | null; last_mode: string | null }
  >()
  if (studentIds.length > 0) {
    try {
      const serverToken =
        String(useRuntimeConfig(event).directusServerToken ?? '') ||
        (await directusAdminToken(event))
      const logs = await directusFetch<{ data: Array<Record<string, unknown>> }>(
        event,
        '/items/undergraduate_contact_logs',
        {
          accessToken: serverToken,
          query: {
            filter: { campus_student: { _in: studentIds } },
            fields: 'campus_student,contact_date,contact_mode',
            sort: '-contact_date,-created_at',
            limit: 2000,
          },
        },
      ).catch(() => ({ data: [] }))
      for (const log of logs.data ?? []) {
        const key = String(log.campus_student ?? '')
        if (!key) continue
        const current = contactSummary.get(key) ?? {
          count: 0,
          last_date: null,
          last_mode: null,
        }
        current.count += 1
        if (!current.last_date) {
          current.last_date =
            typeof log.contact_date === 'string' ? log.contact_date : null
          current.last_mode =
            typeof log.contact_mode === 'string' ? log.contact_mode : null
        }
        contactSummary.set(key, current)
      }
    } catch {
      // Contact enrichment is best-effort; the tracker rows still render.
    }
  }
  const data = filtered.map((row) => {
    const summary = contactSummary.get(String(row.id))
    return {
      ...row,
      contact_count: summary?.count ?? 0,
      last_contact_date: summary?.last_date ?? null,
      last_contact_mode: summary?.last_mode ?? null,
    }
  })
  return { data, meta: { total: data.length } }
})
