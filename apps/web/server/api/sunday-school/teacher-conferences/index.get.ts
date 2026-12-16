import { branchNames, getPortalScope, requireCan } from '../../../utils/portal'
import { directusFetch } from '../../../utils/directus'
import { sundaySchoolServerToken } from '../../../utils/teaching-workers'

/** GET /api/sunday-school/teacher-conferences?branch=&limit= — scoped conferences. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'sunday_school_registers', 'read')
  const query = getQuery(event)
  const branch =
    typeof query.branch === 'string' && query.branch.length > 0 ? query.branch : null
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 24))
  if (branch && !scope.isArea && !scope.branchIds.includes(branch)) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That branch is outside your scope',
    })
  }
  const token = await sundaySchoolServerToken(event)
  const filter = branch
    ? { branch: { _eq: branch } }
    : scope.isArea
      ? undefined
      : { branch: { _in: scope.branchIds } }
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/teacher_conferences',
    {
      accessToken: token,
      query: {
        ...(filter ? { filter } : {}),
        fields: 'id,branch,zone,conference_date,title,notes,created_at',
        sort: '-conference_date',
        limit,
      },
    },
  )
  const names = await branchNames(event, scope).catch(() => new Map<string, string>())
  const ids = res.data.map((row) => String(row.id))
  const counts = new Map<string, number>()
  if (ids.length > 0) {
    const marks = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/teacher_conference_attendance',
      {
        accessToken: token,
        query: {
          filter: { conference: { _in: ids }, present: { _eq: true } },
          fields: 'conference',
          limit: -1,
        },
      },
    ).catch(() => ({ data: [] }))
    for (const row of marks.data ?? []) {
      const key = String(row.conference)
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
  }
  return {
    data: res.data.map((row) => ({
      ...row,
      id: String(row.id),
      branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
      present_count: counts.get(String(row.id)) ?? 0,
    })),
  }
})
