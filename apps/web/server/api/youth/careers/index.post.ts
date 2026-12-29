import { z } from 'zod'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  can,
  getPortalScope,
  listItems,
  mergeFilters,
  scopeFilter,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))

const schema = z.object({
  person: z.string().uuid('Choose a person'),
  track: z.enum(['career', 'entrepreneur', 'both']).default('career'),
  career_interest: optional(1000),
  industry: optional(200),
  employer: optional(200),
  job_title: optional(200),
  skills: optional(1000),
  mentorship_needed: z.boolean().optional().default(false),
  cv_ready: z.boolean().optional().default(false),
  business_name: optional(200),
  business_sector: optional(200),
  business_stage: z
    .enum(['idea', 'startup', 'growing', 'established'])
    .nullish()
    .or(z.literal(''))
    .transform((value) => (value ? value : null)),
  business_registered: z.boolean().optional().default(false),
  funding_needs: optional(1000),
  mentor_name: optional(200),
  notes: optional(2000),
  pbj_category: z
    .enum(['professional', 'business_owner', 'job_seeker'])
    .nullish()
    .or(z.literal(''))
    .transform((value) => (value ? value : null)),
  pbj_registered: z.boolean().optional().default(false),
  open_to_mentor: z.boolean().optional().default(false),
  pbj_notes: optional(2000),
  status: z.enum(['active', 'inactive']).default('active'),
})

/** POST /api/youth/careers — create or update a person's career profile. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot edit youth career profiles',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const people = await listItems<{ id: string; branch?: string | null }>(
    event,
    scope,
    'people',
    {
      filter: mergeFilters({ id: { _eq: form.person } }, scopeFilter(scope)),
      fields: ['id', 'branch'],
      limit: 1,
    },
  ).catch(() => ({ data: [] as Array<{ id: string; branch?: string | null }> }))
  const person = people.data[0]
  if (!person) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That person was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  const branchId = person.branch ? String(person.branch) : null
  const accessToken = await directusAdminToken(event)
  let zoneId: string | null = null
  if (branchId) {
    const branchRow = await directusFetch<{ data: { zone?: string | null } }>(
      event,
      `/items/branches/${branchId}`,
      { accessToken, query: { fields: 'zone' } },
    ).catch(() => ({ data: { zone: null } }))
    zoneId = branchRow.data?.zone ? String(branchRow.data.zone) : null
  }
  const now = new Date().toISOString()
  const body: Record<string, unknown> = {
    person: form.person,
    track: form.track,
    career_interest: form.career_interest,
    industry: form.industry,
    employer: form.employer,
    job_title: form.job_title,
    skills: form.skills,
    mentorship_needed: form.mentorship_needed,
    cv_ready: form.cv_ready,
    business_name: form.business_name,
    business_sector: form.business_sector,
    business_stage: form.business_stage,
    business_registered: form.business_registered,
    funding_needs: form.funding_needs,
    mentor_name: form.mentor_name,
    notes: form.notes,
    pbj_category: form.pbj_category,
    pbj_registered: form.pbj_registered,
    open_to_mentor: form.open_to_mentor,
    pbj_notes: form.pbj_notes,
    status: form.status,
    branch: branchId,
    zone: zoneId,
    updated_at: now,
  }
  try {
    const existing = await directusFetch<{
      data: Array<{ id: string }>
    }>(event, '/items/youth_career_profiles', {
      accessToken,
      query: {
        filter: { person: { _eq: form.person } },
        fields: 'id',
        limit: 1,
      },
    })
    if (existing.data[0]) {
      const updated = await directusFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/youth_career_profiles/${String(existing.data[0].id)}`,
        { method: 'PATCH', accessToken, body },
      )
      return { data: { ...updated.data, id: String(updated.data.id) } }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/youth_career_profiles',
      {
        method: 'POST',
        accessToken,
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
    throwStoreUnavailable(error, 'youth_careers', '0191')
  }
})
