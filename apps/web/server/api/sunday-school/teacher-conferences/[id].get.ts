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
  const teachers = branch ? await fetchTeachingWorkers(event, scope, branch) : []
  const present = await directusFetch<{ data: Array<{ person?: string | null }> }>(
    event,
    '/items/teacher_conference_attendance',
    {
      accessToken: token,
      query: {
        filter: { conference: { _eq: id }, present: { _eq: true } },
        fields: 'person',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] }))
  return {
    data: {
      conference: { ...row.data, id },
      teachers,
      present_person_ids: (present.data ?? [])
        .map((m) => String(m.person ?? ''))
        .filter(Boolean),
    },
  }
})
