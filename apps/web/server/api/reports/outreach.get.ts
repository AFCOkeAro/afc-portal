import { buildOutreachReport } from '../../utils/outreach-reports'

/** GET /api/reports/outreach — scoped Outreach & AVS report (Phase 3). */
export default defineEventHandler(async (event) => {
  return await buildOutreachReport(event, getQuery(event))
})
