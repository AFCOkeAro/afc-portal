import { googleIntegrationStatus } from '../../utils/google-auth'
import { getPortalScope } from '../../utils/portal'

/** GET /api/photos/google-status — Google Drive/Photos configuration readiness (no secrets). */
export default defineEventHandler(async (event) => {
  await getPortalScope(event)
  return { data: googleIntegrationStatus() }
})
