import {
  assertWeeklyViewAccess,
  resolveWeeklyAccess,
  weeklyFetch,
} from '../../../../utils/attendance-weekly'
import { throwStoreUnavailable } from '../../../../utils/portal'
import { fetchTransferredOutIds } from '../../../../utils/worker-availability'

interface PersonLite {
  id: string
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
  gender?: string | null
  branch?: string | null
  worker_roles?: unknown
  status?: string | null
}
function rolesOf(row: PersonLite): string[] {
  const raw = row.worker_roles
  if (Array.isArray(raw)) return raw.map((v) => String(v ?? '')).filter(Boolean)
  if (typeof raw === 'string' && raw.trim()) return [raw.trim()]
  return []
}
function nameOf(row: PersonLite): string {
  const preferred = String(row.preferred_name ?? '').trim()
  const first = String(row.first_name ?? '').trim()
  const last = String(row.last_name ?? '').trim()
  return preferred || [first, last].filter(Boolean).join(' ').trim() || 'Unnamed worker'
}

/** GET /api/attendance/sheets/conference-roster/people?branch=&date=&search=
 * Search teachers/ministers/pastors/AVS workers from any centre to add as a
 * conference guest (cross-centre attendance). */
export default defineEventHandler(async (event) => {
  const access = await resolveWeeklyAccess(event)
  if (!access) {
    throw createError({
      statusCode: 401,
      statusMessage: 'Sign in or enter your branch PIN to open attendance sheets',
      data: { code: 'weekly_access_required' },
    })
  }
  const query = getQuery(event)
  const branch = typeof query.branch === 'string' ? query.branch : ''
  const date = typeof query.date === 'string' ? query.date : ''
  const search = typeof query.search === 'string' ? query.search.trim() : ''
  if (!branch || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A branch and date (YYYY-MM-DD) are required',
      data: { code: 'validation_error' },
    })
  }
  await assertWeeklyViewAccess(event, access, branch)
  if (search.length < 2) return { data: [] }
  const token = access.token
  try {
    const [peopleRes, branches, centres] = await Promise.all([
      weeklyFetch<{ data: PersonLite[] }>(event, token, '/items/people', {
        query: {
          filter: {
            _or: [
              { first_name: { _icontains: search } },
              { last_name: { _icontains: search } },
              { preferred_name: { _icontains: search } },
            ],
          },
          fields:
            'id,first_name,last_name,preferred_name,gender,branch,worker_roles,status',
          limit: 80,
        },
      }),
      weeklyFetch<{ data: Array<{ id: string; name: string }> }>(
        event,
        token,
        '/items/branches',
        { query: { fields: 'id,name', limit: -1 } },
      ),
      weeklyFetch<{ data: Array<{ branch: string | null; name: string }> }>(
        event,
        token,
        '/items/conference_centres',
        {
          query: {
            filter: { status: { _eq: 'active' } },
            fields: 'branch,name',
            limit: -1,
          },
        },
      ),
    ])
    const branchNames = new Map(branches.data.map((b) => [String(b.id), b.name]))
    const branchCentre = new Map<string, string>()
    for (const c of centres.data) {
      if (c.branch && !branchCentre.has(String(c.branch))) {
        branchCentre.set(String(c.branch), String(c.name))
      }
    }
    const candidates = peopleRes.data.filter((row) => {
      if (['archived', 'deceased', 'left'].includes(String(row.status ?? 'active'))) {
        return false
      }
      return rolesOf(row).some((role) => /teacher|minister|pastor|avs/i.test(role))
    })
    const transferredOut = await fetchTransferredOutIds(event, candidates)
    const data = candidates
      .filter(
        (row) => row.status !== 'disciplined' && !transferredOut.has(String(row.id)),
      )
      .slice(0, 20)
      .map((row) => {
        const personId = String(row.id)
        const branchId = row.branch ? String(row.branch) : null
        return {
          id: personId,
          person: personId,
          name: nameOf(row),
          gender: row.gender ?? null,
          branch: branchId,
          branch_name: branchId ? (branchNames.get(branchId) ?? null) : null,
          worker_roles: rolesOf(row),
          person_status: row.status ?? 'active',
          disciplined: row.status === 'disciplined',
          is_guest: true,
          guest_centre: branchId ? (branchCentre.get(branchId) ?? null) : null,
          mark_status: 'absent',
          mark_note: '',
        }
      })
    return { data }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'conference_roster_store', '0190')
  }
})
