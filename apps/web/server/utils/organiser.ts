import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { directusAdminToken } from './directus-admin'
import { requireSession, type PortalSessionData } from './session'
import { isCollaboratorArea, type CollaboratorArea } from './event-access'

/**
 * Organiser access (Dec 2026).
 *
 * Event collaborators (event_collaborators) are people, not staff roles —
 * an organiser with an existing member account (staff_role = none + person
 * link) could never pass the staff scope gates. These helpers resolve the
 * signed-in account's person (session personId, Directus person and
 * member_person links) to its collaborator rows and expose only the events
 * and areas granted there. All reads/writes run with the server token AFTER
 * the collaborator row and area have been verified.
 */

export const ORGANISER_AREA_LABELS: Record<CollaboratorArea, string> = {
  details: 'Programme details',
  schedule: 'Schedule & sessions',
  speakers: 'Speakers',
  resources: 'Resources',
  budget: 'Budget & expenses',
  registration: 'Registrations & check-in',
}

export interface OrganiserContext {
  session: PortalSessionData
  userId: string
  personIds: string[]
  /** All granted tabs per event (read access). */
  assignments: Map<string, CollaboratorArea[]>
  /** Subset of tabs that are view-only per event. */
  readOnly: Map<string, CollaboratorArea[]>
}

export async function organiserToken(event: H3Event): Promise<string> {
  const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
  if (serverToken) return serverToken
  return directusAdminToken(event)
}

export async function organiserFetch<T>(
  event: H3Event,
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'
    query?: Record<string, unknown>
    body?: Record<string, unknown>
  } = {},
): Promise<T> {
  return directusFetch<T>(event, path, {
    method: options.method,
    query: options.query,
    body: options.body,
    accessToken: await organiserToken(event),
  })
}

export async function loadOrganiserContext(event: H3Event): Promise<OrganiserContext> {
  const session = await requireSession(event)
  const userId = session.session.user.id
  const token = await organiserToken(event)
  const ids = new Set<string>()
  if (session.session.user.personId) ids.add(String(session.session.user.personId))
  try {
    const user = await directusFetch<{
      data: { person?: string | null; member_person?: string | null }
    }>(event, `/users/${userId}`, {
      accessToken: token,
      query: { fields: 'person,member_person' },
    })
    if (user.data?.person) ids.add(String(user.data.person))
    if (user.data?.member_person) ids.add(String(user.data.member_person))
  } catch {
    // Fall back to the ids carried by the session.
  }
  // Legacy rows created before the person-id fix used the Directus user id.
  ids.add(userId)

  const merged = new Map<string, Set<CollaboratorArea>>()
  const readOnlySets = new Map<string, Set<CollaboratorArea>>()
  if (ids.size > 0) {
    try {
      const rows = await directusFetch<{
        data: Array<{
          event?: string | null
          person?: string | null
          areas?: unknown
          read_only_areas?: unknown
        }>
      }>(event, '/items/event_collaborators', {
        accessToken: token,
        query: {
          filter: { person: { _in: [...ids] } },
          fields: 'event,person,areas,read_only_areas',
          limit: -1,
        },
      })
      for (const row of rows.data ?? []) {
        if (!row?.event) continue
        const key = String(row.event)
        const current = merged.get(key) ?? new Set<CollaboratorArea>()
        if (Array.isArray(row.areas)) {
          for (const area of row.areas) {
            if (isCollaboratorArea(area)) current.add(area)
          }
        }
        merged.set(key, current)
        const currentReadOnly = readOnlySets.get(key) ?? new Set<CollaboratorArea>()
        if (Array.isArray(row.read_only_areas)) {
          for (const area of row.read_only_areas) {
            if (isCollaboratorArea(area)) currentReadOnly.add(area)
          }
        }
        readOnlySets.set(key, currentReadOnly)
      }
    } catch {
      // No readable collaborator rows → no organiser access.
    }
  }
  const assignments = new Map<string, CollaboratorArea[]>()
  const readOnly = new Map<string, CollaboratorArea[]>()
  for (const [key, areas] of merged) {
    if (areas.size === 0) continue
    assignments.set(key, [...areas])
    const ro = [...(readOnlySets.get(key) ?? [])].filter((area) => areas.has(area))
    if (ro.length > 0) readOnly.set(key, ro)
  }
  return { session, userId, personIds: [...ids], assignments, readOnly }
}

