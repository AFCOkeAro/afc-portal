/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  listItems,
  requireCan,
  throwStoreUnavailable,
} from '../../../../utils/portal'
import { directusBaseUrl } from '../../../../utils/directus'

/**
 * GET /api/events/:id/allocations/attachment?file=<uuid> — stream the
 * evidence file linked from a fund allocation on this event (0171).
 * Same fail-closed shape as the expense receipt proxy: finance read,
 * event in scope, file must be linked from an allocation on this event.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_expenses', 'read')

  const id = getRouterParam(event, 'id')
  const file = String(getQuery(event).file ?? '')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  if (!file)
    throw createError({
      statusCode: 400,
      statusMessage: 'A file id is required',
      data: { code: 'validation_error', fields: { file: 'Pick an evidence file' } },
    })

  try {
    await findScopedItem<Record<string, unknown>>(event, scope, 'events', id, {
      fields: ['id', 'branch'],
      scope: eventScopeFilter(scope),
    })
    const linked = await listItems<{ id: string }>(
      event,
      scope,
      'event_fund_allocations',
      {
        filter: { event: { _eq: id }, attachment_id: { _eq: file } },
        fields: ['id'],
        limit: 1,
      },
    )
    if (linked.data.length === 0) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That evidence file is not on this event',
        data: { code: 'not_found' },
      })
    }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'allocation_store', '0170')
  }

  const config = useRuntimeConfig(event)
  const token = String(config.directusServerToken ?? '')
  if (!token) {
    throw createError({
      statusCode: 503,
      statusMessage: 'No Directus token is configured for evidence reads',
    })
  }
  const headers = { Authorization: `Bearer ${token}` }
  let meta: { data: { type?: string; filename_download?: string } }
  try {
    meta = await ($fetch as any)(`${directusBaseUrl(event)}/files/${file}`, {
      query: { fields: 'id,type,filename_download' },
      headers,
    })
  } catch {
    throw createError({
      statusCode: 404,
      statusMessage: 'That evidence file is not on this event',
      data: { code: 'not_found' },
    })
  }
  const mime = String(meta.data?.type ?? 'application/octet-stream')
  const name = String(meta.data?.filename_download ?? 'evidence')
  try {
    const bytes = await ($fetch as any)(`${directusBaseUrl(event)}/assets/${file}`, {
      headers,
      responseType: 'arrayBuffer',
    })
    setResponseHeaders(event, {
      'content-type': mime,
      'content-disposition': `inline; filename="${name.replace(/"/g, '')}"`,
      'cache-control': 'private, max-age=3600',
    })
    return Buffer.from(bytes)
  } catch (error) {
    throwStoreUnavailable(error, 'allocation evidence store', '0170')
    throw error
  }
})
