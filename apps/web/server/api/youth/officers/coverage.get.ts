import { getPortalScope, requireCan } from '../../../utils/portal'
import { buildYouthOfficerCoverage } from '../../../utils/youth-coverage'

/** GET /api/youth/officers/coverage — branch/zone/area officer coverage, role ratios and exemptions. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_officers', 'read')
  return await buildYouthOfficerCoverage(event, scope)
})
