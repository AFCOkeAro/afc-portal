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
  announcements: 'Announcements',
  drive: 'Event Drive',
}

export interface YouthOfficerScope {
  branchIds: string[]
  includeUnassigned: boolean
  label: string
  levels: string[]
}

export interface OrganiserContext {
  session: PortalSessionData
  userId: string
  personIds: string[]
  /** All granted tabs per event (read access). */
  assignments: Map<string, CollaboratorArea[]>
  /** Subset of tabs that are view-only per event. */
  readOnly: Map<string, CollaboratorArea[]>
  /** Branch/zone/area scope for events visible through active youth office. */
  youthScopes: Map<string, YouthOfficerScope>
  /** Events whose access comes only from youth office (not a collaborator). */
  youthOnlyEvents: Set<string>
}

interface OfficerRow {
  scope_level?: string | null
  area?: string | null
  zone?: string | null
  branch?: string | null
  is_zone_officer?: boolean | null
  role?: string | null
}
interface BranchScopeRow {
  id: string
  zone?: string | null
  area?: string | null
}

async function loadYouthOfficerScopes(
  event: H3Event,
  token: string,
  personIds: string[],
): Promise<{
  scopes: Map<string, YouthOfficerScope>
  branches: Map<string, BranchScopeRow>
}> {
  const scopes = new Map<string, YouthOfficerScope>()
  const branches = new Map<string, BranchScopeRow>()
  if (personIds.length === 0) return { scopes, branches }
  try {
    const [officersRes, branchesRes] = await Promise.all([
      directusFetch<{ data: OfficerRow[] }>(event, '/items/youth_officers', {
        accessToken: token,
        query: {
          filter: {
            person: { _in: personIds },
            status: { _neq: 'inactive' },
          },
          fields: 'scope_level,area,zone,branch,is_zone_officer,role',
          limit: -1,
        },
      }),
      directusFetch<{ data: BranchScopeRow[] }>(event, '/items/branches', {
        accessToken: token,
        query: { fields: 'id,zone,area', limit: -1 },
      }),
    ])
    const officers = officersRes.data ?? []
    if (officers.length === 0) return { scopes, branches }
    const branchRows = branchesRes.data ?? []
    for (const branch of branchRows) branches.set(String(branch.id), branch)
    const branchIds = new Set<string>()
    let includeUnassigned = false
    const levels = new Set<string>()
    for (const officer of officers) {
      const level = String(officer.scope_level ?? '')
      if (level) levels.add(level)
      if (level === 'branch' && officer.branch) {
        branchIds.add(String(officer.branch))
        if (officer.is_zone_officer && officer.zone) {
          levels.add('zone')
          for (const branch of branchRows) {
            if (String(branch.zone ?? '') === String(officer.zone)) {
              branchIds.add(String(branch.id))
            }
          }
        }
      } else if (level === 'zone' && officer.zone) {
        for (const branch of branchRows) {
          if (String(branch.zone ?? '') === String(officer.zone)) {
            branchIds.add(String(branch.id))
          }
        }
      } else if (level === 'area' && officer.area) {
        includeUnassigned = true
        for (const branch of branchRows) {
          if (String(branch.area ?? '') === String(officer.area)) {
            branchIds.add(String(branch.id))
          }
        }
      }
    }
    if (branchIds.size === 0 && !includeUnassigned) return { scopes, branches }
    const levelLabel = levels.has('area')
      ? 'Area youth officer'
      : levels.has('zone')
        ? 'Zone youth officer'
        : 'Branch youth officer'
    const scope: YouthOfficerScope = {
      branchIds: [...branchIds],
      includeUnassigned,
      label: levelLabel,
      levels: [...levels],
    }
    // The same scope applies to every event the officer can see; keyed per
    // event after the matching events are loaded below.
    scopes.set('__scope__', scope)
    return { scopes, branches }
  } catch {
    return { scopes, branches }
  }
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
  const collaboratorEvents = new Set(assignments.keys())
  const youthScopes = new Map<string, YouthOfficerScope>()
  const youthOnlyEvents = new Set<string>()
  const officerScopeData = await loadYouthOfficerScopes(event, token, [...ids])
  const baseScope = officerScopeData.scopes.get('__scope__')
  if (baseScope && (baseScope.branchIds.length > 0 || baseScope.includeUnassigned)) {
    try {
      const filter = baseScope.includeUnassigned
        ? {
            _or: [{ branch: { _in: baseScope.branchIds } }, { branch: { _null: true } }],
          }
        : { branch: { _in: baseScope.branchIds } }
      const eventsRes = await directusFetch<{
        data: Array<{ id: string; branch?: string | null }>
      }>(event, '/items/events', {
        accessToken: token,
        query: { filter, fields: 'id,branch', limit: -1 },
      })
      const officerAreas: CollaboratorArea[] = [
        'details',
        'schedule',
        'speakers',
        'resources',
        'registration',
      ]
      for (const row of eventsRes.data ?? []) {
        const eventId = String(row.id)
        youthScopes.set(eventId, baseScope)
        if (collaboratorEvents.has(eventId)) continue
        youthOnlyEvents.add(eventId)
        const current = merged.get(eventId) ?? new Set<CollaboratorArea>()
        for (const area of officerAreas) {
          if (!current.has(area)) {
            current.add(area)
            const ro = readOnlySets.get(eventId) ?? new Set<CollaboratorArea>()
            ro.add(area)
            readOnlySets.set(eventId, ro)
          }
        }
        merged.set(eventId, current)
      }
      for (const [key, areas] of merged) {
        if (areas.size === 0) continue
        assignments.set(key, [...areas])
        const ro = [...(readOnlySets.get(key) ?? [])].filter((area) => areas.has(area))
        if (ro.length > 0) readOnly.set(key, ro)
      }
    } catch {
      // Officer scope expansion is best-effort; collaborators still work.
    }
  }
  return {
    session,
    userId,
    personIds: [...ids],
    assignments,
    readOnly,
    youthScopes,
    youthOnlyEvents,
  }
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
      access_via: context.youthOnlyEvents.has(String(row.id))
        ? 'youth_officer'
        : 'organiser',
      officer_scope: context.youthOnlyEvents.has(String(row.id))
        ? (context.youthScopes.get(String(row.id))?.label ?? null)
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
  /** Present when access is read-only through active youth office. */
  youthScope: YouthOfficerScope | null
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
    youthScope: context.youthOnlyEvents.has(eventId)
      ? (context.youthScopes.get(eventId) ?? null)
      : null,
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
