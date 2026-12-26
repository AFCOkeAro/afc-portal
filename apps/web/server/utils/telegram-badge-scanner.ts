import type { H3Event } from 'h3'
import { directusFetch } from './directus'
import { canAccessPrivateEvent } from './event-access'
import type { TelegramMiniAccess } from './telegram-mini-access'

export interface TelegramScannerEventRow {
  id: string
  title?: string | null
  branch?: string | null
  status?: string | null
  is_private?: unknown
  private_roles?: unknown
  is_residential?: boolean | null
}

/**
 * Authorize one event action from the Telegram badge scanner. Mirrors the
 * scanner check-in gate: writable registration collaborator for the event,
 * or the staff registration-update grant with private-event and branch scope
 * checks. Fail-closed.
 */
export async function requireTelegramScannerEvent(
  event: H3Event,
  token: string,
  access: TelegramMiniAccess,
  eventId: string,
): Promise<TelegramScannerEventRow> {
  const eventRow = await directusFetch<{ data: TelegramScannerEventRow | null }>(
    event,
    `/items/events/${eventId}`,
    {
      accessToken: token,
      query: {
        fields: 'id,title,branch,status,is_private,private_roles,is_residential',
      },
    },
  )
    .then((res) => res.data)
    .catch(() => null)
  if (!eventRow) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That event was not found',
      data: { code: 'event_not_found' },
    })
  }
  const organiserAssigned = access.organiserRegistrationEventIds.includes(eventId)
  if (!access.staffScanBadges && !organiserAssigned) {
    throw createError({
      statusCode: 403,
      statusMessage: 'You are not a registration organiser for this event',
      data: { code: 'organiser_area_forbidden' },
    })
  }
  if (!organiserAssigned) {
    if (!access.roles.some((role) => canAccessPrivateEvent(role, eventRow))) {
      throw createError({
        statusCode: 403,
        statusMessage: 'This private event is restricted to selected roles',
        data: { code: 'event_private_forbidden' },
      })
    }
    const branchId = eventRow.branch ? String(eventRow.branch) : null
    if (
      !access.allBranches &&
      branchId !== null &&
      !access.scope.branchIds.includes(branchId)
    ) {
      throw createError({
        statusCode: 403,
        statusMessage: 'That event is outside your branch scope',
        data: { code: 'branch_out_of_scope' },
      })
    }
  }
  if (!['published', 'closed'].includes(String(eventRow.status ?? ''))) {
    throw createError({
      statusCode: 409,
      statusMessage: 'Badge operations are only available for published or closed events',
      data: { code: 'event_not_open' },
    })
  }
  return eventRow
}
