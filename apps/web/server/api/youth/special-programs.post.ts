import { z } from 'zod'
import { directusFetch } from '../../utils/directus'
import {
  can,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../utils/portal'
import { initiativeToken, loadInitiativeLookups } from '../../utils/youth-initiatives'

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => (value ? value : null))
const count = z.coerce.number().int().min(0).max(100000).default(0)

const schema = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(2).max(200),
  program_type: z
    .enum([
      'youth_concert',
      'youth_day',
      'revival',
      'outreach',
      'camp',
      'conference',
      'sports',
      'other',
    ])
    .default('other'),
  scope_level: z.enum(['branch', 'zone', 'area']).default('branch'),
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
  area: z
    .string()
    .uuid()
    .nullish()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  start_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  end_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .nullish()
    .or(z.literal(''))
    .transform((v) => (v ? v : null)),
  venue: optional(255),
  description: optional(4000),
  attendance_count: count,
  male_count: count,
  female_count: count,
  souls_won: count,
  follow_ups: count,
  blessings_salvation: count,
  blessings_sanctification: count,
  blessings_baptism_holy_ghost: count,
  blessings_reanointing: count,
  blessings_healing: count,
  blessings_other: count,
  blessings: optional(4000),
  challenges: optional(4000),
  status: z.enum(['planned', 'completed', 'cancelled']).default('completed'),
})

/** POST /api/youth/special-programs — submit/update a branch, zone or area special programme. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot submit special programmes',
      data: { code: 'forbidden' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const token = await initiativeToken(event)
  try {
    const lookups = await loadInitiativeLookups(event, token)
    let branchId: string | null = null
    let zoneId: string | null = null
    let areaId: string | null = null
    if (form.scope_level === 'branch') {
      branchId = form.branch
      if (!branchId) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Choose the branch for this programme',
          data: { code: 'validation_error', fields: { branch: 'Required' } },
        })
      }
      const branch = lookups.branches.get(branchId)
      if (!branch) {
        throw createError({ statusCode: 404, statusMessage: 'Branch not found' })
      }
      if (!scope.isArea && !scope.branchIds.includes(branchId)) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That branch is outside your scope',
          data: { code: 'branch_out_of_scope' },
        })
      }
      if (scope.isArea && scope.areaId && branch.area !== scope.areaId) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That branch is outside your area',
          data: { code: 'branch_out_of_scope' },
        })
      }
      zoneId = branch.zone
      areaId = branch.area
    } else if (form.scope_level === 'zone') {
      zoneId = form.zone
      if (!zoneId) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Choose the zone for this programme',
          data: { code: 'validation_error', fields: { zone: 'Required' } },
        })
      }
      const zoneBranches = [...lookups.branches.entries()].filter(
        ([, b]) => b.zone === zoneId,
      )
      if (!scope.isArea) {
        const allowed = new Set([
          ...scope.zoneIds,
          ...zoneBranches
            .filter(([id]) => scope.branchIds.includes(id))
            .map(([, b]) => b.zone)
            .filter((z): z is string => Boolean(z)),
        ])
        if (!allowed.has(zoneId)) {
          throw createError({
            statusCode: 403,
            statusMessage: 'That zone is outside your scope',
            data: { code: 'zone_out_of_scope' },
          })
        }
      }
      const area = zoneBranches[0]?.[1].area ?? null
      if (scope.isArea && scope.areaId && area && area !== scope.areaId) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That zone is outside your area',
          data: { code: 'zone_out_of_scope' },
        })
      }
      areaId = area
      branchId = null
    } else {
      areaId = form.area
      if (!areaId) {
        throw createError({
          statusCode: 422,
          statusMessage: 'Choose the area for this programme',
          data: { code: 'validation_error', fields: { area: 'Required' } },
        })
      }
      if (!scope.isArea) {
        throw createError({
          statusCode: 403,
          statusMessage: 'Only an area administrator can submit an area programme',
          data: { code: 'area_out_of_scope' },
        })
      }
      if (scope.areaId && areaId !== scope.areaId) {
        throw createError({
          statusCode: 403,
          statusMessage: 'That area is outside your scope',
          data: { code: 'area_out_of_scope' },
        })
      }
      branchId = null
      zoneId = null
    }
    const now = new Date().toISOString()
    const body = {
      title: form.title,
      program_type: form.program_type,
      scope_level: form.scope_level,
      branch: branchId,
      zone: zoneId,
      area: areaId,
      start_date: form.start_date,
      end_date: form.end_date,
      venue: form.venue,
      description: form.description,
      attendance_count: form.male_count + form.female_count,
      male_count: form.male_count,
      female_count: form.female_count,
      souls_won: form.souls_won,
      follow_ups: form.follow_ups,
      blessings_salvation: form.blessings_salvation,
      blessings_sanctification: form.blessings_sanctification,
      blessings_baptism_holy_ghost: form.blessings_baptism_holy_ghost,
      blessings_reanointing: form.blessings_reanointing,
      blessings_healing: form.blessings_healing,
      blessings_other: form.blessings_other,
      blessings: form.blessings,
      challenges: form.challenges,
      status: form.status,
      updated_at: now,
    }
    if (form.id) {
      const updated = await directusFetch<{ data: Record<string, unknown> }>(
        event,
        `/items/youth_special_programs/${form.id}`,
        { method: 'PATCH', accessToken: token, body },
      )
      return { data: { ...updated.data, id: String(updated.data.id) } }
    }
    const created = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/youth_special_programs',
      {
        method: 'POST',
        accessToken: token,
        body: { ...body, created_by: scope.session.user.id, created_at: now },
      },
    )
    return { data: { ...created.data, id: String(created.data.id) } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'youth_special_programs', '0197')
  }
})
