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
  const teachers = branch
    ? await fetchTeachingWorkers(event, scope, branch, { includeUnavailable: true })
    : []
  const allTeacherIds = new Set(teachers.map((t) => t.id))
  const blocked = new Map(
    teachers
      .filter((t) => t.attendance_blocked)
      .map((t) => [t.id, t.unavailable_reason ?? 'unavailable']),
  )
  const bad = Object.keys(statusMap).filter((pid) => !allTeacherIds.has(pid))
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
  const attemptedBlocked = Object.entries(statusMap).filter(
    ([pid, status]) => blocked.has(pid) && status !== 'absent',
  )
  if (attemptedBlocked.length > 0) {
    const reason = blocked.get(attemptedBlocked[0]![0]) ?? 'unavailable'
    throw createError({
      statusCode: 422,
      statusMessage:
        reason === 'disciplined'
          ? 'A worker on discipline cannot be marked for attendance until the discipline is lifted by the authority'
          : 'A transferred worker cannot be marked for attendance in this branch',
      data: {
        code: 'worker_unavailable',
        fields: {
          present:
            reason === 'disciplined'
              ? 'Worker is on discipline'
              : 'Worker has been transferred out',
        },
      },
    })
  }
  // Blocked workers are not written at all; statusMap from an older client
  // may contain their default 'absent' rows, which are simply ignored.
  const markableStatusMap: Record<string, string> = {}
  for (const [personId, status] of Object.entries(markableStatusMap)) {
    if (blocked.has(personId)) continue
    markableStatusMap[personId] = status
  }
  const presentIds = Object.entries(markableStatusMap)
    .filter(([, status]) => status === 'present')
    .map(([personId]) => personId)
  const markableTeachers = teachers.filter((t) => !t.attendance_blocked)
  if (markableTeachers.length === 0 && Object.keys(markableStatusMap).length > 0) {
    throw createError({
      statusCode: 422,
      statusMessage: 'No available teachers can be marked for attendance',
      data: { code: 'no_markable_teachers' },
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
  for (const teacher of markableTeachers) {
    const status = markableStatusMap[teacher.id] ?? 'absent'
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
      statuses: markableStatusMap,
    },
  }
})
