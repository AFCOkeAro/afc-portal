import {
  branchNames,
  getPortalScope,
  listItems,
  mergeFilters,
  multiQueryValues,
  requireCan,
  scopeFilter,
  visibleFields,
} from '../../utils/portal'
import {
  buildWorkerDirectoryRows,
  filterWorkerDirectoryRows,
  summarizeWorkerDirectory,
} from '../../utils/worker-directory'

/**
 * GET /api/workers/directory — Workers hub directory (restructure Phase 2).
 *
 * Reads the existing people register under its normal people:read gate and
 * branch scope, then keeps people with worker_roles offices. Search, office
 * and branch filters run over the scoped set; no new collection or grant.
 * Hidden fields (phone/email/etc.) are dropped by visibleFields before the
 * rows leave the server.
 */
const WORKER_DIRECTORY_FIELDS = [
  'id',
  'first_name',
  'last_name',
  'preferred_name',
  'phone',
  'email',
  'branch',
  'membership_status',
  'status',
  'photo_file',
  'worker_roles',
  'hq_worker_id',
]

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'people', 'read')

  const query = getQuery(event)
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 120) : ''
  const office = multiQueryValues(query.office)
  const branch = multiQueryValues(query.branch)
  const status =
    typeof query.status === 'string' && query.status !== '' ? query.status : 'active'
  const statusFilter =
    status === 'all'
      ? undefined
      : {
          status: {
            _eq: ['active', 'inactive', 'archived'].includes(status) ? status : 'active',
          },
        }

  const result = await listItems<Record<string, unknown>>(event, scope, 'people', {
    filter: mergeFilters(
      statusFilter,
      branch ? { branch: { _in: branch } } : undefined,
      scopeFilter(scope),
    ),
    fields: visibleFields(scope, 'people', WORKER_DIRECTORY_FIELDS),
    limit: -1,
  })

  const names = await branchNames(event, scope)
  const allRows = buildWorkerDirectoryRows(result.data, names)
  const rows = filterWorkerDirectoryRows(allRows, {
    search,
    offices: office,
    branches: branch,
  })
  return {
    data: rows,
    summary: summarizeWorkerDirectory(rows),
    // Stable filter choices: selected office must stay selectable after the
    // table narrows to it, so options come from the unfiltered scoped set.
    office_options: summarizeWorkerDirectory(allRows).offices,
  }
})
