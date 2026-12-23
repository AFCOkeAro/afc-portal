import { z } from 'zod'
import { parseDriveFolderId } from '@afc/shared'
import { directusFetch } from '../../../utils/directus'
import { automationToken } from '../../../utils/automation-rules'
import { resolveEventDriveAccess } from '../../../utils/event-drive'
import { throwValidation } from '../../../utils/portal'

const schema = z.object({
  id: z.string().uuid().optional(),
  label: z.string().trim().min(1, 'Give the folder a label').max(160),
  folder: z.string().trim().min(1, 'Paste the Google Drive folder link or ID'),
  description: z.string().trim().max(600).nullish(),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
  active: z.boolean().default(true),
})

/**
 * POST /api/events/:id/drive — link or edit an Event Drive planning folder.
 * Requires staff events update OR writable event-collaborator `drive` area.
 */
export default defineEventHandler(async (event) => {
  const eventId = String(getRouterParam(event, 'id') ?? '')
  if (!eventId) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  const access = await resolveEventDriveAccess(event, eventId)
  if (!access.can_manage) {
    throw createError({
      statusCode: 403,
      statusMessage: 'You have read-only access to this event drive',
      data: { code: 'organiser_area_read_only', area: 'drive' },
    })
  }
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const input = parsed.data
  const folderId = parseDriveFolderId(input.folder)
  if (!folderId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Enter a valid Google Drive folder link or folder ID',
      data: {
        code: 'invalid_drive_folder',
        fields: {
          folder: 'Paste a drive.google.com/drive/folders/... link or folder ID',
        },
      },
    })
  }
  const token = await automationToken(event)
  const duplicate = await directusFetch<{ data: Array<{ id: string }> }>(
    event,
    '/items/event_drive_links',
    {
      accessToken: token,
      query: {
        filter: {
          event: { _eq: eventId },
          folder_id: { _eq: folderId },
          ...(input.id ? { id: { _neq: input.id } } : {}),
        },
        fields: 'id',
        limit: 1,
      },
    },
  )
  if ((duplicate.data ?? []).length > 0) {
    throw createError({
      statusCode: 409,
      statusMessage: 'That folder is already linked to this event',
      data: { code: 'event_drive_link_exists' },
    })
  }
  const now = new Date().toISOString()
  const body = {
    event: eventId,
    label: input.label.trim(),
    folder_id: folderId,
    description: input.description?.trim() || null,
    sort_order: input.sort_order,
    active: input.active,
    updated_at: now,
  }
  if (input.id) {
    const existing = await directusFetch<{
      data: { id: string; event: string } | null
    }>(event, `/items/event_drive_links/${input.id}`, {
      accessToken: token,
      query: { fields: 'id,event' },
    }).catch(() => ({ data: null }))
    if (!existing?.data || String(existing.data.event) !== eventId) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That Event Drive folder was not found',
        data: { code: 'not_found' },
      })
    }
    const updated = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/event_drive_links/${input.id}`,
      { method: 'PATCH', accessToken: token, body },
    )
    return { data: { ...updated.data, id: String(updated.data.id) } }
  }
  const created = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/event_drive_links',
    {
      method: 'POST',
      accessToken: token,
      body: { ...body, created_by: access.actor_id, created_at: now },
    },
  )
  return { data: { ...created.data, id: String(created.data.id) } }
})
