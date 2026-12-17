import { z } from 'zod'
import { COLLECTIONS } from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  eventScopeFilter,
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
} from '../../../utils/portal'

const schema = z.object({
  label_width_mm: z.number().int().min(20).max(150),
  label_height_mm: z.number().int().min(15).max(150),
  qr_x_mm: z.number().int().min(0).max(145),
  qr_y_mm: z.number().int().min(0).max(145),
  qr_cell: z.number().int().min(2).max(12),
  name_x_mm: z.number().int().min(0).max(145),
  name_y_mm: z.number().int().min(0).max(145),
  name_font: z.enum(['1', '2', '3', '4', '5']),
  show_branch: z.boolean(),
  show_team: z.boolean(),
})

export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  requireCan(scope, COLLECTIONS.eventDevices, 'update')
  await findScopedItem(event, scope, 'events', id, {
    fields: ['id'],
    scope: eventScopeFilter(scope),
  })
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const now = new Date().toISOString()
  try {
    const accessToken = await directusAdminToken(event)
    const existing = await directusFetch<{ data: Array<{ event: string }> }>(
      event,
      '/items/event_print_templates',
      {
        accessToken,
        query: { filter: { event: { _eq: id } }, fields: 'event', limit: 1 },
      },
    )
    const body = {
      ...parsed.data,
      updated_by: scope.session.user.id,
      updated_at: now,
    }
    if (existing.data[0]) {
      await directusFetch(event, `/items/event_print_templates/${id}`, {
        method: 'PATCH',
        accessToken,
        body,
      })
    } else {
      await directusFetch(event, '/items/event_print_templates', {
        method: 'POST',
        accessToken,
        body: { event: id, ...body },
      })
    }
    return { data: { ...parsed.data, event: id, updated_at: now } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_template', '0193')
  }
})
