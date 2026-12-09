import { listQuerySchema } from '@afc/shared'
import { getPortalScope, listItems, requireCan } from '../../utils/portal'
import { logScopedQuery, officeBranchScope } from '../../utils/office'

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'office_minutes', 'read')

  const query = getQuery(event)
  const parsed = listQuerySchema.safeParse({
    page: query.page ?? 1,
    limit: query.limit ?? 25,
    sort: query.sort ?? '-meeting_date',
  })
  const paging = parsed.success
    ? parsed.data
    : { page: 1, limit: 25 as number, sort: '-meeting_date' }
  logScopedQuery(scope, 'minutes.list', {})

  const { data, meta } = await listItems<Record<string, unknown>>(
    event,
    scope,
    'office_minutes',
    {
      filter: { ...officeBranchScope(scope) },
      page: paging.page,
      limit: paging.limit,
      sort: paging.sort,
    },
  )
  // Probe rows never count: fixture titles/bodies (TEST/PROBE/seed markers)
  // are stripped from the portal list while staying in the register.
  const probe = /(^|\b)(test|probe|seed|sample|demo)(\b|[_-])/i
  const clean = (data ?? []).filter(
    (row) => !probe.test(String(row.title ?? '')) && !probe.test(String(row.body ?? '')),
  )
  return {
    data: clean,
    meta: {
      ...meta,
      total: (meta?.total ?? clean.length) - (data.length - clean.length),
    },
  }
})
