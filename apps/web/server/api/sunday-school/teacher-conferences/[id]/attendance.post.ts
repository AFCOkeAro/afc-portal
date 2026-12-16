import { z } from 'zod'
import { getPortalScope, requireCan, throwValidation } from '../../../../utils/portal'
import { directusFetch } from '../../../../utils/directus'
import {
  fetchTeachingWorkers,
  sundaySchoolServerToken,
} from '../../../../utils/teaching-workers'

const schema = z.object({ present: z.array(z.string().uuid()).max(2000) })

/** POST /api/sunday-school/teacher-conferences/:id/attendance — replace present marks. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_registers', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A conference id is required' })
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const presentIds = [...new Set(parsed.data.present)]
  const token = await sundaySchoolServerToken(event)
  const row = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/teacher_conferences/${id}`,
    { accessToken: token, query: { fields: 'id,branch,zone' } },
  ).catch(() => {
    throw createError({
      statusCode: 404,
      statusMessage: 'That conference was not found',
      data: { code: 'not_found' },
    })
  })
  const branch = row.data?.branch ? String(row.data.branch) : ''
  if (branch && !scope.isArea && !scope.branchIds.includes(branch)) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That conference was not found',
      data: { code: 'not_found' },
    })
  }
  const teachers = branch ? await fetchTeachingWorkers(event, scope, branch) : []
  const allowed = new Set(teachers.map((t) => t.id))
  const bad = presentIds.filter((pid) => !allowed.has(pid))
  if (bad.length > 0) {
    throw createError({
      statusCode: 422,
      statusMessage: 'Some marked people are not Teachers or Ministers in this branch',
      data: {
        code: 'not_teaching_worker',
        fields: { present: 'Contains ineligible people' },
      },
    })
  }
  const existing = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/teacher_conference_attendance',
    {
      accessToken: token,
      query: { filter: { conference: { _eq: id } }, fields: 'id', limit: -1 },
    },
  ).catch(() => ({ data: [] }))
  for (const mark of existing.data ?? []) {
    await directusFetch(event, `/items/teacher_conference_attendance/${mark.id}`, {
      method: 'DELETE',
      accessToken: token,
    }).catch(() => null)
  }
  const zone = row.data?.zone ? String(row.data.zone) : null
  for (const personId of presentIds) {
    await directusFetch(event, '/items/teacher_conference_attendance', {
      method: 'POST',
      accessToken: token,
      body: {
        conference: id,
        branch,
        zone,
        person: personId,
        present: true,
        recorded_at: new Date().toISOString(),
      },
    })
  }
  return { data: { conference: id, present_count: presentIds.length } }
})