export async function fetchBranchNames(event: H3Event): Promise<Map<string, string>> {
  const map = new Map<string, string>()
  try {
    const res = await organiserFetch<{ data: Array<{ id: string; name: string }> }>(
      event,
      '/items/branches',
      { query: { fields: 'id,name', limit: -1 } },
    )
    for (const row of res.data ?? []) map.set(String(row.id), row.name)
  } catch {
    // Branch labels fall back to null.
  }
  return map
}

export async function listOrganiserEvents(
  event: H3Event,
): Promise<Array<Record<string, unknown>>> {
  const context = await loadOrganiserContext(event)
  const eventIds = [...context.assignments.keys()]
  if (eventIds.length === 0) return []
  try {
    const res = await organiserFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/events',
      {
        query: {
          filter: { id: { _in: eventIds } },
          fields:
            'id,title,slug,summary,event_type,event_mode,start_at,end_at,location,address,status,branch,currency,fee_amount,registration_mode,registration_open,visibility',
          sort: 'start_at',
          limit: -1,
        },
      },
    )
    const branches = await fetchBranchNames(event)
    return (res.data ?? []).map((row) => ({
      ...row,
      id: String(row.id),
      areas: context.assignments.get(String(row.id)) ?? [],
      read_only_areas: context.readOnly.get(String(row.id)) ?? [],
      branch_name:
        typeof row.branch === 'string' && row.branch
          ? (branches.get(row.branch) ?? null)
          : null,
    }))
  } catch {
    return []
  }
}

export interface OrganiserEventAccess {
  context: OrganiserContext
  areas: CollaboratorArea[]
  readOnly: CollaboratorArea[]
  event: Record<string, unknown>
  branch: string | null
  zone: string | null
}

export async function getOrganiserEventAccess(
  event: H3Event,
  eventId: string,
): Promise<OrganiserEventAccess> {
  const context = await loadOrganiserContext(event)
  const areas = context.assignments.get(eventId) ?? []
  if (areas.length === 0) {
    throw createError({
      statusCode: 403,
      statusMessage: 'This account is not listed as an organiser on that programme',
      data: { code: 'not_organiser' },
    })
  }
  let row: Record<string, unknown>
  try {
    const res = await organiserFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/events/${eventId}`,
      {
        query: {
          fields:
            'id,title,slug,summary,description,event_type,event_mode,start_at,end_at,location,address,status,branch,currency,fee_amount,payments_enabled,is_residential,capacity,registration_open,registration_mode,visibility,updated_at',
        },
      },
    )
    row = res.data
  } catch {
    throw createError({
      statusCode: 404,
      statusMessage: 'That programme was not found',
      data: { code: 'not_found' },
    })
  }
  if (!row) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That programme was not found',
      data: { code: 'not_found' },
    })
  }
  const branch =
    typeof row.branch === 'string' && row.branch.length > 0 ? row.branch : null
  let zone: string | null = null
  if (branch) {
    try {
      const b = await organiserFetch<{ data: { zone?: string | null } }>(
        event,
        `/items/branches/${branch}`,
        { query: { fields: 'zone' } },
      )
      zone = b.data?.zone ? String(b.data.zone) : null
    } catch {
      zone = null
    }
  }
  return {
    context,
    areas,
    readOnly: context.readOnly.get(eventId) ?? [],
    event: { ...row, id: String(row.id) },
    branch,
    zone,
  }
}

export function requireOrganiserArea(
  areas: readonly string[],
  area: CollaboratorArea,
  readOnly: readonly string[] = [],
): void {
  if (!areas.includes(area)) {
    throw createError({
      statusCode: 403,
      statusMessage: `Your organiser access does not include ${ORGANISER_AREA_LABELS[area]} on this programme`,
      data: { code: 'organiser_area_forbidden', area },
    })
  }
  if (readOnly.includes(area)) {
    throw createError({
      statusCode: 403,
      statusMessage: `${ORGANISER_AREA_LABELS[area]} access is read-only on this programme`,
      data: { code: 'organiser_area_read_only', area },
    })
  }
}
