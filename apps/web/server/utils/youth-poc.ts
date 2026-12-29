import type { H3Event } from 'h3'
import { findScopedItem, listItems, type PortalScope } from './portal'

export interface PocPersonFields {
  name: string
  email: string | null
  phone: string | null
  branch: string | null
  zone: string | null
}

/**
 * Resolve a youth POC from the church database: name, email, phone, branch
 * and zone always come from the scoped person + branch rows, never from
 * hand-typed POC form values.
 */
export async function resolvePocPerson(
  event: H3Event,
  scope: PortalScope,
  personId: string,
): Promise<PocPersonFields> {
  const person = await findScopedItem<Record<string, unknown>>(
    event,
    scope,
    'people',
    personId,
    {
      fields: [
        'id',
        'first_name',
        'last_name',
        'preferred_name',
        'phone',
        'email',
        'branch',
      ],
    },
  )
  const first = typeof person.first_name === 'string' ? person.first_name.trim() : ''
  const last = typeof person.last_name === 'string' ? person.last_name.trim() : ''
  const preferred =
    typeof person.preferred_name === 'string' ? person.preferred_name.trim() : ''
  const email =
    typeof person.email === 'string' && person.email.trim().length > 0
      ? person.email.trim()
      : null
  const phone =
    typeof person.phone === 'string' && person.phone.trim().length > 0
      ? person.phone.trim()
      : null
  const branch =
    typeof person.branch === 'string' && person.branch.length > 0 ? person.branch : null
  let zone: string | null = null
  if (branch) {
    try {
      const branchRows = await listItems<{ id?: unknown; zone?: unknown }>(
        event,
        scope,
        'branches',
        { filter: { id: { _eq: branch } }, fields: ['id', 'zone'], limit: 1 },
      )
      const branchZone = branchRows.data[0]?.zone
      if (typeof branchZone === 'string' && branchZone.length > 0) zone = branchZone
    } catch {
      zone = null
    }
  }
  return {
    name: preferred || [first, last].filter(Boolean).join(' ').trim() || 'Unnamed',
    email,
    phone,
    branch,
    zone,
  }
}
