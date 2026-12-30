import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { can, listItems, type PortalScope } from './portal'

/**
 * Event collaborators (AFC-880): per-event delegation with per-area grants.
 *
 * A scoped write passes when the caller's role grant passes (unchanged) OR
 * the caller is a collaborator on that event whose areas include the
 * write's area. Reads are unchanged. Areas: details, schedule, speakers,
 * resources, budget, registration, announcements and drive (Event Drive
 * planning files). Tasks are deliberately not an area: tasks attach to
 * branches/people, not events, so a per-event task grant would be
 * unenforceable decoration.
 *
 * Fail-closed throughout: no session user, no row, or a denied read of
 * the register all mean "not a collaborator" and the route falls back to
 * its role gate (which then refuses with its own 403).
 */
/** Same write gate as recording event finance: finance update/create,
 *  programme owner (events update) or a writable budget collaborator. */
export async function requireFinanceEditor(
  event: H3Event,
  scope: PortalScope,
  eventId: string,
  message: string,
): Promise<void> {
  const grants = [
    can(scope, 'event_expenses', 'update'),
    can(scope, 'event_expenses', 'create'),
    can(scope, 'events', 'update'),
  ]
  const collaboratorOk = await collaboratorHasArea(event, scope, eventId, 'budget')
  if (grants.some(Boolean) || collaboratorOk) return
  throw createError({
    statusCode: 403,
    statusMessage: message,
    data: { code: 'forbidden' },
  })
}

export async function requireBudgetEditor(
  event: H3Event,
  scope: PortalScope,
  eventId: string,
  message: string,
): Promise<void> {
  const grants = [
    can(scope, 'events', 'update'),
    can(scope, 'event_budgets', 'create'),
    can(scope, 'event_budgets', 'update'),
  ]
  const collaboratorOk = await collaboratorHasArea(event, scope, eventId, 'budget')
  if (grants.some(Boolean) || collaboratorOk) return
  throw createError({
    statusCode: 403,
    statusMessage: message,
    data: { code: 'forbidden' },
  })
}

export async function requireActiveCategory(
  event: H3Event,
  scope: PortalScope,
  category: string,
  field: string,
  collection = 'expense_categories',
): Promise<void> {
  const kinds = await listItems<{ key: string; active: boolean }>(
    event,
    scope,
    collection,
    {
      filter: { key: { _eq: category } },
      fields: ['key', 'active'],
      limit: 1,
    },
  )
  const kind = kinds.data[0]
  if (!kind) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That category is not on record',
      data: {
        code: 'unknown_category',
        fields: { [field]: 'Pick a listed category' },
      },
    })
  }
  if (!kind.active) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That category is retired',
      data: {
        code: 'category_inactive',
        fields: { [field]: 'Pick an active category' },
      },
    })
  }
}

export const COLLABORATOR_AREAS = [
  'details',
  'schedule',
  'speakers',
  'resources',
  'budget',
  'registration',
  'announcements',
  'drive',
] as const

export type CollaboratorArea = (typeof COLLABORATOR_AREAS)[number]

/**
 * Private events (0183): when is_private is true, only the selected staff
 * roles (plus super_admin) may access the event. Fail-closed: a missing or
 * malformed role list means only super_admin. Non-private events are open
 * to the normal role/scope gates.
 */
export function canAccessPrivateEvent(
  role: string,
  row: { is_private?: unknown; private_roles?: unknown },
): boolean {
  if (row?.is_private !== true) return true
  if (role === 'super_admin') return true
  const allowed = Array.isArray(row.private_roles)
    ? row.private_roles.map((entry) => String(entry))
    : []
  return allowed.includes(role)
}

export function isCollaboratorArea(value: unknown): value is CollaboratorArea {
  return (
    typeof value === 'string' && (COLLABORATOR_AREAS as readonly string[]).includes(value)
  )
}

/** Body keys that belong to a section area on PATCH /api/events/:id. */
const SECTION_KEY_AREAS: Record<string, CollaboratorArea> = {
  speakers: 'speakers',
  speakers_visibility: 'speakers',
  resources: 'resources',
  resources_visibility: 'resources',
  schedule: 'schedule',
  schedule_visibility: 'schedule',
  registration_visibility: 'registration',
}

/**
 * Areas a PATCH body requires. Unknown keys are details: a collaborator
 * who can only touch sections must not rename the programme.
 */
