import { z } from 'zod'
import { YOUTH_OFFICER_SCOPES, YOUTH_OFFICER_STATUSES } from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import { getPortalScope, requireCan, throwValidation } from '../../../utils/portal'
import {
  assertOfficerConflict,
  enrichOfficers,
  fetchAllOfficers,
  officerPerson,
  officerToken,
  resolveOfficerPlacement,
  youthOfficerRoleAllowed,
} from '../../../utils/youth-officers'
import { notifyYouthOfficerAdded } from '../../../utils/telegram-notify'

const schema = z.object({
  person: z.string().uuid().optional(),
  role: z.string().trim().min(1).max(80).optional(),
  scope_level: z.enum(YOUTH_OFFICER_SCOPES).optional(),
  area: z.string().uuid().nullish(),
  zone: z.string().uuid().nullish(),
  branch: z.string().uuid().nullish(),
  is_zone_officer: z.boolean().optional(),
  status: z.enum(YOUTH_OFFICER_STATUSES).or(z.literal('')).optional(),
  notes: z.string().trim().max(1000).nullish(),
})

/** PATCH /api/youth/officers/:id — update an officer within scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_officers', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An officer id is required' })
  const rows = await fetchAllOfficers(event, scope)
  const existing = rows.find((row) => String(row.id) === id)
  if (!existing) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That youth officer was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const nextPerson = form.person ?? String(existing.person)
  const nextRole = form.role ?? String(existing.role)
  const nextScope = form.scope_level ?? String(existing.scope_level)
  const nextIsZone = form.is_zone_officer ?? existing.is_zone_officer === true
  if (!(await youthOfficerRoleAllowed(event, nextScope, nextRole))) {
    throw createError({
      statusCode: 422,
      statusMessage: `That role is not used at ${nextScope} level`,
      data: {
        code: 'validation_error',
        fields: { role: 'Choose a role valid for this level' },
      },
    })
  }
  if (form.person && form.person !== existing.person) {
    await officerPerson(event, scope, form.person)
  }
  const placement = await resolveOfficerPlacement(event, scope, {
    role: nextRole as never,
    scope_level: nextScope as never,
    area: form.area ?? (existing.area ? String(existing.area) : null),
    zone: form.zone ?? (existing.zone ? String(existing.zone) : null),
    branch: form.branch ?? (existing.branch ? String(existing.branch) : null),
    is_zone_officer: nextIsZone,
  })
  if ((form.status ?? existing.status ?? 'active') !== 'inactive') {
    await assertOfficerConflict(event, scope, placement, id)
  }
  const token = await officerToken(event)
  const body: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
    role: placement.role,
    scope_level: placement.scope_level,
    area: placement.area,
    zone: placement.zone,
    branch: placement.branch,
    is_zone_officer: placement.is_zone_officer,
  }
  if (form.person !== undefined) body.person = nextPerson
  if (form.status !== undefined) body.status = form.status || 'active'
  if (form.notes !== undefined) body.notes = form.notes ?? null
  const updated = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/youth_officers/${id}`,
    { method: 'PATCH', accessToken: token, body },
  )
  const enriched = await enrichOfficers(event, [
    { ...updated.data, id: String(updated.data.id ?? id) },
  ])
  const officer = enriched[0]
  if (form.person && form.person !== existing.person) {
    notifyYouthOfficerAdded(event, form.person, officer)
  }
  return { data: officer }
})
