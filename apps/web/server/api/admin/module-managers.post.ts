import { requireArea } from '../../utils/admin-guard'
import { forgetRoleGrantCaches, policiesForRole } from '../../utils/custom-grants'
import { directusFetch } from '../../utils/directus'
import { directusAdminToken } from '../../utils/directus-admin'
import {
  MODULE_ACCESS_LEVELS,
  moduleActions,
  moduleManagerCatalog,
  moduleRoleName,
  type ModuleAccessLevel,
} from '../../utils/module-managers'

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

/** POST /api/admin/module-managers — ensure the custom role for a module + access level. */
export default defineEventHandler(async (event) => {
  await requireArea(event)
  const adminToken = await directusAdminToken(event)
  const body = await readBody<{ module?: unknown; level?: unknown }>(event)
  const moduleKey = typeof body?.module === 'string' ? body.module : ''
  const level = typeof body?.level === 'string' ? body.level : ''
  const module = moduleManagerCatalog().find((m) => m.key === moduleKey)
  if (!module) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Unknown module',
      data: { code: 'validation_error', fields: { module: 'Unknown module' } },
    })
  }
  if (!MODULE_ACCESS_LEVELS.some((l) => l.key === level)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Unknown access level',
      data: { code: 'validation_error', fields: { level: 'Unknown level' } },
    })
  }
  const accessLevel = level as ModuleAccessLevel
  const roleName = moduleRoleName(module.key, accessLevel)
  const actions = moduleActions(accessLevel)
  const collections = module.collections.filter(
    (name) =>
      !name.startsWith('directus_') &&
      name !== 'registration' &&
      name !== 'directus_users',
  )

  const roleLookup = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/roles',
    {
      accessToken: adminToken,
      query: { filter: { name: { _eq: roleName } }, fields: 'id', limit: 1 },
    },
  )
  let roleId = roleLookup.data?.[0]?.id ?? ''
  let createdRole = false
  let policies: string[] = []
  if (roleId) {
    policies = await policiesForRole(event, adminToken, roleId)
  } else {
    const role = await directusFetch<{ data: { id: string } }>(event, '/roles', {
      accessToken: adminToken,
      method: 'POST',
      body: {
        name: roleName,
        description: `Module manager: ${module.label} (${accessLevel.replace('_', ' ')}).`,
        icon: 'supervised_user_circle',
      },
    })
    roleId = role.data.id
    createdRole = true
  }
  if (policies.length === 0) {
    const policy = await directusFetch<{ data: { id: string } }>(event, '/policies', {
      accessToken: adminToken,
      method: 'POST',
      body: {
        name: `${roleName} policy`,
        description: `${module.label} module manager (${accessLevel})`,
        app_access: true,
        admin_access: false,
      },
    })
    await directusFetch(event, '/access', {
      accessToken: adminToken,
      method: 'POST',
      body: { role: roleId, policy: policy.data.id },
    })
    policies = [policy.data.id]
  }
  const policyId = policies[0]!
  const existing = await directusFetch<{
    data: Array<{ collection: string; action: string }>
  }>(event, '/permissions', {
    accessToken: adminToken,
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
      accessToken: adminToken,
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
        accessToken: adminToken,
        method: 'POST',
        body: {
          policy: policyId,
          collection,
          action,
          fields: ['*'],
        },
      }).catch(() => null)
    }
  }
  forgetRoleGrantCaches(roleName)
  return {
    data: {
      roleName,
      module: module.key,
      label: module.label,
      level: accessLevel,
      actions,
      collections,
      createdRole,
    },
  }
})
