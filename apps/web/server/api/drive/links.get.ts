import { DRIVE_LIBRARY_MODULES } from '@afc/shared'
import { directusFetch } from '../../utils/directus'
import { googleIntegrationStatus } from '../../utils/google-auth'
import { automationToken } from '../../utils/automation-rules'
import { can, getPortalScope, requireCan } from '../../utils/portal'

/** GET /api/drive/links — configured Google Drive folder links by module. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'branches', 'read')
  const canConfigure = can(scope, 'custom_forms', 'create')
  const token = await automationToken(event)
  const query = getQuery(event)
  const wantAll = String(query.all ?? '') === '1' && canConfigure
  const filter = wantAll ? undefined : { active: { _eq: true } }
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/drive_library_links',
    {
      accessToken: token,
      query: {
        ...(filter ? { filter } : {}),
        fields: '*',
        sort: 'module,sort_order,label',
        limit: -1,
      },
    },
  )
  return {
    data: (res.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
    })),
    meta: {
      can_configure: canConfigure,
      google: googleIntegrationStatus(),
      modules: DRIVE_LIBRARY_MODULES,
    },
  }
})
