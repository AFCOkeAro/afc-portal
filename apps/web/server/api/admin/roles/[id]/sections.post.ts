import { accessSection } from '@afc/shared'
import { requireArea, requireSuperAdmin } from '../../../../utils/admin-guard'
import {
  clearOverride,
  forgetRoleGrantCaches,
  isProtectedRole,
  staffRoleForDirectusRoleName,
  writeOverride,
} from '../../../../utils/custom-grants'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import {
  sectionDefaultAllowed,
  sectionOverrideCollection,
} from '../../../../utils/section-access'

/**
 * POST /api/admin/roles/:id/sections — allow/block a whole portal section
 * (board request Dec 2026).
 *
 * Built-in roles: super_admin only (same gate as the collection matrix).
 * Custom roles: area admin. The delta is stored in role_grant_overrides as
 * collection `section:<key>`, action `read`, effect `grant` | `revoke` |
 * `default` (delete override). Deny wins; grant restores a section that is
 * blocked by default (e.g. Youth for Branch/Zone Admin).
 */
export default defineEventHandler(async (event) => {
  await requireArea(event)
  const adminToken = await directusAdminToken(event)
  const body = await readBody<{ section?: unknown; effect?: unknown }>(event)
  const sectionKey = typeof body?.section === 'string' ? body.section : ''
  const effect = typeof body?.effect === 'string' ? body.effect : ''
  if (!accessSection(sectionKey) || !['grant', 'revoke', 'default'].includes(effect)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Unknown section or effect',
      data: { code: 'validation_error' },
    })
  }
  const id = String(getRouterParam(event, 'id') ?? '')
  const role = await directusFetch<{ data: { id: string; name: string } | null }>(
    event,
    `/roles/${id}`,
    { accessToken: adminToken, query: { fields: 'id,name' } },
  ).catch(() => null)
  if (!role?.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Role not found',
      data: { code: 'not_found' },
    })
  }
  const builtIn = isProtectedRole(role.data.name)
  const staffKey = builtIn
    ? (staffRoleForDirectusRoleName(role.data.name) ?? role.data.name)
    : role.data.name
  const actorScope = builtIn ? await requireSuperAdmin(event) : await requireArea(event)
  const actorId = actorScope.session.user.id
  const collection = sectionOverrideCollection(sectionKey)
  if (effect === 'default') {
    await clearOverride(event, staffKey, collection, 'read')
  } else {
    await writeOverride(
      event,
      staffKey,
      collection,
      'read',
      effect as 'grant' | 'revoke',
      null,
      actorId,
    )
  }
  forgetRoleGrantCaches(staffKey)
  const defaultAllowed = sectionDefaultAllowed(sectionKey, [staffKey])
  const allowed = effect === 'revoke' ? false : effect === 'grant' ? true : defaultAllowed
  return {
    data: {
      section: sectionKey,
      effect,
      allowed,
      default_allowed: defaultAllowed,
    },
  }
})
