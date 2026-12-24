import { requireArea } from '../../utils/admin-guard'
import { directusFetch } from '../../utils/directus'
import { directusAdminToken } from '../../utils/directus-admin'
import {
  forgetPositionModuleCache,
  isValidPositionModule,
  loadPositionModuleConfig,
  loadPositionRoleCatalog,
  type PositionScopeKind,
} from '../../utils/position-modules'

/** PUT /api/admin/role-modules — save module selections for one role scope. */
export default defineEventHandler(async (event) => {
  const scope = await requireArea(event)
  const adminToken = await directusAdminToken(event)
  const body = await readBody<{ scope_kind?: unknown; roles?: unknown }>(event)
  const kind = String(body?.scope_kind ?? '') as PositionScopeKind
  if (
    !['youth', 'department', 'group', 'outreach', 'treasurer', 'usher'].includes(kind)
  ) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a valid role module scope',
      data: { code: 'validation_error', fields: { scope_kind: 'Invalid scope' } },
    })
  }
  const rolesInput =
    body?.roles && typeof body.roles === 'object' && !Array.isArray(body.roles)
      ? (body.roles as Record<string, unknown>)
      : {}
  const roleCatalog = await loadPositionRoleCatalog(event, adminToken)
  const roleKeys = new Set(roleCatalog[kind].map((role) => role.key))
  const now = new Date().toISOString()
  for (const [roleKey, rawList] of Object.entries(rolesInput)) {
    if (!roleKeys.has(roleKey)) continue
    const modules = [
      ...new Set(
        (Array.isArray(rawList) ? rawList : [])
          .map(String)
          .filter((moduleKey) => isValidPositionModule(kind, moduleKey)),
      ),
    ]
    const existing = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/position_module_access',
      {
        accessToken: adminToken,
        query: {
          filter: {
            _and: [{ scope_kind: { _eq: kind } }, { role_key: { _eq: roleKey } }],
          },
          fields: 'id',
          limit: 1,
        },
      },
    ).catch(() => ({ data: [] as Array<{ id: string }> }))
    const row = existing.data?.[0]
    const payload = {
      modules,
      updated_by: scope.session.user.id,
      updated_at: now,
    }
    if (row) {
      await directusFetch(event, `/items/position_module_access/${row.id}`, {
        method: 'PATCH',
        accessToken: adminToken,
        body: payload,
      })
    } else {
      await directusFetch(event, '/items/position_module_access', {
        method: 'POST',
        accessToken: adminToken,
        body: { scope_kind: kind, role_key: roleKey, ...payload },
      })
    }
  }
  forgetPositionModuleCache()
  const config = await loadPositionModuleConfig(event, adminToken)
  return { data: { scope_kind: kind, selected: config[kind] } }
})
