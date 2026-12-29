import type { H3Event } from 'h3'
import { directusAdminToken } from './directus-admin'
import { directusFetch } from './directus'

/**
 * Additional household links (0181).
 *
 * people.household remains the PRIMARY household link. household_links adds
 * an extra link (child/relative) for someone who is head/spouse in their own
 * household — e.g. a married son who is still a child in his parents'
 * household. The routes enforce the rule; this helper reads/writes the
 * junction with the server token after the route has already verified the
 * caller's scope and permissions.
 */

export interface HouseholdLinkRecord {
  id: string
  person: string
  household: string
  role: 'child' | 'relative'
  status: 'active' | 'inactive'
}

async function linksToken(event: H3Event): Promise<string> {
  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (serverToken) return serverToken
  return directusAdminToken(event)
}

export async function listHouseholdLinks(
  event: H3Event,
  options: {
    householdIds?: string[]
    personIds?: string[]
    activeOnly?: boolean
  } = {},
): Promise<HouseholdLinkRecord[]> {
  const filters: Array<Record<string, unknown>> = []
  if (options.householdIds) {
    if (options.householdIds.length === 0) return []
    filters.push({ household: { _in: options.householdIds } })
  }
  if (options.personIds) {
    if (options.personIds.length === 0) return []
    filters.push({ person: { _in: options.personIds } })
  }
  if (options.activeOnly) filters.push({ status: { _eq: 'active' } })
  const filter =
    filters.length === 0
      ? undefined
      : filters.length === 1
        ? filters[0]
        : { _and: filters }
  try {
    const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/household_links',
      {
        accessToken: await linksToken(event),
        query: {
          ...(filter ? { filter } : {}),
          fields: 'id,person,household,role,status',
          limit: -1,
        },
      },
    )
    return (res.data ?? []).map((row) => ({
      id: String(row.id),
      person: String(row.person),
      household: String(row.household),
      role: row.role === 'relative' ? 'relative' : 'child',
      status: row.status === 'inactive' ? 'inactive' : 'active',
    }))
  } catch {
    return []
  }
}

export async function upsertHouseholdLink(
  event: H3Event,
  input: {
    person: string
    household: string
    role: 'child' | 'relative'
    createdBy?: string | null
  },
): Promise<HouseholdLinkRecord | null> {
  const token = await linksToken(event)
  const existing = await listHouseholdLinks(event, {
    householdIds: [input.household],
    personIds: [input.person],
  })
  if (existing[0]) {
    const res = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/household_links/${existing[0].id}`,
      {
        method: 'PATCH',
        accessToken: token,
        body: {
          role: input.role,
          status: 'active',
          updated_at: new Date().toISOString(),
        },
      },
    )
    return {
      id: String(res.data.id),
      person: String(res.data.person),
      household: String(res.data.household),
      role: res.data.role === 'relative' ? 'relative' : 'child',
      status: 'active',
    }
  }
  const res = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/household_links',
    {
      method: 'POST',
      accessToken: token,
      body: {
        person: input.person,
        household: input.household,
        role: input.role,
        status: 'active',
        created_by: input.createdBy ?? null,
      },
    },
  )
  return {
    id: String(res.data.id),
    person: String(res.data.person),
    household: String(res.data.household),
    role: res.data.role === 'relative' ? 'relative' : 'child',
    status: 'active',
  }
}

export async function deactivateHouseholdLink(
  event: H3Event,
  person: string,
  household: string,
): Promise<boolean> {
  const existing = await listHouseholdLinks(event, {
    householdIds: [household],
    personIds: [person],
  })
  if (!existing[0]) return false
  await directusFetch(event, `/items/household_links/${existing[0].id}`, {
    method: 'PATCH',
    accessToken: await linksToken(event),
    body: { status: 'inactive', updated_at: new Date().toISOString() },
  })
  return true
}
