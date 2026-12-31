import { requireArea } from '../../utils/admin-guard'
import { directusAdminToken } from '../../utils/directus-admin'
import {
  loadPositionModuleConfig,
  loadPositionRoleCatalog,
  positionModulesFor,
  type PositionScopeKind,
} from '../../utils/position-modules'

const SCOPE_LABELS: Record<PositionScopeKind, string> = {
  youth: 'Youth roles',
  department: 'Department roles',
  group: 'Group roles',
  outreach: 'Outreach & AVS roles',
  treasurer: 'Treasurer roles',
  usher: 'Usher roles',
  ministry: 'Pastor & Secretary roles',
}

const SCOPE_ORDER: PositionScopeKind[] = [
  'youth',
  'department',
  'group',
  'outreach',
  'treasurer',
  'usher',
  'ministry',
]

/** GET /api/admin/role-modules — configurable role -> module access map. */
export default defineEventHandler(async (event) => {
  await requireArea(event)
  const token = await directusAdminToken(event)
  const [config, roleCatalog] = await Promise.all([
    loadPositionModuleConfig(event, token),
    loadPositionRoleCatalog(event, token),
  ])
  const scopes = SCOPE_ORDER.map((kind) => ({
    kind,
    label: SCOPE_LABELS[kind],
    roles: roleCatalog[kind],
    modules: positionModulesFor(kind).map((module) => ({
      key: module.key,
      label: module.label,
      description: module.description,
      icon: module.icon,
    })),
    selected: config[kind],
  }))
  return { data: { scopes } }
})
