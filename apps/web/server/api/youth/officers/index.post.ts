import { z } from 'zod'
import {
  YOUTH_OFFICER_ROLES,
  YOUTH_OFFICER_SCOPE_ROLES,
  YOUTH_OFFICER_SCOPES,
  YOUTH_OFFICER_STATUSES,
} from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import { getPortalScope, requireCan, throwValidation } from '../../../utils/portal'
import {
  assertOfficerConflict,
  enrichOfficers,
  officerPerson,
  officerToken,
  resolveOfficerPlacement,
} from '../../../utils/youth-officers'

const schema = z.object({
  person: z.string().uuid('Choose a person from the church database'),
  role: z.enum(YOUTH_OFFICER_ROLES),
  scope_level: z.enum(YOUTH_OFFICER_SCOPES),
  area: z.string().uuid().nullish(),
  zone: z.string().uuid().nullish(),
  branch: z.string().uuid().nullish(),
  is_zone_officer: z.boolean().default(false),
  status: z.enum(YOUTH_OFFICER_STATUSES).default('active'),
  notes: z.string().trim().max(1000).nullish(),
})

/** POST /api/youth/officers — add an Area/Zone/Branch youth officer. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'youth_officers', 'create')
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  if (!YOUTH_OFFICER_SCOPE_ROLES[form.scope_level].includes(form.role)) {
    throw createError({
      statusCode: 422,
      statusMessage: `That role is not used at ${form.scope_level} level`,
      data: {
        code: 'validation_error',
        fields: { role: 'Choose a role valid for this level' },
      },
    })
  }
  await officerPerson(event, scope, form.person)
  const placement = await resolveOfficerPlacement(event, scope, form)
  await assertOfficerConflict(event, scope, placement)
  const token = await officerToken(event)
  const now = new Date().toISOString()
  const created = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/youth_officers',
    {
      method: 'POST',
      accessToken: token,
      body: {
        person: form.person,
        role: placement.role,
        scope_level: placement.scope_level,
        area: placement.area,
        zone: placement.zone,
        branch: placement.branch,
        is_zone_officer: placement.is_zone_officer,
        status: form.status,
        notes: form.notes ?? null,
        created_by: scope.session.user.id,
        created_at: now,
        updated_at: now,
      },
    },
  )
  const enriched = await enrichOfficers(event, [
    { ...created.data, id: String(created.data.id) },
  ])
  return { data: enriched[0] }
})
