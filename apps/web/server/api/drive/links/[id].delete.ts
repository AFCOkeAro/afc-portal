import { directusFetch } from '../../../utils/directus'
import { automationToken } from '../../../utils/automation-rules'
import { requireArea } from '../../../utils/admin-guard'

/** DELETE /api/drive/links/:id — remove a configured Drive folder link (area admin). */
export default defineEventHandler(async (event) => {
  await requireArea(event)
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'A link id is required' })
  }
  const token = await automationToken(event)
  const existing = await directusFetch<{ data: { id: string } | null }>(
    event,
    `/items/drive_library_links/${id}`,
    { accessToken: token, query: { fields: 'id' } },
  ).catch(() => ({ data: null }))
  if (!existing.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That folder link was not found',
      data: { code: 'not_found' },
    })
  }
  await directusFetch(event, `/items/drive_library_links/${id}`, {
    method: 'DELETE',
    accessToken: token,
  })
  return { data: { id, deleted: true } }
})
