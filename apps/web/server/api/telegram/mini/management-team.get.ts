import { directusAdminToken } from '../../../utils/directus-admin'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../utils/telegram-mini-access'
import {
  loadManagementTeam,
  managementScopeFromUnit,
} from '../../../utils/management-team'
import { MANAGEMENT_TEAM_MODULES } from '../../../utils/position-modules'

/**
 * GET /api/telegram/mini/management-team
 * Church management team for the pastor's own church profile, with the
 * modules each member may open and candidate people in the same unit.
 */
export default defineEventHandler(async (event) => {
  const { chatId } = verifyTelegramMiniRequest(event)
  const access = await resolveTelegramMiniAccess(event, chatId)
  if (!access) {
    throw createError({ statusCode: 401, statusMessage: 'Link this chat first' })
  }
  if (!access.isPastorLeader || !access.profileUnit) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Only a pastor leader can manage the church management team',
      data: { code: 'forbidden' },
    })
  }
  const token = await directusAdminToken(event)
  const scope = managementScopeFromUnit(access.profileUnit)
  const team = await loadManagementTeam(event, token, scope)
  return {
    data: {
      scope: {
        kind: scope.scope_type,
        id: scope.scope_id,
        name: access.profileUnit.name,
        label: access.profileUnit.label,
      },
      can_manage: true,
      modules: MANAGEMENT_TEAM_MODULES.map((module) => ({
        key: module.key,
        label: module.label,
        description: module.description,
        icon: module.icon,
      })),
      ...team,
    },
  }
})
