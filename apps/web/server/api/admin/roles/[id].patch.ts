import { requireArea } from '../../../utils/admin-guard'
import {
  forgetRoleGrantCaches,
  isProtectedRole,
  overrideRoleKeys,
} from '../../../utils/custom-grants'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'

const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 _-]{2,59}$/

/** PATCH /api/admin/roles/:id — rename a custom role and update its holders. */
export default defineEventHandler(async (event) => {
  await requireArea(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  const adminToken = await directusAdminToken(event)
  const body = await readBody<{ name?: unknown }>(event)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (!NAME_PATTERN.test(name)) {
    throw createError({
      statusCode: 400,
      statusMessage:
        'Role name must be 3-60 letters, digits, spaces, underscores or hyphens',
      data: { code: 'validation_error', fields: { name: 'Invalid role name' } },
    })
  }
  if (isProtectedRole(name)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That name is reserved for a built-in role',
      data: { code: 'validation_error', fields: { name: 'Reserved role name' } },
    })
  }
  const role = await directusFetch<{ data: { id: string; name: string } | null }>(
    event,
    `/roles/${id}`,
    { accessToken: adminToken, query: { fields: 'id,name' } },
  ).catch(() => ({ data: null }))
  if (!role.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Role not found',
      data: { code: 'not_found' },
    })
  }
  if (isProtectedRole(role.data.name)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Built-in role names are fixed in code and cannot be renamed',
      data: { code: 'built_in_role_fixed' },
    })
  }
  const oldName = role.data.name
  if (oldName === name) return { data: { id, name, updated_users: 0 } }
  const duplicate = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/roles',
    {
      accessToken: adminToken,
      query: { filter: { name: { _eq: name } }, fields: 'id', limit: 2 },
    },
  )
  if ((duplicate.data ?? []).some((row) => row.id !== id)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A role with that name already exists',
      data: { code: 'validation_error', fields: { name: 'Already used' } },
    })
  }
  await directusFetch(event, `/roles/${id}`, {
    accessToken: adminToken,
    method: 'PATCH',
    body: { name },
  })
  const users = await directusFetch<{
    data: Array<{ id: string; staff_role: string | null; staff_roles?: string[] | null }>
  }>(event, '/users', {
    accessToken: adminToken,
    query: { fields: 'id,staff_role,staff_roles', limit: -1 },
  }).catch(() => ({ data: [] }))
  let updated = 0
  for (const user of users.data ?? []) {
    const roles = Array.isArray(user.staff_roles) ? user.staff_roles : []
    const hasOld = user.staff_role === oldName || roles.includes(oldName)
    if (!hasOld) continue
    const nextRoles =
      roles.length > 0
        ? roles.map((r) => (r === oldName ? name : r))
        : user.staff_role === oldName
          ? [name]
          : roles
    await directusFetch(event, `/users/${user.id}`, {
      accessToken: adminToken,
      method: 'PATCH',
      body: {
        staff_role: user.staff_role === oldName ? name : user.staff_role,
        staff_roles: nextRoles,
      },
    }).catch(() => null)
    updated += 1
  }
  // Mirror role-scoped overrides if the table exists.
  const overrides = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/role_grant_overrides',
    {
      accessToken: adminToken,
      query: {
        filter: { role_key: { _in: overrideRoleKeys(oldName) } },
        fields: 'id',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] }))
  for (const row of overrides.data ?? []) {
    await directusFetch(event, `/items/role_grant_overrides/${row.id}`, {
      accessToken: adminToken,
      method: 'PATCH',
      body: { role_key: name },
    }).catch(() => null)
  }
  forgetRoleGrantCaches(oldName)
  forgetRoleGrantCaches(name)
  return { data: { id, name, updated_users: updated } }
})
