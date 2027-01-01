import type { H3Event } from 'h3'
import { requireArea } from '../../utils/admin-guard'
import { directusFetch } from '../../utils/directus'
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

interface DepartmentTypeRow {
  id: string
  department_type?: string | null
}
interface MembershipRow {
  role?: string | null
  departments?: string | null
}
interface ActiveCounts {
  department: { leader: number; assistant: number }
  group: { leader: number; assistant: number }
}

async function loadKindRows(event: H3Event, token: string) {
  const [departmentsRes, membershipsRes] = await Promise.all([
    directusFetch<{ data: DepartmentTypeRow[] }>(event, '/items/departments', {
      accessToken: token,
      query: { fields: 'id,department_type', limit: -1 },
    }).catch(() => ({ data: [] as DepartmentTypeRow[] })),
    directusFetch<{ data: MembershipRow[] }>(event, '/items/people_departments', {
      accessToken: token,
      query: {
        filter: {
          _and: [
            { status: { _eq: 'active' } },
            { role: { _in: ['leader', 'assistant'] } },
          ],
        },
        fields: 'role,departments',
        limit: -1,
      },
    }).catch(() => ({ data: [] as MembershipRow[] })),
  ])
  return { departments: departmentsRes.data, memberships: membershipsRes.data }
}

function countActiveLeaders(
  departments: DepartmentTypeRow[],
  memberships: MembershipRow[],
): ActiveCounts {
  const counts: ActiveCounts = {
    department: { leader: 0, assistant: 0 },
    group: { leader: 0, assistant: 0 },
  }
  const kindById = new Map(
    departments.map((row) => [
      String(row.id),
      row.department_type === 'group' ? 'group' : 'department',
    ]),
  )
  for (const row of memberships) {
    const kind = kindById.get(String(row.departments ?? ''))
    const role = String(row.role ?? '')
    if (
      (kind === 'department' || kind === 'group') &&
      (role === 'leader' || role === 'assistant')
    ) {
      counts[kind][role] += 1
    }
  }
  return counts
}

function buildScopes(
  config: Awaited<ReturnType<typeof loadPositionModuleConfig>>,
  roleCatalog: Awaited<ReturnType<typeof loadPositionRoleCatalog>>,
) {
  return SCOPE_ORDER.map((kind) => ({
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
}

/** GET /api/admin/role-modules — configurable role -> module access map. */
export default defineEventHandler(async (event) => {
  await requireArea(event)
  const token = await directusAdminToken(event)
  const [config, roleCatalog, rows] = await Promise.all([
    loadPositionModuleConfig(event, token),
    loadPositionRoleCatalog(event, token),
    loadKindRows(event, token),
  ])
  return {
    data: {
      scopes: buildScopes(config, roleCatalog),
      activeCounts: countActiveLeaders(rows.departments, rows.memberships),
    },
  }
})
