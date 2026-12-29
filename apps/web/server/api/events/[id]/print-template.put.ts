import { z } from 'zod'
import {
  BADGE_ALIGNS,
  BADGE_FONT_FAMILIES,
  COLLECTIONS,
  DEFAULT_BADGE_TEMPLATE,
  normalizeBadgeExtraLines,
} from '@afc/shared'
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

const extraLineSchema = z.object({
  text: z.string().trim().max(160),
  x_mm: z.coerce.number().min(0).max(145),
  y_mm: z.coerce.number().min(0).max(145),
  width_mm: z.coerce.number().min(1).max(150),
  font_size_mm: z.coerce.number().min(1).max(20),
  align: z.enum(BADGE_ALIGNS),
  font_family: z.enum(BADGE_FONT_FAMILIES),
  bold: z.boolean(),
})

const schema = z.object({
  label_width_mm: z.number().int().min(20).max(150),
  label_height_mm: z.number().int().min(15).max(150),
  qr_x_mm: z.number().int().min(0).max(145),
  qr_y_mm: z.number().int().min(0).max(145),
  qr_cell: z.number().int().min(2).max(12),
  name_x_mm: z.number().int().min(0).max(145),
  name_y_mm: z.number().int().min(0).max(145),
  name_font: z.enum(['1', '2', '3', '4', '5']),
  name_font_family: z.enum(BADGE_FONT_FAMILIES).optional(),
  name_bold: z.boolean().optional(),
  show_event: z.boolean().optional(),
  show_name: z.boolean().optional(),
  show_qr: z.boolean().optional(),
  show_code: z.boolean().optional(),
  show_branch: z.boolean(),
  show_team: z.boolean(),
  show_category: z.boolean().optional(),
  show_room: z.boolean().optional(),
  extra_lines: z.array(extraLineSchema).max(40).optional(),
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
    const existing = await directusFetch<{ data: Array<Record<string, unknown>> }>(
      event,
      '/items/event_print_templates',
      {
        accessToken,
        query: { filter: { event: { _eq: id } }, fields: '*', limit: 1 },
      },
    )
    const row = existing.data[0] ?? null
    const merged = {
      ...DEFAULT_BADGE_TEMPLATE,
      ...(row ?? {}),
      ...parsed.data,
      extra_lines: normalizeBadgeExtraLines(
        parsed.data.extra_lines ?? row?.extra_lines ?? DEFAULT_BADGE_TEMPLATE.extra_lines,
      ),
      name_font_family:
        parsed.data.name_font_family ??
        row?.name_font_family ??
        DEFAULT_BADGE_TEMPLATE.name_font_family,
      name_bold:
        parsed.data.name_bold ??
        (typeof row?.name_bold === 'boolean'
          ? row.name_bold
          : DEFAULT_BADGE_TEMPLATE.name_bold),
      show_event:
        parsed.data.show_event ??
        (typeof row?.show_event === 'boolean'
          ? row.show_event
          : DEFAULT_BADGE_TEMPLATE.show_event),
      show_name:
        parsed.data.show_name ??
        (typeof row?.show_name === 'boolean'
          ? row.show_name
          : DEFAULT_BADGE_TEMPLATE.show_name),
      show_qr:
        parsed.data.show_qr ??
        (typeof row?.show_qr === 'boolean'
          ? row.show_qr
          : DEFAULT_BADGE_TEMPLATE.show_qr),
      show_code:
        parsed.data.show_code ??
        (typeof row?.show_code === 'boolean'
          ? row.show_code
          : DEFAULT_BADGE_TEMPLATE.show_code),
      show_category:
        parsed.data.show_category ??
        (typeof row?.show_category === 'boolean'
          ? row.show_category
          : DEFAULT_BADGE_TEMPLATE.show_category),
      show_room:
        parsed.data.show_room ??
        (typeof row?.show_room === 'boolean'
          ? row.show_room
          : DEFAULT_BADGE_TEMPLATE.show_room),
    }
    const body = {
      label_width_mm: merged.label_width_mm,
      label_height_mm: merged.label_height_mm,
      qr_x_mm: merged.qr_x_mm,
      qr_y_mm: merged.qr_y_mm,
      qr_cell: merged.qr_cell,
      name_x_mm: merged.name_x_mm,
      name_y_mm: merged.name_y_mm,
      name_font: merged.name_font,
      name_font_family: merged.name_font_family,
      name_bold: merged.name_bold,
      show_event: merged.show_event,
      show_name: merged.show_name,
      show_qr: merged.show_qr,
      show_code: merged.show_code,
      show_branch: merged.show_branch,
      show_team: merged.show_team,
      show_category: merged.show_category,
      show_room: merged.show_room,
      extra_lines: merged.extra_lines,
      updated_by: scope.session.user.id,
      updated_at: now,
    }
    if (row) {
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
    const { updated_by: _updatedBy, ...responseBody } = body
    return { data: { ...responseBody, event: id, updated_at: now } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'event_print_template', '0193')
  }
})