export function areasForEventPatch(body: Record<string, unknown>): CollaboratorArea[] {
  const needed = new Set<CollaboratorArea>()
  for (const key of Object.keys(body)) {
    needed.add(SECTION_KEY_AREAS[key] ?? 'details')
  }
  return [...needed]
}

export interface CollaboratorAccess {
  /** Tabs the organiser can open (read access). */
  areas: string[]
  /** Subset of areas that are view-only. */
  readOnly: string[]
}

function collaboratorIdentityIds(scope: PortalScope): string[] {
  const ids = new Set<string>()
  const personId: unknown = scope.session.user.personId
  if (typeof personId === 'string' && personId !== '') ids.add(personId)
  const userId: unknown = scope.session.user.id
  if (typeof userId === 'string' && userId !== '') ids.add(userId)
  return [...ids]
}

/** Areas + read-only subset the session user holds on one event. */
export async function collaboratorAccess(
  event: H3Event,
  scope: PortalScope,
  eventId: string,
): Promise<CollaboratorAccess> {
  const ids = collaboratorIdentityIds(scope)
  if (ids.length === 0) return { areas: [], readOnly: [] }
  try {
    // event_collaborators.person stores the PEOPLE id (Organisers picker),
    // while older code compared it to the Directus user id — which meant
    // real organisers never matched. Match both and read with the server
    // token (the collaborator row is the authority; its row-level policy
    // is branch-scoped and hides area-wide events from branch staff).
    const token = String(useRuntimeConfig(event).directusServerToken ?? '') || scope.token
    const rows = await directusFetch<{
      data: Array<{ areas: unknown; read_only_areas?: unknown }>
    }>(event, '/items/event_collaborators', {
      accessToken: token,
      query: {
        filter: { event: { _eq: eventId }, person: { _in: ids } },
        fields: 'areas,read_only_areas',
        limit: 10,
      },
    })
    const merged = new Set<string>()
    const readOnly = new Set<string>()
    for (const row of rows.data ?? []) {
      if (Array.isArray(row.areas)) {
        for (const area of row.areas) {
          if (typeof area === 'string') merged.add(area)
        }
      }
      if (Array.isArray(row.read_only_areas)) {
        for (const area of row.read_only_areas) {
          if (typeof area === 'string') readOnly.add(area)
        }
      }
    }
    return {
      areas: [...merged],
      readOnly: [...readOnly].filter((area) => merged.has(area)),
    }
  } catch {
    return { areas: [], readOnly: [] }
  }
}

/** Collaborator areas the session user holds on one event (empty = none). */
export async function collaboratorAreas(
  event: H3Event,
  scope: PortalScope,
  eventId: string,
): Promise<string[]> {
  if (collaboratorIdentityIds(scope).length === 0) return []
  const access = await collaboratorAccess(event, scope, eventId)
  return access.areas
}

/**
 * Whether the session user is a collaborator holding a WRITABLE area on an
 * event (read-only areas return false for write checks). Fail-closed.
 */
export async function collaboratorHasArea(
  event: H3Event,
  scope: PortalScope,
  eventId: string,
  area: CollaboratorArea,
): Promise<boolean> {
  const access = await collaboratorAccess(event, scope, eventId)
  return access.areas.includes(area) && !access.readOnly.includes(area)
}

/**
 * Require one collaborator area WITABLE on an event, unless the caller's
 * role already grants the fallback action. Read-only collaborators are
 * refused with organiser_area_read_only.
 *
 * The collaborator row is checked before any caller-scoped event read:
 * member-only organisers have no staff role and can fail a role-scoped
 * Directus events read, which previously made their granted area
 * unreachable. The collaborator lookup itself is read with the server token
 * after the session identifiers are resolved and still fails closed.
 */
export async function requireEventArea(
  event: H3Event,
  scope: PortalScope,
  eventId: string,
  area: CollaboratorArea,
  fallback: { collection: string; action: 'create' | 'read' | 'update' | 'delete' },
): Promise<void> {
  if (can(scope, fallback.collection, fallback.action)) return
  const access = await collaboratorAccess(event, scope, eventId)
  if (!access.areas.includes(area)) {
    throw createError({
      statusCode: 403,
      statusMessage: `Your role cannot change ${area} on this event`,
      data: { code: 'forbidden', area },
    })
  }
  if (access.readOnly.includes(area)) {
    throw createError({
      statusCode: 403,
      statusMessage: `Your organiser access to ${area} on this event is read-only`,
      data: { code: 'organiser_area_read_only', area },
    })
  }
}
