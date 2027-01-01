import type { VisitorRow } from '../../../types/portal'
import {
  departmentLeaderVisitorScopeFilter,
  requireZoneInScope,
  scopeZoneIds,
  branchNames,
  getPortalScope,
  listItems,
  mergeFilters,
  multiQueryValues,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
} from '../../utils/portal'

const FIELDS = [
  'id',
  'branch',
  'visitor_first_name',
  'visitor_last_name',
  'email',
  'phone',
  'visit_date',
  'event',
  'age_group',
  'invited_by',
  'person',
  'status',
  'follow_up_owner',
  'next_follow_up_date',
  'notes',
  'source',
  'is_cross_branch_visit',
]

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'visitors', 'read')

  const query = getQuery(event)
  const page = Math.max(1, Number(query.page) || 1)
  const limit = Math.min(100, Math.max(1, Number(query.limit) || 25))
  const search =
    typeof query.search === 'string' ? query.search.trim().slice(0, 120) : undefined
  const branches = multiQueryValues(query.branch)
  // Zone/area scope (board Dec 2026): visitors carry only `branch`, so a
  // zone/area pick resolves to branch ids first (the dashboard pattern).
  const requestedZone =
    typeof query.zone === 'string' && query.zone !== '' ? query.zone : undefined
  const requestedArea =
    typeof query.area === 'string' && query.area !== '' ? query.area : undefined
  requireZoneInScope(scope, requestedZone, await scopeZoneIds(event, scope))
  if (requestedArea && !scope.isArea && requestedArea !== scope.areaId) {
    throw createError({
      statusCode: 403,
      statusMessage: 'That area is outside your scope',
      data: { code: 'area_out_of_scope' },
    })
  }
  let pickBranchIds: string[] | undefined
  if (requestedZone || requestedArea) {
    try {
      const picked = await listItems<{ id: string | number }>(event, scope, 'branches', {
        filter: mergeFilters(
          requestedZone ? { zone: { _eq: requestedZone } } : undefined,
          requestedArea ? { area: { _eq: requestedArea } } : undefined,
        ),
        fields: ['id'],
        limit: -1,
      })
      pickBranchIds = picked.data
        .map((row) => String(row.id))
        .filter((id) => scope.isArea || scope.branchIds.includes(id))
    } catch {
      pickBranchIds = []
    }
  }
  // Multi-pick: `?status=open,new` — `open` still expands to the working
  // set, `all` clears the predicate, concrete values union together.
  const statuses = multiQueryValues(query.status ?? 'open')
  const expanded =
    !statuses || statuses.includes('all')
      ? null
      : [
          ...new Set(
            statuses.flatMap((entry) =>
              entry === 'open' ? ['new', 'follow_up'] : [entry],
            ),
          ),
        ]
  // AFC-660: ?event= badge filter was dead server-side (AFC-649 follow-up).
  // Fail-closed: the event predicate joins the _and with scopeFilter below,
  // so an out-of-scope event id matches nothing instead of leaking rows.
  const eventId =
    typeof query.event === 'string' && query.event.trim()
      ? query.event.trim().slice(0, 120)
      : undefined

  const filter = expanded ? { status: { _in: expanded } } : undefined
  const deptScope = await departmentLeaderVisitorScopeFilter(event, scope)

  // AFC-583: the list read hits the 0025 register. A missing table and a
  // missing read grant both arrive without a deliberate status — map to the
  // named store error, never a bare 500. Deliberate 4xx pass through untouched.
  let result: {
    data: VisitorRow[]
    meta: { total: number; page: number; limit: number }
  }
  try {
    result = await listItems<VisitorRow>(event, scope, 'visitors', {
      filter: mergeFilters(
        filter,
        branches ? { branch: { _in: branches } } : undefined,
        pickBranchIds ? { branch: { _in: pickBranchIds } } : undefined,
        // Event-sourced visitors belong to the event (board Dec 2026):
        // excluded from the church list unless ?event= asks for them.
        eventId ? { event: { _eq: eventId } } : { event: { _null: true } },
        deptScope,
        scopeFilter(scope),
      ),
      fields: FIELDS,
      sort: 'next_follow_up_date,visit_date',
      page,
      limit,
      search: search || undefined,
    })
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'visitor_store', '0025')
  }

  const names = await branchNames(event, scope)
  const rows = result.data.map((row) => ({
    ...row,
    id: String(row.id),
    branch_name: row.branch ? (names.get(String(row.branch)) ?? null) : null,
    person_name: null,
  }))

  return { data: rows, meta: result.meta }
})
