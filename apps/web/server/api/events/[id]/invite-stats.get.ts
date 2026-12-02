import { directusFetch } from '../../../utils/directus'
import {
  getPortalScope,
  mergeFilters,
  scopeFilter,
  throwStoreUnavailable,
} from '../../../utils/portal'
import { inviteCapabilities, requireInviteCap } from '../../../utils/event-invites'

interface AggregateRow {
  channel_choice?: string | null
  count?: number | string | { id?: number | string; '*'?: number | string } | null
}

function readCount(value: AggregateRow['count']): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value)))
    return Number(value)
  if (value && typeof value === 'object') {
    const nested = value.id ?? value['*']
    if (typeof nested === 'number' && Number.isFinite(nested)) return nested
    if (typeof nested === 'string' && Number.isFinite(Number(nested)))
      return Number(nested)
  }
  return 0
}

/**
 * GET /api/events/:id/invite-stats — the overview reach panel (2026-12-02).
 *
 * Invitations are grouped by channel server-side so the panel counts every
 * scoped row, not just the first page. Flyer generations come from the
 * append-only register (0085). Both reads use the caller's token, so the
 * branch/zone scope applies exactly as it does on the invitation list.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const caps = inviteCapabilities(scope.role)
  requireInviteCap(caps, 'read', 'read event invitations')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })

  const inviteFilter = mergeFilters({ event: { _eq: id } }, scopeFilter(scope))
  try {
    const grouped = await directusFetch<{ data: AggregateRow[] }>(
      event,
      '/items/event_invites',
      {
        accessToken: scope.token,
        query: {
          aggregate: { count: '*' },
          groupBy: ['channel_choice'],
          filter: inviteFilter,
        },
      },
    )
    const flyers = await directusFetch<{ data: AggregateRow[] }>(
      event,
      '/items/event_flyer_generations',
      {
        accessToken: scope.token,
        query: {
          aggregate: { count: '*' },
          filter: { event: { _eq: id } },
        },
      },
    )

    let total = 0
    let whatsapp = 0
    let sms = 0
    let auto = 0
    for (const row of grouped.data ?? []) {
      const count = readCount(row.count)
      const channel = String(row.channel_choice ?? 'auto')
      total += count
      if (channel === 'whatsapp') whatsapp += count
      else if (channel === 'sms') sms += count
      else auto += count
    }
    const flyersGenerated = (flyers.data ?? []).reduce(
      (sum: number, row: AggregateRow) => sum + readCount(row.count),
      0,
    )
    return { data: { total, whatsapp, sms, auto, flyers: flyersGenerated } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'invite_store', '0085')
  }
})
