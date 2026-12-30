/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  getOrganiserEventAccess,
  organiserFetch,
  organiserToken,
  requireOrganiserArea,
} from '../../../../../utils/organiser'
import { directusBaseUrl } from '../../../../../utils/directus'
import { throwStoreUnavailable } from '../../../../../utils/portal'

async function hasOrganiserReceipt(
  event: Parameters<typeof getOrganiserEventAccess>[0],
  id: string,
  file: string,
): Promise<boolean> {
  const filters = { event: { _eq: id }, receipt: { _eq: file } }
  const [expenses, income] = await Promise.all([
    organiserFetch<{ data: Array<{ id: string }> }>(event, '/items/event_expenses', {
      query: { filter: filters, fields: 'id', limit: 1 },
    }).catch(() => ({ data: [] })),
    organiserFetch<{ data: Array<{ id: string }> }>(event, '/items/event_income', {
      query: { filter: filters, fields: 'id', limit: 1 },
    }).catch(() => ({ data: [] })),
  ])
  return expenses.data.length > 0 || income.data.length > 0
}

/**
 * GET /api/organiser/events/:id/expenses/receipt?file=<uuid> — stream a
 * receipt linked to an expense or income on this event for an organiser with
 * budget access (read-only budget included). Fails closed 404 unless the file
 * is actually attached on this event.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  const file = String(getQuery(event).file ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  if (!file) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A file id is required',
      data: { code: 'validation_error', fields: { file: 'Pick a receipt' } },
    })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'budget')

  const linked = await hasOrganiserReceipt(event, id, file)
  if (!linked) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That receipt is not on this event',
      data: { code: 'not_found' },
    })
  }

  const token = await organiserToken(event)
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
      statusMessage: 'That receipt is not on this event',
      data: { code: 'not_found' },
    })
  }
  const mime = String(meta.data?.type ?? 'application/octet-stream')
  const name = String(meta.data?.filename_download ?? 'receipt')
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
    throwStoreUnavailable(error, 'expense receipt store', '0044')
    throw error
  }
})
