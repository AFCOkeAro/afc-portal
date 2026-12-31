import type { H3Event } from 'h3'
import { z } from 'zod'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  resolveTelegramMiniAccess,
  verifyTelegramMiniRequest,
  type TelegramMiniAccess,
} from '../../../utils/telegram-mini-access'
import {
  isPersonInManagementScope,
  loadManagementTeam,
  managementScopeFromUnit,
  saveManagementTeamMember,
  type ManagementScope,
} from '../../../utils/management-team'
import { MANAGEMENT_TEAM_MODULE_KEYS } from '../../../utils/position-modules'

const schema = z.object({
  person: z.string().uuid(),
  title: z.string().trim().max(80).optional(),
  modules: z.array(z.enum(MANAGEMENT_TEAM_MODULE_KEYS)).default([]),
})

async function requirePastorAccess(event: H3Event): Promise<TelegramMiniAccess> {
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
  return access
}

function personName(person: {
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
}): string {
  return (
    [person.preferred_name || person.first_name, person.last_name]
      .filter(Boolean)
      .join(' ') || 'Member'
  )
}

async function saveAndReload(input: {
  event: H3Event
  token: string
  scope: ManagementScope
  access: TelegramMiniAccess
  body: z.infer<typeof schema>
  person: {
    first_name?: string | null
    last_name?: string | null
    preferred_name?: string | null
  }
}) {
  const { event, token, scope, access, body, person } = input
  const saved = await saveManagementTeamMember(event, token, scope, {
    person: body.person,
    title: body.title || 'Management team',
    modules: body.modules,
    created_by: access.userId,
  })
  const team = await loadManagementTeam(event, token, scope)
  const member = team.members.find((entry) => entry.id === String(saved.id)) ?? {
    ...saved,
    person_name: personName(person),
    module_labels: saved.module_labels,
  }
  return { member, members: team.members }
}

/** POST /api/telegram/mini/management-team — add/update a management team member. */
export default defineEventHandler(async (event) => {
  const access = await requirePastorAccess(event)
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a person and valid modules',
      data: { code: 'validation_error' },
    })
  }
  const token = await directusAdminToken(event)
  const scope = managementScopeFromUnit(access.profileUnit!)
  const check = await isPersonInManagementScope(event, token, scope, parsed.data.person)
  if (!check.ok || !check.person) {
    throw createError({
      statusCode: 422,
      statusMessage: 'That person is not an active member of this church scope',
      data: { code: 'person_out_of_scope' },
    })
  }
  return {
    data: await saveAndReload({
      event,
      token,
      scope,
      access,
      body: parsed.data,
      person: check.person,
    }),
  }
})
