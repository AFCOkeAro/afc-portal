import { directusAdminToken } from '../../utils/directus-admin'
import { resolvePositionalAccess } from '../../utils/position-modules'
import {
  positionalModuleLinks,
  positionalRoleLabels,
} from '../../utils/positional-module-links'
import { readSession } from '../../utils/session'

/** GET /api/member/modules — web module links for a member's positional roles. */
export default defineEventHandler(async (event) => {
  const session = await readSession(event)
  if (!session) throw createError({ statusCode: 401, statusMessage: 'Sign in required' })
  const personId = session.session.user.personId
  if (!personId) {
    return { data: { links: [], roles: [] } }
  }
  const token =
    (await directusAdminToken(event).catch(() => '')) ||
    String(useRuntimeConfig(event).directusServerToken ?? '')
  if (!token) return { data: { links: [], roles: [] } }
  const access = await resolvePositionalAccess(event, token, personId)
  return {
    data: {
      links: positionalModuleLinks(access),
      roles: positionalRoleLabels(access),
    },
  }
})
