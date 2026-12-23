import type { H3Event } from 'h3'
import { ROLE_PROFILE_TEMPLATES, type RoleProfileTemplate } from '@afc/shared'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import { loadAccessCoverage, coverageAllowsUser } from './access-coverage'
import { forgetRoleGrantCaches, policiesForRole } from './custom-grants'
import type { PortalScope } from './portal'

const USER_BOOTSTRAP_FIELDS = [
  'id',
  'email',
  'first_name',
  'last_name',
  'staff_role',
  'staff_roles',
  'status',
  'role',
  'branch',
  'branch_ids',
  'department_ids',
  'person',
  'member_person',
  'area',
  'zone',
  'zone_ids',
]

export interface RoleProfileHolder {
  user_id?: string
  person_id?: string
  name: string
  email?: string | null
  scope_label: string
  detail?: string | null
  href?: string
}

export interface RoleProfileTemplateWithHolders extends RoleProfileTemplate {
  role_ready: boolean
  holders: RoleProfileHolder[]
}

function personName(row: Record<string, unknown>): string {
  const preferred = String(row.preferred_name ?? '').trim()
  if (preferred) return preferred
  return (
    [row.first_name, row.last_name]
      .map((value) => String(value ?? '').trim())
      .filter(Boolean)
      .join(' ') || 'Unnamed'
  )
}

async function loadPersonNames(
  event: H3Event,
  token: string,
  ids: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids.filter(Boolean))]
  const names = new Map<string, string>()
  if (unique.length === 0) return names
  for (let i = 0; i < unique.length; i += 100) {
    const chunk = unique.slice(i, i + 100)
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/people',
      {
        accessToken: token,
        query: {
          filter: { id: { _in: chunk } },
          fields: 'id,first_name,last_name,preferred_name',
          limit: chunk.length,
        },
      },
    ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
    for (const row of res.data) names.set(String(row.id), personName(row))
  }
  return names
}

/**
 * Ensure the custom Directus role/policy for one role-profile template.
 * Reuses the module-manager pattern: app access, own-user bootstrap read,
 * and one permission row per template collection/action.
 */
export async function ensureRoleProfileRole(
  event: H3Event,
  token: string,
  template: RoleProfileTemplate,
): Promise<{
  roleId: string
  roleName: string
  collections: string[]
  actions: string[]
}> {
  if (template.kind !== 'custom_role' || !template.role_name) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That role profile is assigned through its existing register',
      data: { code: 'not_assignable_role_profile' },
    })
  }
  const roleName = template.role_name
  const actions = template.actions?.length
    ? [...template.actions]
    : ['read', 'create', 'update']
  const collections = (template.collections ?? []).filter(
    (name) =>
      !name.startsWith('directus_') &&
      name !== 'registration' &&
      name !== 'directus_users',
  )

  const roleLookup = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/roles',
    {
      accessToken: token,
      query: { filter: { name: { _eq: roleName } }, fields: 'id', limit: 1 },
    },
  )
  let roleId = roleLookup.data?.[0]?.id ?? ''
  let policies: string[] = []
  if (roleId) policies = await policiesForRole(event, token, roleId)
  if (!roleId) {
    const role = await directusFetch<{ data: { id: string } }>(event, '/roles', {
      accessToken: token,
      method: 'POST',
      body: {
        name: roleName,
        description: `Role profile: ${template.label}. ${template.description}`.slice(
          0,
          240,
        ),
        icon: 'badge-check',
      },
    })
    roleId = role.data.id
  }
  if (policies.length === 0) {
    const policy = await directusFetch<{ data: { id: string } }>(event, '/policies', {
      accessToken: token,
      method: 'POST',
      body: {
        name: `${roleName} policy`,
        description: `${template.label} role profile`,
        app_access: true,
        admin_access: false,
      },
    })
    await directusFetch(event, '/access', {
      accessToken: token,
      method: 'POST',
      body: { role: roleId, policy: policy.data.id },
    })
    policies = [policy.data.id]
  }
  const policyId = policies[0]!
  const existing = await directusFetch<{
    data: Array<{ collection: string; action: string }>
  }>(event, '/permissions', {
    accessToken: token,
    query: {
      filter: { policy: { _in: policies } },
      fields: 'collection,action',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))
  const have = new Set(
    (existing.data ?? []).map((row) => `${row.collection}:${row.action}`),
  )
  if (!have.has('directus_users:read')) {
    await directusFetch(event, '/permissions', {
      accessToken: token,
      method: 'POST',
      body: {
        policy: policyId,
        collection: 'directus_users',
        action: 'read',
        fields: USER_BOOTSTRAP_FIELDS,
        permissions: { id: { _eq: '$CURRENT_USER.id' } },
      },
    }).catch(() => null)
  }
  for (const collection of collections) {
    for (const action of actions) {
      if (have.has(`${collection}:${action}`)) continue
      await directusFetch(event, '/permissions', {
        accessToken: token,
        method: 'POST',
        body: { policy: policyId, collection, action, fields: ['*'] },
      }).catch(() => null)
    }
  }
  forgetRoleGrantCaches(roleName)
  return { roleId, roleName, collections, actions }
}

