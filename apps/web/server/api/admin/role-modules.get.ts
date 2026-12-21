import { requireArea } from '../../utils/admin-guard'
import { directusAdminToken } from '../../utils/directus-admin'
import {
  loadPositionModuleConfig,
  POSITION_ROLE_CATALOG,
  positionModulesFor,
  type PositionScopeKind,
} from '../../utils/position-modules'

const SCOPE_LABELS: Record<PositionScopeKind, string> = {
  youth: 'Youth roles',
  department: 'Department roles',
  group: 'Group roles',
}

/** GET /api/admin/role-modules — configurable role -> module access map. */
export default defineEventHandler(async (event) => {
  await requireArea(event)
  const token = await directusAdminToken(event)
  const config = await loadPositionModuleConfig(event, token)
  const scopes = (['youth', 'department', 'group'] as PositionScopeKind[]).map(
    (kind) => ({
      kind,
      label: SCOPE_LABELS[kind],
      roles: POSITION_ROLE_CATALOG[kind],
      modules: positionModulesFor(kind).map((module) => ({
        key: module.key,
        label: module.label,
        description: module.description,
        icon: module.icon,
      })),
      selected: config[kind],
    }),
  )
  return { data: { scopes } }
})
