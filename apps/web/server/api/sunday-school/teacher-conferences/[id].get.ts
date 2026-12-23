import { getPortalScope, requireCan } from '../../../utils/portal'
import { directusFetch } from '../../../utils/directus'
import {
  fetchTeachingWorkers,
  sundaySchoolServerToken,
} from '../../../utils/teaching-workers'

/** GET /api/sunday-school/teacher-conferences/:id — conference + eligible teachers + present ids. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_registers', 'read')
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A conference id is required' })
  const token = await sundaySchoolServerToken(event)
  const row = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/teacher_conferences/${id}`,
    {
      accessToken: token,
      query: {
        fields: 'id,branch,zone,conference_date,title,notes,created_by,created_at',
      },
    },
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
  const marks = await directusFetch<{
    data: Array<{
      person?: string | null
      present?: boolean | null
      status?: string | null
    }>
  }>(event, '/items/teacher_conference_attendance', {
    accessToken: token,
    query: {
      filter: { conference: { _eq: id } },
      fields: 'person,present,status',
      limit: -1,
    },
  }).catch(() => ({ data: [] }))
  const statuses: Record<string, string> = {}
  for (const mark of marks.data ?? []) {
    if (!mark.person) continue
    statuses[String(mark.person)] =
      mark.status ?? (mark.present === false ? 'absent' : 'present')
  }
  const specialReasons = new Set([
    'travelled',
    'sick',
    'gospel_errand',
    'maternity',
    'student',
    'other',
  ])
  const carriedPersonIds: string[] = []
  for (const teacher of teachers) {
    if (statuses[teacher.id]) continue
    if (teacher.conference_status && specialReasons.has(teacher.conference_status)) {
      statuses[teacher.id] = teacher.conference_status
      carriedPersonIds.push(teacher.id)
    }
  }
  return {
    data: {
      conference: { ...row.data, id },
      teachers,
      statuses,
      carried_person_ids: carriedPersonIds,
      present_person_ids: Object.entries(statuses)
        .filter(([, status]) => status === 'present')
        .map(([personId]) => personId),
    },
  }
})
