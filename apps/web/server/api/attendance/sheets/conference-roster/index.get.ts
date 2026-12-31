import {
  assertWeeklyViewAccess,
  resolveWeeklyAccess,
  weeklyFetch,
} from '../../../../utils/attendance-weekly'
import { throwStoreUnavailable } from '../../../../utils/portal'
import { fetchTransferredOutIds } from '../../../../utils/worker-availability'

interface BranchLite {
  id: string
  name: string
}
interface CentreRow {
  branch: string | null
  name: string
  status?: string
}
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
function isConferenceWorker(row: PersonLite): boolean {
  return rolesOf(row).some((role) => /teacher|minister|pastor|avs/i.test(role))
}
function nameOf(row: PersonLite): string {
  const preferred = String(row.preferred_name ?? '').trim()
  const first = String(row.first_name ?? '').trim()
  const last = String(row.last_name ?? '').trim()
  return preferred || [first, last].filter(Boolean).join(' ').trim() || 'Unnamed worker'
}
const norm = (v: unknown): string =>
  String(v ?? '')
    .trim()
    .toLowerCase()

/**
 * GET /api/attendance/sheets/conference-roster?branch=&date=
 * Person-level Conference roster for a conference centre anchor branch:
 * teachers, ministers, pastors and AVS workers from all branches connected
 * to that centre (same conference-centre name), plus any saved guests.
 */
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
  if (!branch || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A branch and date (YYYY-MM-DD) are required',
      data: { code: 'validation_error' },
    })
  }
  await assertWeeklyViewAccess(event, access, branch)
  const token = access.token
  try {
    const [branchRow, centres] = await Promise.all([
      weeklyFetch<{ data: BranchLite }>(event, token, `/items/branches/${branch}`, {
        query: { fields: 'id,name' },
      }),
      weeklyFetch<{ data: CentreRow[] }>(event, token, '/items/conference_centres', {
        query: {
          filter: { status: { _eq: 'active' } },
          fields: 'branch,name,status',
          limit: -1,
        },
      }),
    ])
    const branchName = branchRow.data?.name ?? ''
    const anchor = centres.data.find(
      (c) => String(c.branch ?? '') === branch && norm(c.name) === norm(branchName),
    )
    if (!anchor) {
      return {
        data: {
          branch,
          centre_name: null,
          is_conference_centre: false,
          connected_branches: [],
          sheet_id: null,
          people: [],
        },
      }
    }
    const centreName = String(anchor.name ?? branchName).trim()
    const connectedIds = [
      ...new Set(
        centres.data
          .filter((c) => c.branch && norm(c.name) === norm(centreName))
          .map((c) => String(c.branch)),
      ),
    ]
    const [peopleRes, branchRows, sheets] = await Promise.all([
      weeklyFetch<{ data: PersonLite[] }>(event, token, '/items/people', {
        query: {
          filter: { branch: { _in: connectedIds } },
          fields:
            'id,first_name,last_name,preferred_name,gender,branch,worker_roles,status',
          limit: -1,
        },
      }),
      weeklyFetch<{ data: BranchLite[] }>(event, token, '/items/branches', {
        query: { fields: 'id,name', limit: -1 },
      }),
      weeklyFetch<{ data: Array<{ id: string }> }>(
        event,
        token,
        '/items/attendance_sheets',
        {
          query: {
            filter: {
              _and: [
                { branch: { _eq: branch } },
                { service_date: { _eq: date } },
                { kind: { _eq: 'conference_centre' } },
              ],
            },
            fields: 'id',
            limit: 1,
          },
        },
      ),
    ])
    const branchNames = new Map(branchRows.data.map((b) => [String(b.id), b.name]))
    const branchCentre = new Map<string, string>()
    for (const c of centres.data) {
      if (c.branch && !branchCentre.has(String(c.branch))) {
        branchCentre.set(String(c.branch), String(c.name))
      }
    }
    const connectedSet = new Set(connectedIds)
    const peopleMap = new Map<string, PersonLite>()
    for (const row of peopleRes.data) {
      if (['archived', 'deceased', 'left'].includes(String(row.status ?? 'active')))
        continue
      if (!isConferenceWorker(row)) continue
      peopleMap.set(String(row.id), row)
    }
    const transferredOut = await fetchTransferredOutIds(event, [...peopleMap.values()])
    const sheetId = sheets.data[0] ? String(sheets.data[0].id) : null
    interface MarkRow {
      person: string
      status: string
      note: string | null
      guest_centre: string | null
    }
    let marks: MarkRow[] = []
    if (sheetId) {
      const markRes = await weeklyFetch<{ data: MarkRow[] }>(
        event,
        token,
        '/items/conference_roster_marks',
        {
          query: {
            filter: { sheet: { _eq: sheetId } },
            fields: 'person,status,note,guest_centre',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] as MarkRow[] }))
      marks = markRes.data
    }
    const missingGuestIds = [
      ...new Set(
        marks.map((m) => String(m.person)).filter((id) => id && !peopleMap.has(id)),
      ),
    ]
    if (missingGuestIds.length > 0) {
      const guests = await weeklyFetch<{ data: PersonLite[] }>(
        event,
        token,
        '/items/people',
        {
          query: {
            filter: { id: { _in: missingGuestIds } },
            fields:
              'id,first_name,last_name,preferred_name,gender,branch,worker_roles,status',
            limit: -1,
          },
        },
      ).catch(() => ({ data: [] as PersonLite[] }))
      for (const row of guests.data) peopleMap.set(String(row.id), row)
    }
    const markByPerson = new Map(marks.map((m) => [String(m.person), m]))
    const makeRow = (person: PersonLite) => {
      const personId = String(person.id)
      const branchId = person.branch ? String(person.branch) : null
      const mark = markByPerson.get(personId)
      const isGuest = branchId ? !connectedSet.has(branchId) : true
      const unavailableReason =
        person.status === 'disciplined'
          ? 'disciplined'
          : transferredOut.has(personId)
            ? 'transferred'
            : null
      return {
        id: personId,
        person: personId,
        name: nameOf(person),
        gender: person.gender ?? null,
        branch: branchId,
        branch_name: branchId ? (branchNames.get(branchId) ?? null) : null,
        worker_roles: rolesOf(person),
        person_status: person.status ?? 'active',
        disciplined: unavailableReason === 'disciplined',
        transferred: unavailableReason === 'transferred',
        unavailable_reason: unavailableReason,
        is_guest: isGuest,
        guest_centre:
          mark?.guest_centre ??
          (isGuest && branchId ? (branchCentre.get(branchId) ?? null) : null),
        mark_status: unavailableReason ? 'absent' : (mark?.status ?? 'absent'),
        mark_note: mark?.note ?? '',
      }
    }
    // peopleMap holds connected-branch workers plus any marked guest persons.
    // Keep connected workers without marks (default absent) and marked guests.
    const rows = [...peopleMap.values()]
      .filter((p) => !transferredOut.has(String(p.id)))
      .filter(
        (p) => connectedSet.has(String(p.branch ?? '')) || markByPerson.has(String(p.id)),
      )
      .map(makeRow)
    rows.sort((a, b) => {
      if (a.is_guest !== b.is_guest) return a.is_guest ? 1 : -1
      const aUnavailable = a.unavailable_reason ? 1 : 0
      const bUnavailable = b.unavailable_reason ? 1 : 0
      if (aUnavailable !== bUnavailable) return aUnavailable - bUnavailable
      return a.name.localeCompare(b.name)
    })
    return {
      data: {
        branch,
        centre_name: centreName,
        is_conference_centre: true,
        connected_branches: connectedIds.map((id) => ({
          id,
          name: branchNames.get(id) ?? id,
        })),
        sheet_id: sheetId,
        people: rows,
      },
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'conference_roster_store', '0190')
  }
})
