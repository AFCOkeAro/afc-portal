import { buildProgrammeReport } from '../../utils/programme-report'

/** GET /api/reports/programmes — Attendance & Programmes phase-1 report. */
export default defineEventHandler(async (event) => {
  return await buildProgrammeReport(event, getQuery(event))
})
