import type { H3Event } from 'h3'
import { growthTargetSchema, type GrowthTargetInput } from '@afc/shared'
import { directusAdminToken } from '../../utils/directus-admin'
import { directusFetch } from '../../utils/directus'
import { getPortalScope, requireCan, throwValidation } from '../../utils/portal'
import { requireGrowthBranchInScope } from '../../utils/growth-targets'
import { clearChurchGrowthCache } from '../../utils/church-growth'

async function upsertTarget(
  event: H3Event,
  token: string,
  id: string | null,
  payload: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  if (id) {
    const res = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/growth_targets/${id}`,
      { method: 'PATCH', accessToken: token, body: payload },
    )
    return res.data
  }
  const res = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/growth_targets',
    { method: 'POST', accessToken: token, body: payload },
  )
  return res.data
}

async function saveGrowthTarget(
  event: H3Event,
  userId: string,
  form: GrowthTargetInput,
  branchName: string,
): Promise<Record<string, unknown>> {
  const token = await directusAdminToken(event)
  const existing = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/growth_targets',
    {
      accessToken: token,
      query: {
        filter: { branch: { _eq: form.branch }, year: { _eq: form.year } },
        fields: 'id',
        limit: 1,
      },
    },
  )
  const existingId = existing.data?.[0] ? String(existing.data[0].id) : null
  const now = new Date().toISOString()
  const payload = {
    branch: form.branch,
    year: form.year,
    attendance_target: form.attendance_target,
    newcomers_target: form.newcomers_target,
    blessings_target: form.blessings_target,
    special_program_attendance_target: form.special_program_attendance_target,
    updated_by: userId,
    updated_at: now,
    ...(existingId ? {} : { created_by: userId, created_at: now }),
  }
  const saved = await upsertTarget(event, token, existingId, payload)
  return {
    id: String(saved.id),
    branch: form.branch,
    branch_name: branchName,
    year: form.year,
    attendance_target: Number(saved.attendance_target ?? form.attendance_target),
    newcomers_target: Number(saved.newcomers_target ?? form.newcomers_target),
    blessings_target: Number(saved.blessings_target ?? form.blessings_target),
    special_program_attendance_target: Number(
      saved.special_program_attendance_target ?? form.special_program_attendance_target,
    ),
  }
}

/** PUT /api/reports/church-growth-targets — create or update one branch/year target row. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'growth_targets', 'update')
  const parsed = growthTargetSchema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const form = parsed.data
  const branch = await requireGrowthBranchInScope(event, scope, form.branch)
  try {
    const data = await saveGrowthTarget(event, scope.session.user.id, form, branch.name)
    clearChurchGrowthCache()
    return { data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throw createError({
      statusCode: 503,
      statusMessage: 'Growth target storage is temporarily unavailable',
      data: { code: 'growth_target_store_unavailable' },
    })
  }
})
