import type { H3Event } from 'h3'
import { listItems, type PortalScope } from './portal'

interface NamedPerson {
  id: string | number
  first_name?: string | null
  last_name?: string | null
  preferred_name?: string | null
}
interface NamedBranch {
  id: string | number
  name?: string | null
}

function personDisplay(row: NamedPerson): string {
  const preferred = String(row.preferred_name ?? '').trim()
  const full = [row.first_name, row.last_name]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
    .join(' ')
  return preferred || full || 'Unnamed person'
}

/** Resolve transfer person/branch UUIDs to real names for list, detail and CSV. */
export async function enrichTransferRows(
  event: H3Event,
  scope: PortalScope,
  rows: Array<Record<string, unknown>>,
): Promise<Array<Record<string, unknown>>> {
  if (rows.length === 0) return rows
  const personIds = [
    ...new Set(
      rows
        .map((row) => row.person)
        .filter((value): value is string => typeof value === 'string' && value !== ''),
    ),
  ]
  const branchIds = [
    ...new Set(
      rows
        .flatMap((row) => [row.from_branch, row.to_branch])
        .filter((value): value is string => typeof value === 'string' && value !== ''),
    ),
  ]
  const [people, branches] = await Promise.all([
    personIds.length > 0
      ? listItems<NamedPerson>(event, scope, 'people', {
          filter: { id: { _in: personIds } },
          fields: ['id', 'first_name', 'last_name', 'preferred_name'],
          limit: personIds.length,
        }).catch(() => ({ data: [] as NamedPerson[] }))
      : Promise.resolve({ data: [] as NamedPerson[] }),
    branchIds.length > 0
      ? listItems<NamedBranch>(event, scope, 'branches', {
          filter: { id: { _in: branchIds } },
          fields: ['id', 'name'],
          limit: branchIds.length,
        }).catch(() => ({ data: [] as NamedBranch[] }))
      : Promise.resolve({ data: [] as NamedBranch[] }),
  ])
  const personNames = new Map(
    (people.data ?? []).map((row) => [String(row.id), personDisplay(row)]),
  )
  const branchNames = new Map(
    (branches.data ?? []).map((row) => [String(row.id), String(row.name ?? '').trim()]),
  )
  return rows.map((row) => {
    const personId = row.person ? String(row.person) : ''
    const fromId = row.from_branch ? String(row.from_branch) : ''
    const toId = row.to_branch ? String(row.to_branch) : ''
    const fromName = fromId ? (branchNames.get(fromId) ?? fromId) : ''
    const toName = toId ? (branchNames.get(toId) ?? toId) : ''
    const other = String(row.other_branch ?? '').trim()
    return {
      ...row,
      person_name: personId ? (personNames.get(personId) ?? personId) : null,
      from_branch_name: fromName || null,
      to_branch_name: toName || null,
      to_display: toName || other || '',
    }
  })
}

/** Replace known person/branch UUID tokens in audit detail with display names. */
export function humaniseTransferDetail(
  detail: unknown,
  rows: Array<Record<string, unknown>>,
): string | null {
  const raw = detail === null || detail === undefined ? '' : String(detail)
  if (!raw) return null
  let out = raw
  for (const row of rows) {
    if (row.person && row.person_name) {
      out = out.split(String(row.person)).join(String(row.person_name))
    }
    if (row.from_branch && row.from_branch_name) {
      out = out.split(String(row.from_branch)).join(String(row.from_branch_name))
    }
    if (row.to_branch && row.to_branch_name) {
      out = out.split(String(row.to_branch)).join(String(row.to_branch_name))
    }
  }
  return out
}
