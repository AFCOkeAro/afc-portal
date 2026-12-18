import { DRIVE_AUDIENCES, DRIVE_LIBRARY_MODULES } from '@afc/shared'
import { googleIntegrationStatus } from '../../utils/google-auth'
import {
  driveLinkAccessible,
  isDriveAdmin,
  listDriveLinks,
  resolveDriveAudiences,
} from '../../utils/drive-access'
import { can, getPortalScope, requireCan } from '../../utils/portal'

/** GET /api/drive/links — configured Google Drive folder links by module. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branches', 'read')
  const canConfigure = can(scope, 'custom_forms', 'create')
  const query = getQuery(event)
  const wantAll = String(query.all ?? '') === '1' && canConfigure
  const audiences = await resolveDriveAudiences(event, scope)
  const admin = isDriveAdmin(scope)
  const rows = (await listDriveLinks(event)).map((link) => ({
    ...link,
    can_access: driveLinkAccessible(link, audiences, admin),
  }))
  const data = wantAll ? rows : rows.filter((link) => link.active && link.can_access)
  return {
    data,
    meta: {
      can_configure: canConfigure,
      google: googleIntegrationStatus(),
      modules: DRIVE_LIBRARY_MODULES,
      audiences: DRIVE_AUDIENCES,
    },
  }
})