async function scopeNameMaps(
  event: H3Event,
  token: string,
): Promise<{
  branches: Map<string, string>
  zones: Map<string, string>
  areas: Map<string, string>
}> {
  const [branches, zones, areas] = await Promise.all([
    directusFetch<{ data: Array<{ id: string; name?: string | null }> }>(
      event,
      '/items/branches',
      { accessToken: token, query: { fields: 'id,name', limit: -1 } },
    ).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<{ id: string; name?: string | null }> }>(
      event,
      '/items/zones',
      { accessToken: token, query: { fields: 'id,name', limit: -1 } },
    ).catch(() => ({ data: [] })),
    directusFetch<{ data: Array<{ id: string; name?: string | null }> }>(
      event,
      '/items/areas',
      { accessToken: token, query: { fields: 'id,name', limit: -1 } },
    ).catch(() => ({ data: [] })),
  ])
  return {
    branches: new Map(
      branches.data.map((row) => [String(row.id), String(row.name ?? 'Branch')]),
    ),
    zones: new Map(zones.data.map((row) => [String(row.id), String(row.name ?? 'Zone')])),
    areas: new Map(areas.data.map((row) => [String(row.id), String(row.name ?? 'Area')])),
  }
}

export async function loadRoleProfiles(
  event: H3Event,
  scope: PortalScope,
  token?: string,
): Promise<{ templates: RoleProfileTemplateWithHolders[] }> {
  const adminToken = token ?? (await directusAdminToken(event))
  const coverage = await loadAccessCoverage(event, scope, adminToken)
  const names = await scopeNameMaps(event, adminToken)
  const roleRows = await directusFetch<{ data: Array<{ name?: string | null }> }>(
    event,
    '/roles',
    { accessToken: adminToken, query: { fields: 'name', limit: -1 } },
  ).catch(() => ({ data: [] }))
  const roleNames = new Set(roleRows.data.map((row) => String(row.name ?? '')))
  const usersRes = await directusFetch<{
    data: Array<{
      id: string
      email?: string | null
      first_name?: string | null
      last_name?: string | null
      staff_role?: string | null
      staff_roles?: string[] | null
      status?: string | null
      branch?: string | null
      zone?: string | null
      area?: string | null
    }>
  }>(event, '/users', {
    accessToken: adminToken,
    query: {
      fields:
        'id,email,first_name,last_name,staff_role,staff_roles,status,branch,zone,area',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))
  const users = (usersRes.data ?? []).filter((user) =>
    coverageAllowsUser(coverage, {
      branch: user.branch,
      zone: user.zone,
      area: user.area,
    }),
  )
  const scopeLabel = (row: {
    branch?: string | null
    zone?: string | null
    area?: string | null
  }): string => {
    if (row.branch) return names.branches.get(String(row.branch)) ?? 'Branch'
    if (row.zone) return names.zones.get(String(row.zone)) ?? 'Zone'
    if (row.area) return names.areas.get(String(row.area)) ?? 'Area'
    return 'No scope'
  }

  const holdersByTemplate = new Map<string, RoleProfileHolder[]>()

  // Custom-role holders from users' staff_roles arrays.
  for (const template of ROLE_PROFILE_TEMPLATES) {
    if (template.kind !== 'custom_role' || !template.role_name) continue
    const holders = users
      .filter((user) => {
        const roles = Array.isArray(user.staff_roles) ? user.staff_roles.map(String) : []
        return (
          user.staff_role === template.role_name || roles.includes(template.role_name!)
        )
      })
      .map((user) => ({
        user_id: String(user.id),
        name:
          [user.first_name, user.last_name].filter(Boolean).join(' ').trim() ||
          user.email ||
          'Unnamed',
        email: user.email ?? null,
        scope_label: scopeLabel(user),
        detail: user.status ?? null,
      }))
    holdersByTemplate.set(template.key, holders)
  }

  const personIds = new Set<string>()
  const branchRows = await directusFetch<{
    data: Array<{
      id: string
      name?: string | null
      pastor?: string | null
      pastor_acting?: boolean | null
      zone?: string | null
      area?: string | null
    }>
  }>(event, '/items/branches', {
    accessToken: adminToken,
    query: { fields: 'id,name,pastor,pastor_acting,zone,area', limit: -1 },
  }).catch(() => ({ data: [] }))
  const youthRows = await directusFetch<{
    data: Array<{
      id: string
      person?: string | null
      role?: string | null
      scope_level?: string | null
      branch?: string | null
      zone?: string | null
      area?: string | null
      status?: string | null
    }>
  }>(event, '/items/youth_officers', {
    accessToken: adminToken,
    query: {
      filter: { status: { _in: ['active', 'acting'] } },
      fields: 'id,person,role,scope_level,branch,zone,area,status',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))
  const deptRows = await directusFetch<{
    data: Array<{
      id: string
      name?: string | null
      department_type?: string | null
      leader_person?: string | null
      branch?: string | null
      zone?: string | null
      area?: string | null
      status?: string | null
    }>
  }>(event, '/items/departments', {
    accessToken: adminToken,
    query: {
      filter: { status: { _eq: 'active' } },
      fields: 'id,name,department_type,leader_person,branch,zone,area,status',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))
  const eventRows = await directusFetch<{
    data: Array<{
      id: string
      title?: string | null
      branch?: string | null
      zone?: string | null
      area?: string | null
    }>
  }>(event, '/items/events', {
    accessToken: adminToken,
    query: { fields: 'id,title,branch,zone,area', limit: -1 },
  }).catch(() => ({ data: [] }))
  const collaboratorRows = await directusFetch<{
    data: Array<{
      event?: string | null
      person?: string | null
      areas?: unknown
      read_only_areas?: unknown
    }>
  }>(event, '/items/event_collaborators', {
    accessToken: adminToken,
    query: {
      fields: 'event,person,areas,read_only_areas',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))

  for (const branch of branchRows.data) {
    if (branch.pastor) personIds.add(String(branch.pastor))
  }
  for (const row of youthRows.data) if (row.person) personIds.add(String(row.person))
  for (const row of deptRows.data) {
    if (row.leader_person) personIds.add(String(row.leader_person))
  }
  for (const row of collaboratorRows.data) {
    if (row.person) personIds.add(String(row.person))
  }
  const personNames = await loadPersonNames(event, adminToken, [...personIds])

  const branchPastor: RoleProfileHolder[] = []
  for (const branch of branchRows.data) {
    if (!branch.pastor) continue
    if (
      !coverageAllowsUser(coverage, {
        branch: String(branch.id),
        zone: branch.zone ? String(branch.zone) : null,
        area: branch.area ? String(branch.area) : null,
      })
    ) {
      continue
    }
    branchPastor.push({
      person_id: String(branch.pastor),
      name: personNames.get(String(branch.pastor)) ?? 'Pastor',
      scope_label: String(branch.name ?? 'Branch'),
      detail: branch.pastor_acting === true ? 'Acting' : null,
      href: `/branches/${String(branch.id)}`,
    })
  }
  holdersByTemplate.set('branch_pastor', branchPastor)

  const youthOfficers: RoleProfileHolder[] = []
  for (const row of youthRows.data) {
    if (!row.person) continue
    if (
      !coverageAllowsUser(coverage, {
        branch: row.branch ? String(row.branch) : null,
        zone: row.zone ? String(row.zone) : null,
        area: row.area ? String(row.area) : null,
      })
    ) {
      continue
    }
    const scope =
      row.scope_level === 'branch' && row.branch
        ? `${names.branches.get(String(row.branch)) ?? 'Branch'} branch`
        : row.scope_level === 'zone' && row.zone
          ? `${names.zones.get(String(row.zone)) ?? 'Zone'} zone`
          : row.scope_level === 'area' && row.area
            ? `${names.areas.get(String(row.area)) ?? 'Area'} area`
            : 'Youth office'
    youthOfficers.push({
      person_id: String(row.person),
      name: personNames.get(String(row.person)) ?? 'Youth officer',
      scope_label: scope,
      detail: row.role ? String(row.role).replace(/_/g, ' ') : (row.status ?? null),
      href: '/youth/trackers/officers',
    })
  }
  holdersByTemplate.set('youth_leader_officer', youthOfficers)

  const departmentHeads: RoleProfileHolder[] = []
  const groupLeaders: RoleProfileHolder[] = []
  for (const row of deptRows.data) {
    if (!row.leader_person) continue
    if (
      !coverageAllowsUser(coverage, {
        branch: row.branch ? String(row.branch) : null,
        zone: row.zone ? String(row.zone) : null,
        area: row.area ? String(row.area) : null,
      })
    ) {
      continue
    }
    const holder: RoleProfileHolder = {
      person_id: String(row.leader_person),
      name: personNames.get(String(row.leader_person)) ?? 'Leader',
      scope_label: String(row.name ?? 'Department'),
      detail: row.department_type === 'group' ? 'Group' : 'Department',
      href: `/departments/${String(row.id)}`,
    }
    if (String(row.department_type ?? '') === 'group') groupLeaders.push(holder)
    else departmentHeads.push(holder)
  }
  holdersByTemplate.set('department_head', departmentHeads)
  holdersByTemplate.set('group_leader', groupLeaders)

  const eventById = new Map(eventRows.data.map((row) => [String(row.id), row]))
  const organisers: RoleProfileHolder[] = []
  for (const row of collaboratorRows.data) {
    if (!row.event || !row.person) continue
    const event = eventById.get(String(row.event))
    if (!event) continue
    if (
      !coverageAllowsUser(coverage, {
        branch: event.branch ? String(event.branch) : null,
        zone: event.zone ? String(event.zone) : null,
        area: event.area ? String(event.area) : null,
      })
    ) {
      continue
    }
    const areas = Array.isArray(row.areas) ? row.areas.map(String).join(', ') : ''
    organisers.push({
      person_id: String(row.person),
      name: personNames.get(String(row.person)) ?? 'Organiser',
      scope_label: String(event.title ?? 'Event'),
      detail: areas || null,
      href: `/events/${String(row.event)}?tab=organisers`,
    })
  }
  holdersByTemplate.set('event_organiser', organisers)

  return {
    templates: ROLE_PROFILE_TEMPLATES.map((template) => ({
      ...template,
      role_ready:
        template.kind === 'custom_role' && template.role_name
          ? roleNames.has(template.role_name)
          : true,
      holders: holdersByTemplate.get(template.key) ?? [],
    })),
  }
}
