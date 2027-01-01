import { listQuerySchema } from '@afc/shared'
import {
  departmentLeaderTaskScopeFilter,
  getPortalScope,
  listItems,
  multiQueryValues,
  requireCan,
  resolveZoneAreaBranchIds,
  stripHiddenMany,
} from '../../utils/portal'
import { logScopedQuery, officeBranchScope, resolveTaskPeople } from '../../utils/office'

/**
 * GET /api/tasks?status=&mine=1&branch= — scoped task list (US-E3 AC1).
 * `mine=1` narrows to rows assigned to the session user (assignee-scoped
 * views); `status=` / `branch=` accept several values
 * (`?status=todo,blocked`) and narrow with `_in`. Overdue highlighting is
 * computed client-side from due_date + status via the shared
 * `isTaskOverdue` helper, never stored.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'tasks', 'read')

  const query = getQuery(event)
  const parsed = listQuerySchema.safeParse({
    page: query.page ?? 1,
    limit: query.limit ?? 25,
    sort: query.sort ?? 'due_date',
  })
  const paging = parsed.success
    ? parsed.data
    : { page: 1, limit: 25 as number, sort: 'due_date' }
  const statuses = multiQueryValues(query.status)
  const mine = query.mine === '1'
  const relatedType =
    typeof query.related_type === 'string' && query.related_type !== ''
      ? query.related_type
      : undefined
  const relatedId =
    typeof query.related_id === 'string' && query.related_id !== ''
      ? query.related_id
      : undefined
  const branches = multiQueryValues(query.branch)
  // Zone/area picks (office dashboard filter bar): resolve to branch ids
  // and intersect with any explicit branch pick (board Dec 2026 audit).
  const pickBranchIds = await resolveZoneAreaBranchIds(
    event,
    scope,
    typeof query.zone === 'string' && query.zone !== '' ? query.zone : undefined,
    typeof query.area === 'string' && query.area !== '' ? query.area : undefined,
  )
  const effectiveBranches = pickBranchIds
    ? branches
      ? branches.filter((id: string) => pickBranchIds.includes(id))
      : pickBranchIds
    : branches
  logScopedQuery(scope, 'tasks.list', {
    status: statuses ? statuses.join(',') : 'all',
    mine,
    branch: branches ? branches.join(',') : 'all',
  })

  const departmentScope = await departmentLeaderTaskScopeFilter(event, scope)
  const { data, meta } = await listItems<Record<string, unknown>>(event, scope, 'tasks', {
    filter: {
      // Related-scoped reads (event Planning) follow the related record,
      // not the branch scope — area-wide event tasks are branchless.
      ...(relatedId ? {} : officeBranchScope(scope)),
      ...(departmentScope ?? {}),
      ...(statuses ? { status: { _in: statuses } } : {}),
      ...(mine ? { assignee_user: { _eq: scope.session.user.id } } : {}),
      ...(effectiveBranches ? { branch: { _in: effectiveBranches } } : {}),
      ...(relatedType ? { related_type: { _eq: relatedType } } : {}),
      ...(relatedId ? { related_id: { _eq: relatedId } } : {}),
    },
    page: paging.page,
    limit: paging.limit,
    sort: paging.sort,
  })
  // Probe rows never count: fixture titles (TEST/PROBE/seed markers) stay
  // in the register but leave the portal list, same rule as minutes.
  const probe = /(^|\b)(test|probe|seed|sample|demo)(\b|[_-])/i
  const live = (data ?? []).filter((row) => !probe.test(String(row.title ?? '')))
  const rows = stripHiddenMany(scope, 'tasks', live)
  const { ownerByTask, personNames } = await resolveTaskPeople(event, scope, rows)
  const nameOf = (value: unknown): string | null =>
    typeof value === 'string' ? (personNames.get(value) ?? null) : null
  const enriched = rows.map((row) => ({
    ...row,
    owner_name: ownerByTask.get(String(row.id)) ?? null,
    raci_names: {
      responsible: nameOf(row.raci_responsible),
      accountable: nameOf(row.raci_accountable),
      consulted: nameOf(row.raci_consulted),
      informed: nameOf(row.raci_informed),
    },
  }))
  return { data: enriched, meta }
})
