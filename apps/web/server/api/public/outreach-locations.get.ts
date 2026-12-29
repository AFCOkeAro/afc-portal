import { applyPublicCors } from '../../utils/public-cors'
import { directusAdminToken } from '../../utils/directus-admin'
import { loadOutreachLocationsList } from '../../utils/outreach-weekly-report'

/** GET /api/public/outreach-locations — active AVS schools for the public weekly report form. */
export default defineEventHandler(async (event) => {
  applyPublicCors(event)
  const token = await directusAdminToken(event).catch(() => '')
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The outreach school list is temporarily unavailable',
      data: { code: 'outreach_locations_unavailable' },
    })
  }
  const rows = await loadOutreachLocationsList(
    event,
    token,
    { status: { _eq: 'active' } },
    'id,name,category,visiting_days,branch,status',
  )
  return {
    data: rows.map((row) => ({
      id: String(row.id),
      name: String(row.name ?? 'School'),
      category: row.category ? String(row.category) : null,
      visiting_days: row.visiting_days ? String(row.visiting_days) : null,
      branch: row.branch ? String(row.branch) : null,
      branch_name: row.branch_name ? String(row.branch_name) : null,
    })),
  }
})
