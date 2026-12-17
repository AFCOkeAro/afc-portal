import { getPortalScope, requireCan } from '../../../../utils/portal'
import { getChecklistTemplate } from '../../../../utils/youth-checklists'

/** GET /api/youth/trackers/checklists/template?year=2027 — template for one year. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_profiles', 'read')
  const rawYear = Number(getQuery(event).year)
  const year =
    Number.isInteger(rawYear) && rawYear >= 2000 && rawYear <= 2100
      ? rawYear
      : new Date().getFullYear()
  const template = await getChecklistTemplate(event, year)
  return { data: { year, ...template } }
})
