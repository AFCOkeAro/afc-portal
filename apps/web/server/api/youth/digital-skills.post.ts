import { z } from 'zod'
import { directusFetch } from '../../utils/directus'
import {
  can,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { initiativeToken, resolvePersonPlacement } from '../../utils/youth-initiatives'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))

const schema = z.object({
  id: z.string().uuid().optional(),
  person: z.string().uuid('Choose a person'),
  cohort: z.string().trim().min(1).max(120).default('General'),
  status: z.enum(['enrolled', 'active', 'completed', 'dropped']).default('enrolled'),
  soft_skills: optional(2000),
  laptop_lent: z.boolean().optional().default(false),
  laptop_serial: optional(120),
  attendance_count: z.coerce.number().int().min(0).max(100000).default(0),
  notes: optional(4000),
})

/** POST /api/youth/digital-skills — create/update a digital skills enrolment. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot edit digital skills records',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const token = await initiativeToken(event)
  const placement = await resolvePersonPlacement(event, scope, token, form.person)
  const now = new Date().toISOString()
  const body = {
    person: form.person,
    cohort: form.cohort,
    status: form.status,
    soft_skills: form.soft_skills,
    laptop_lent: form.laptop_lent,
    laptop_serial: form.laptop_serial,
    attendance_count: form.attendance_count,
    notes: form.notes,
    branch: placement.branch,
    zone: placement.zone,
    updated_at: now,
  }
  try {
    let enrollmentId = form.id ?? ''
    if (enrollmentId) {
      const updated = await directusFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/youth_digital_skills_enrollments/${enrollmentId}`,
        { method: 'PATCH', accessToken: token, body },
      )
      return { data: { ...updated.data, id: String(updated.data.id) } }
    }
    const existing = await directusFetch<{ data: Array<{ id: string }> }>(
      event,
      '/items/youth_digital_skills_enrollments',
      {
        accessToken: token,
        query: {
          filter: {
            person: { _eq: form.person },
            cohort: { _eq: form.cohort },
          },
          fields: 'id',
          limit: 1,
        },
      },
    )
    if (existing.data[0]) {
      enrollmentId = String(existing.data[0].id)
      const updated = await directusFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/youth_digital_skills_enrollments/${enrollmentId}`,
        { method: 'PATCH', accessToken: token, body },
      )
      return { data: { ...updated.data, id: String(updated.data.id) } }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/youth_digital_skills_enrollments',
      {
        method: 'POST',
        accessToken: token,
        body: {
          ...body,
          created_by: scope.session.user.id,
          created_at: now,
        },
      },
    )
    return { data: { ...created.data, id: String(created.data.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_digital_skills', '0196')
  }
})
