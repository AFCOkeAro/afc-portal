import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'

interface PersonBranch {
  id?: unknown
  branch?: unknown
}

interface TransferRow {
  person?: string | null
  status?: string | null
  from_branch?: string | null
  to_branch?: string | null
  other_branch?: string | null
}

async function attendanceServerToken(event: H3Event): Promise<string> {
  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (serverToken) return serverToken
  return directusAdminToken(event)
}

/**
 * People with an approved/completed outbound transfer away from their current
 * home branch (or an outside-area destination with no destination branch).
 * People keep their old branch until a transfer is completed, so attendance
 * and roster loaders must consult this explicitly.
 */
export async function fetchTransferredOutIds(
  event: H3Event,
  people: PersonBranch[],
): Promise<Set<string>> {
  const ids = people.map((row) => String(row.id ?? '')).filter((id) => id.length > 0)
  if (ids.length === 0) return new Set()
  const transferRows = await directusFetch<{ data: TransferRow[] }>(
    event,
    '/items/transfers',
    {
      accessToken: await attendanceServerToken(event),
      query: {
        filter: {
          _and: [
            { person: { _in: ids } },
            { status: { _in: ['approved', 'completed'] } },
          ],
        },
        fields: 'person,status,from_branch,to_branch,other_branch',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as TransferRow[] }))
  const byId = new Map(people.map((row) => [String(row.id ?? ''), row]))
  const transferred = new Set<string>()
  for (const row of transferRows.data ?? []) {
    const person = String(row.person ?? '')
    const from = String(row.from_branch ?? '')
    const to = row.to_branch ? String(row.to_branch) : ''
    const outside = String(row.other_branch ?? '').trim()
    if (!person || !from) continue
    const current = byId.get(person)
    if (!current || String(current.branch ?? '') !== from) continue
    if ((to && to !== from) || (!to && outside !== '')) transferred.add(person)
  }
  return transferred
}
