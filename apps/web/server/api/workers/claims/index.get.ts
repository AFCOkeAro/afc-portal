import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  getPortalScope,
  mergeFilters,
  multiQueryValues,
  requireCan,
  scopeFilter,
} from '../../../utils/portal'

/**
 * GET /api/workers/claims?status=pending|all — review queue (AFC-1403).
 *
 * Manual approval by role-holders (branch_admin+ in scope; area sees all).
 * Reads run as the admin token after the portal gate + branch scope, the
 * team-notify precedent: the Directus staff policies predate this
 * collection, and scopeFilter keeps every row inside the reviewer's own
 * branches. `status` accepts several values (`?status=pending,approved`).
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'worker_claims', 'read')

  const query = getQuery(event)
  const statuses = multiQueryValues(query.status ?? 'pending', {
    allowed: ['pending', 'approved', 'rejected', 'all'],
    code: 'invalid_status',
    message: 'status must be pending, approved, rejected or all',
  })
  const filter =
    !statuses || statuses.includes('all') ? {} : { status: { _in: statuses } }

  const token = await directusAdminToken(event)
  const rows = await directusFetch<{
    data: Array<{
      id: string
      person: string | null
      surname: string
      date_of_birth: string
      phone: string | null
      email: string | null
      branch: string | null
      headshot_file: string | null
      source: string | null
      sheet_wid: string | null
      status: string
      review_note: string | null
      reviewed_at: string | null
      created_at: string
    }>
  }>(event, '/items/worker_claims', {
    accessToken: token,
    query: {
      filter: mergeFilters(filter, scopeFilter(scope)),
      fields:
        'id,person,surname,date_of_birth,phone,email,branch,headshot_file,source,sheet_wid,status,review_note,reviewed_at,created_at',
      sort: 'created_at',
      limit: 100,
    },
  }).catch(() => ({ data: [] as never[] }))

  const data = rows.data ?? []
  const branchIds = [
    ...new Set(data.map((row) => row.branch).filter(Boolean)),
  ] as string[]
  const personIds = [
    ...new Set(data.map((row) => row.person).filter(Boolean)),
  ] as string[]
  const [branches, people] = await Promise.all([
    branchIds.length > 0
      ? directusFetch<{ data: Array<{ id: string; name: string }> }>(
          event,
          '/items/branches',
          {
            accessToken: token,
            query: { filter: { id: { _in: branchIds } }, fields: 'id,name', limit: -1 },
          },
        ).catch(() => ({ data: [] as Array<{ id: string; name: string }> }))
      : Promise.resolve({ data: [] as Array<{ id: string; name: string }> }),
    personIds.length > 0
      ? directusFetch<{
          data: Array<{ id: string; first_name: string | null; last_name: string | null }>
        }>(event, '/items/people', {
          accessToken: token,
          query: {
            filter: { id: { _in: personIds } },
            fields: 'id,first_name,last_name',
            limit: -1,
          },
        }).catch(() => ({
          data: [] as Array<{
            id: string
            first_name: string | null
            last_name: string | null
          }>,
        }))
      : Promise.resolve({
          data: [] as Array<{
            id: string
            first_name: string | null
            last_name: string | null
          }>,
        }),
  ])
  const branchNames = new Map((branches.data ?? []).map((b) => [b.id, b.name]))
  const personNames = new Map(
    (people.data ?? []).map((p) => [
      p.id,
      `${p.first_name ?? ''} ${p.last_name ?? ''}`.trim() || 'Unnamed',
    ]),
  )

  return {
    data: data.map((row) => ({
      ...row,
      id: String(row.id),
      branch_name: row.branch ? (branchNames.get(row.branch) ?? null) : null,
      person_name: row.person ? (personNames.get(row.person) ?? null) : null,
    })),
  }
})
