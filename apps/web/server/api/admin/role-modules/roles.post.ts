import { requireArea } from '../../../utils/admin-guard'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  createCustomPositionRole,
  type PositionScopeKind,
} from '../../../utils/position-modules'

/** POST /api/admin/role-modules/roles — add a custom positional role (Youth). */
export default defineEventHandler(async (event) => {
  const scope = await requireArea(event)
  const token = await directusAdminToken(event)
  const body = await readBody<{
    scope_kind?: unknown
    label?: unknown
    description?: unknown
  }>(event)
  const kind = String(body?.scope_kind ?? 'youth') as PositionScopeKind
  if (!['youth', 'department', 'group'].includes(kind)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose youth, department or group scope',
      data: { code: 'validation_error', fields: { scope_kind: 'Invalid scope' } },
    })
  }
  const role = await createCustomPositionRole(
    event,
    token,
    kind,
    String(body?.label ?? ''),
    body?.description ? String(body.description) : null,
    scope.session.user.id ?? null,
  )
  return { data: { role } }
})
