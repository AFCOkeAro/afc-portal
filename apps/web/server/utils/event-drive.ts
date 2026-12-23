import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { automationToken } from './automation-rules'
import { canAccessPrivateEvent } from './event-access'
import { getOrganiserEventAccess, type OrganiserEventAccess } from './organiser'
import {
  can,
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  type PortalScope,
} from './portal'

/**
 * Event Drive (batch 61): per-event Google Drive folders for internal
 * planning files, separate from participant-facing event_resources.
 *
 * Access:
 * - Staff with events read/update and the event in their row scope (private
 *   event role check preserved) may view; events update may manage links.
 * - Event collaborators with the `drive` area may view; writable `drive` may
 *   manage links. Read-only drive access never manages links.
 */
export interface EventDriveLinkRow {
  id: string
  event: string
  label: string
  folder_id: string
  description: string | null
  sort_order: number
  active: boolean
  created_by: string | null
  created_at: string | null
  updated_at: string | null
}

export interface EventDriveAccess {
  source: 'staff' | 'organiser'
  can_view: true
  can_manage: boolean
  actor_id: string
  scope?: PortalScope
  organiser?: OrganiserEventAccess
}

export function mapEventDriveLink(row: Record<string, unknown>): EventDriveLinkRow {
  return {
    id: String(row.id),
    event: String(row.event ?? ''),
    label: String(row.label ?? ''),
    folder_id: String(row.folder_id ?? ''),
    description:
      row.description === null || row.description === undefined
        ? null
        : String(row.description),
    sort_order: Number(row.sort_order ?? 0),
    active: row.active !== false,
    created_by: row.created_by ? String(row.created_by) : null,
    created_at: row.created_at ? String(row.created_at) : null,
    updated_at: row.updated_at ? String(row.updated_at) : null,
  }
}

export async function listEventDriveLinks(
  event: H3Event,
  eventId: string,
): Promise<EventDriveLinkRow[]> {
  const token = await automationToken(event)
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/event_drive_links',
    {
      accessToken: token,
      query: {
        filter: { event: { _eq: eventId } },
        fields: '*',
        sort: 'sort_order,label',
        limit: -1,
      },
    },
  ).catch(() => ({ data: [] as Array<Record<string, unknown>> }))
  return (res.data ?? []).map(mapEventDriveLink)
}

export async function fetchEventDriveLink(
  event: H3Event,
  id: string,
): Promise<EventDriveLinkRow | null> {
  const token = await automationToken(event)
  const res = await directusFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/event_drive_links/${encodeURIComponent(id)}`,
    { accessToken: token, query: { fields: '*' } },
  ).catch(() => ({ data: null }))
  return res.data ? mapEventDriveLink(res.data) : null
}

export async function resolveEventDriveAccess(
  event: H3Event,
  eventId: string,
): Promise<EventDriveAccess> {
  try {
    const scope = await getPortalScope(event)
    if (can(scope, 'events', 'read') || can(scope, 'events', 'update')) {
      const row = await findScopedItem<{
        id: string
        is_private?: unknown
        private_roles?: unknown
      }>(event, scope, 'events', eventId, {
        fields: ['id', 'is_private', 'private_roles'],
        scope: eventScopeFilter(scope),
      })
      if (!canAccessPrivateEvent(scope.role, row)) {
        throw createError({
          statusCode: 403,
          statusMessage: 'You do not have access to this private event',
          data: { code: 'event_drive_forbidden' },
        })
      }
      return {
        source: 'staff',
        can_view: true,
        can_manage: can(scope, 'events', 'update'),
        actor_id: scope.session.user.id,
        scope,
      }
    }
  } catch {
    // Fall through to organiser collaborator access.
  }
  try {
    const access = await getOrganiserEventAccess(event, eventId)
    if (access.areas.includes('drive')) {
      return {
        source: 'organiser',
        can_view: true,
        can_manage: access.areas.includes('drive') && !access.readOnly.includes('drive'),
        actor_id: access.context.userId,
        organiser: access,
      }
    }
  } catch {
    // Fall through to the fail-closed 403 below.
  }
  throw createError({
    statusCode: 403,
    statusMessage: 'You do not have access to this event drive',
    data: { code: 'event_drive_forbidden' },
  })
}
