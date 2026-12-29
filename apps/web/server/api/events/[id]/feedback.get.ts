import { directusFetch } from '../../../utils/directus'
import {
  findScopedItem,
  getPortalScope,
  listItems,
  mergeFilters,
  requireCan,
  scopeFilter,
  throwStoreUnavailable,
} from '../../../utils/portal'

const FIELDS = [
  'id',
  'event',
  'branch',
  'zone',
  'name',
  'message',
  'rating',
  'contact',
  'answers',
  'ticket_code',
  'registration',
  'source',
  'created_at',
]

/**
 * GET /api/events/:id/feedback — scoped staff list of fan submissions
 * (AFC-828 phase 2), newest first. The public never lists feedback.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_feedback', 'read')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  try {
    await findScopedItem(event, scope, 'events', id, { fields: ['id'] })
    const result = await listItems<Record<string, unknown>>(
      event,
      scope,
      'event_feedback',
      {
        filter: mergeFilters({ event: { _eq: id } }, scopeFilter(scope)),
        fields: FIELDS,
        sort: '-created_at',
        page: 1,
        limit: -1,
      },
    )
    const serverToken = String(useRuntimeConfig(event).directusServerToken ?? '')
    const branchIds = [
      ...new Set(
        result.data
          .map((row) => row.branch)
          .filter(
            (value): value is string => typeof value === 'string' && value.length > 0,
          ),
      ),
    ]
    const branchInfo = new Map<string, { name: string; zone: string | null }>()
    if (branchIds.length > 0) {
      const branches = await directusFetch<{
        data: Array<{ id: string; name: string; zone: string | null }>
      }>(event, '/items/branches', {
        accessToken: serverToken,
        query: { filter: { id: { _in: branchIds } }, fields: 'id,name,zone', limit: -1 },
      }).catch(() => ({ data: [] }))
      for (const row of branches.data ?? []) {
        branchInfo.set(String(row.id), {
          name: String(row.name ?? ''),
          zone: row.zone ? String(row.zone) : null,
        })
      }
    }
    const zoneIds = [
      ...new Set(
        [
          ...result.data.map((row) => row.zone),
          ...[...branchInfo.values()].map((info) => info.zone),
        ].filter(
          (value): value is string => typeof value === 'string' && value.length > 0,
        ),
      ),
    ]
    const zoneNames = new Map<string, string>()
    if (zoneIds.length > 0) {
      const zones = await directusFetch<{
        data: Array<{ id: string; name: string }>
      }>(event, '/items/zones', {
        accessToken: serverToken,
        query: { filter: { id: { _in: zoneIds } }, fields: 'id,name', limit: -1 },
      }).catch(() => ({ data: [] }))
      for (const row of zones.data ?? [])
        zoneNames.set(String(row.id), String(row.name ?? ''))
    }
    return {
      data: result.data.map((row) => {
        const branchId = row.branch ? String(row.branch) : null
        const info = branchId ? branchInfo.get(branchId) : undefined
        const zoneId = row.zone ? String(row.zone) : (info?.zone ?? null)
        return {
          ...row,
          id: String(row.id),
          branch: branchId,
          branch_name: info?.name ?? null,
          zone: zoneId,
          zone_name: zoneId ? (zoneNames.get(zoneId) ?? null) : null,
        }
      }),
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'feedback_store', '0056')
  }
})
