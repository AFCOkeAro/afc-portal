import { z } from 'zod'
import { directusFetch } from '../../utils/directus'
import {
  can,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { initiativeToken } from '../../utils/youth-initiatives'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))

const schema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(2).max(200),
  session_type: z
    .enum(['games', 'speaker', 'mentorship', 'activity', 'other'])
    .default('speaker'),
  category: z
    .enum(['career', 'academic', 'scholarship', 'health', 'finances', 'other'])
    .nullish()
    .or(z.literal(''))
    .transform((value) => (value ? value : null)),
  session_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  institution: optional(255),
  speaker_name: optional(200),
  attendance_count: z.coerce.number().int().min(0).max(100000).default(0),
  branch: z
    .string()
    .uuid()
    .nullish()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  zone: z
    .string()
    .uuid()
    .nullish()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  notes: optional(4000),
  status: z.enum(['planned', 'completed', 'cancelled']).default('planned'),
})

/** POST /api/youth/campus-forum — create/update a campus session or activity. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot edit campus forum records',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const token = await initiativeToken(event)
  let branchId = form.branch
  let zoneId = form.zone
  if (branchId) {
    const branch = await directusFetch<{
      data: { zone?: string | null; area?: string | null }
    }>(event, `/items/branches/${branchId}`, {
      accessToken: token,
      query: { fields: 'zone,area' },
    }).catch(() => ({
      data: null as { zone?: string | null; area?: string | null } | null,
    }))
    if (!branch.data) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That branch was not found',
        data: { code: 'not_found' },
      })
    }
    if (!scope.isArea && !scope.branchIds.includes(branchId)) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
    if (
      scope.isArea &&
      scope.areaId &&
      branch.data.area &&
      String(branch.data.area) !== scope.areaId
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That branch is outside your area',
        data: { code: 'branch_out_of_scope' },
      })
    }
    zoneId = branch.data.zone ? String(branch.data.zone) : zoneId
  } else if (scope.isArea && !scope.areaId) {
    zoneId = form.zone ?? null
  } else if (!scope.isArea && !form.zone) {
    branchId = scope.branchIds[0] ?? null
    if (branchId) {
      const branch = await directusFetch<{ data: { zone?: string | null } }>(
        event,
        `/items/branches/${branchId}`,
        { accessToken: token, query: { fields: 'zone' } },
      ).catch(() => ({ data: { zone: null as string | null } }))
      zoneId = branch.data?.zone ? String(branch.data.zone) : zoneId
    }
  }
  const now = new Date().toISOString()
  const body = {
    title: form.title,
    session_type: form.session_type,
    category: form.category,
    session_date: form.session_date,
    institution: form.institution,
    speaker_name: form.speaker_name,
    attendance_count: form.attendance_count,
    branch: branchId,
    zone: zoneId,
    notes: form.notes,
    status: form.status,
    updated_at: now,
  }
  try {
    if (form.id) {
      const updated = await directusFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/youth_campus_sessions/${form.id}`,
        { method: 'PATCH', accessToken: token, body },
      )
      return { data: { ...updated.data, id: String(updated.data.id) } }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/youth_campus_sessions',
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
    throwStoreUnavailable(error, 'youth_campus_forum', '0196')
  }
})
