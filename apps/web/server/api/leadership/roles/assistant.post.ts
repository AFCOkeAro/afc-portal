import { leadershipRoleAssistantSchema } from '@afc/shared'
import type { H3Event } from 'h3'
import {
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
  type PortalScope,
} from '../../../utils/portal'
import { directusAdminToken } from '../../../utils/directus-admin'
import { directusFetch } from '../../../utils/directus'
import { forgetPositionModuleCache } from '../../../utils/position-modules'
import {
  resolveLeadershipScope,
  scopeFilterForLeadership,
  personDisplayName,
  type ResolvedLeadershipScope,
} from '../../../utils/leadership-roles'

interface PersonRow {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  branch?: string | null
  status?: string | null
}

interface AssistantInput {
  scope_type: 'branch' | 'zone' | 'area'
  scope_id: string
  position_key: string
  person: string | null
}

interface AppointmentRow {
  id: string
  person?: string | null
  assistant_person?: string | null
}

async function loadActiveAssistantPerson(
  event: H3Event,
  token: string,
  personId: string,
): Promise<PersonRow> {
  const res = await directusFetch<{ data: PersonRow | null }>(
    event,
    `/items/people/${personId}`,
    {
      accessToken: token,
      query: { fields: 'id,first_name,last_name,preferred_name,branch,status' },
    },
  ).catch(() => ({ data: null }))
  if (!res.data || String(res.data.status ?? 'active') !== 'active') {
    throw createError({
      statusCode: 422,
      statusMessage: 'Choose an active person from this church scope',
      data: { code: 'assistant_out_of_scope' },
    })
  }
  if (!res.data.branch) {
    throw createError({
      statusCode: 422,
      statusMessage: 'That person has no branch on record',
      data: { code: 'assistant_branch_missing' },
    })
  }
  return res.data
}

async function branchMatchesPlacement(
  event: H3Event,
  token: string,
  personBranch: string,
  placement: ResolvedLeadershipScope,
): Promise<boolean> {
  if (placement.scope_type === 'branch') {
    return personBranch === placement.scope_id
  }
  const res = await directusFetch<{
    data: { id: string; zone?: string | null; area?: string | null } | null
  }>(event, `/items/branches/${personBranch}`, {
    accessToken: token,
    query: { fields: 'id,zone,area' },
  }).catch(() => ({ data: null }))
  const branch = res.data
  if (placement.scope_type === 'zone') {
    return Boolean(branch?.zone && String(branch.zone) === placement.scope_id)
  }
  return Boolean(branch?.area && String(branch.area) === placement.scope_id)
}

async function validateAssistant(
  event: H3Event,
  scope: PortalScope,
  placement: ResolvedLeadershipScope,
  personId: string,
  headPersonId: string | null,
): Promise<PersonRow> {
  if (headPersonId && headPersonId === personId) {
    throw createError({
      statusCode: 422,
      statusMessage: 'The assistant must be a different person from the role head',
      data: { code: 'assistant_same_as_head' },
    })
  }
  const token = await directusAdminToken(event).catch(() => scope.token)
  const person = await loadActiveAssistantPerson(event, token, personId)
  if (!(await branchMatchesPlacement(event, token, String(person.branch), placement))) {
    throw createError({
      statusCode: 422,
      statusMessage: 'That person is outside this leadership scope',
      data: { code: 'assistant_out_of_scope' },
    })
  }
  return person
}

async function findCurrentAppointment(
  event: H3Event,
  scope: PortalScope,
  placement: ResolvedLeadershipScope,
  positionId: string,
): Promise<AppointmentRow> {
  const current = await listItems<AppointmentRow>(
    event,
    scope,
    'leadership_appointments',
    {
      filter: {
        _and: [
          { status: { _eq: 'current' } },
          { position: { _eq: positionId } },
          scopeFilterForLeadership(placement),
        ],
      },
      fields: ['id', 'person', 'assistant_person'],
      limit: 1,
    },
  )
  const appointment = current.data[0]
  if (!appointment) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Assign the main role holder before adding an assistant',
      data: { code: 'assistant_requires_head' },
    })
  }
  return appointment
}

async function resolvePosition(
  event: H3Event,
  scope: PortalScope,
  positionKey: string,
): Promise<{ id: string; key: string; name: string }> {
  const positions = await listItems<{ id: string; key: string; name: string }>(
    event,
    scope,
    'leadership_positions',
    {
      filter: { key: { _eq: positionKey } },
      fields: ['id', 'key', 'name'],
      limit: 1,
    },
  )
  const position = positions.data[0]
  if (!position) {
    throw createError({
      statusCode: 422,
      statusMessage: 'That leadership role does not exist',
      data: { code: 'position_unknown' },
    })
  }
  if (!/usher|treasurer/i.test(String(position.key ?? ''))) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Assistants are supported for Usher and Treasurer roles',
      data: { code: 'assistant_role_unsupported' },
    })
  }
  return position
}

async function assignAssistant(
  event: H3Event,
  scope: PortalScope,
  form: AssistantInput,
): Promise<Record<string, unknown>> {
  const placement = await resolveLeadershipScope(
    event,
    scope,
    form.scope_type,
    form.scope_id,
  )
  const position = await resolvePosition(event, scope, form.position_key)
  const appointment = await findCurrentAppointment(event, scope, placement, position.id)
  let assistantName: string | null = null
  if (form.person) {
    const person = await validateAssistant(
      event,
      scope,
      placement,
      form.person,
      appointment.person ? String(appointment.person) : null,
    )
    assistantName = personDisplayName(person as unknown as Record<string, unknown>)
  }
  const updated = await updateItem<Record<string, unknown>>(
    event,
    scope,
    'leadership_appointments',
    String(appointment.id),
    { assistant_person: form.person, updated_at: new Date().toISOString() },
  )
  forgetPositionModuleCache()
  return {
    ...updated,
    id: String(updated.id ?? appointment.id),
    assistant_person: form.person,
    assistant_person_name: assistantName,
  }
}

/** POST /api/leadership/roles/assistant — set or clear an assistant for a role. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'leadership_appointments', 'create')
  requireCan(scope, 'leadership_appointments', 'update')
  const parsed = leadershipRoleAssistantSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  try {
    return { data: await assignAssistant(event, scope, parsed.data) }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'leadership_store', '0146')
  }
})
