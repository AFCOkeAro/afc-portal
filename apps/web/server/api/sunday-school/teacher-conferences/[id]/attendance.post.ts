import { z } from 'zod'
import { CONFERENCE_ATTENDANCE_STATUSES } from '@afc/shared'
import { getPortalScope, requireCan, throwValidation } from '../../../../utils/portal'
import { directusFetch } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import {
  fetchTeachingWorkers,
  sundaySchoolServerToken,
} from '../../../../utils/teaching-workers'

const schema = z.object({
  present: z.array(z.string().uuid()).max(2000).optional(),
  statuses: z
    .record(z.string().uuid(), z.enum(CONFERENCE_ATTENDANCE_STATUSES))
    .optional(),
})

/** POST /api/sunday-school/teacher-conferences/:id/attendance — replace present marks. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_registers', 'update')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A conference id is required' })
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const statusMap: Record<string, string> = {}
  if (parsed.data.statuses) {
    for (const [personId, status] of Object.entries(parsed.data.statuses)) {
      statusMap[personId] = status
    }
  } else {
    for (const personId of parsed.data.present ?? []) statusMap[personId] = 'present'
  }
  const presentIds = Object.entries(statusMap)
    .filter(([, status]) => status === 'present')
    .map(([personId]) => personId)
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
  const bad = Object.keys(statusMap).filter((pid) => !allowed.has(pid))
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
  for (const [personId, status] of Object.entries(statusMap)) {
    await directusFetch(event, '/items/teacher_conference_attendance', {
      method: 'POST',
      accessToken: token,
      body: {
        conference: id,
        branch,
        zone,
        person: personId,
        present: status === 'present',
        status,
        recorded_at: new Date().toISOString(),
      },
    })
  }
  // Carry each worker's latest conference state onto their person profile
  // (0199) so the next conference's Not-around list and the profile agree.
  const adminToken = await directusAdminToken(event).catch(() => token)
  const now = new Date().toISOString()
  for (const teacher of teachers) {
    const status = statusMap[teacher.id] ?? 'absent'
    await directusFetch(event, `/items/people/${teacher.id}`, {
      method: 'PATCH',
      accessToken: adminToken,
      body: {
        conference_status: status,
        conference_status_updated_at: now,
      },
    }).catch(() => null)
  }
  return {
    data: {
      conference: id,
      present_count: presentIds.length,
      statuses: statusMap,
    },
  }
})
