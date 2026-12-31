import { directusAdminToken } from '../../../../utils/directus-admin'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
} from '../../../../utils/telegram-mini-access'
import {
  deactivateManagementTeamMember,
  loadManagementTeam,
  managementScopeFromUnit,
} from '../../../../utils/management-team'

/** DELETE /api/telegram/mini/management-team/:id — remove a team member. */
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
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid member id' })
  }
  const token = await directusAdminToken(event)
  const scope = managementScopeFromUnit(access.profileUnit)
  const removed = await deactivateManagementTeamMember(event, token, scope, id)
  if (!removed) {
    throw createError({ statusCode: 404, statusMessage: 'Team member not found' })
  }
  const team = await loadManagementTeam(event, token, scope)
  return { data: { removed: true, members: team.members } }
})
