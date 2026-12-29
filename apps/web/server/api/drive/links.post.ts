import { z } from 'zod'
import {
  DRIVE_AUDIENCES,
  DRIVE_LIBRARY_MODULES,
  parseDriveFolderId,
  toPostgresTextArray,
  type DriveLibraryModule,
} from '@afc/shared'
import { directusFetch } from '../../utils/directus'
import { automationToken } from '../../utils/automation-rules'
import { requireArea } from '../../utils/admin-guard'
import { throwValidation } from '../../utils/portal'

const MODULE_KEYS = DRIVE_LIBRARY_MODULES.map((module) => module.key) as string[]
const AUDIENCE_KEYS = DRIVE_AUDIENCES.map((audience) => audience.key) as string[]

const schema = z.object({
  id: z.string().uuid().optional(),
  label: z.string().trim().min(1, 'Give the folder a label').max(160),
  module: z.enum(MODULE_KEYS as [DriveLibraryModule, ...DriveLibraryModule[]]),
  folder: z.string().trim().min(1, 'Paste the Google Drive folder link or ID'),
  description: z.string().trim().max(600).nullish(),
  sort_order: z.coerce.number().int().min(0).max(9999).default(0),
  active: z.boolean().default(true),
  access_mode: z.enum(['private', 'role_based']).optional(),
  allowed_audiences: z.array(z.enum(AUDIENCE_KEYS as [string, ...string[]])).optional(),
})

/** POST /api/drive/links — add or update a configured Drive folder link (area admin). */
export default defineEventHandler(async (event) => {
  const scope = await requireArea(event)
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
    '/items/drive_library_links',
    {
      accessToken: token,
      query: {
        filter: {
          module: { _eq: input.module },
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
      statusMessage: 'That folder is already linked for this module',
      data: { code: 'drive_link_exists' },
    })
  }
  const now = new Date().toISOString()
  let audiences = (input.allowed_audiences ?? ['all_staff']).filter(Boolean)
  if (audiences.length === 0 || audiences.includes('all_staff')) {
    audiences = ['all_staff']
  }
  const existing =
    input.id === undefined
      ? null
      : await directusFetch<{
          data: { id: string; access_mode?: string | null } | null
        }>(event, `/items/drive_library_links/${input.id}`, {
          accessToken: token,
          query: { fields: 'id,access_mode' },
        }).catch(() => ({ data: null }))
  if (input.id && !existing?.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That folder link was not found',
      data: { code: 'not_found' },
    })
  }
  const accessMode =
    input.access_mode ??
    (existing?.data?.access_mode === 'private'
      ? 'private'
      : existing?.data?.access_mode === 'role_based'
        ? 'role_based'
        : input.id
          ? 'role_based'
          : 'private')
  const body = {
    label: input.label.trim(),
    module: input.module,
    folder_id: folderId,
    description: input.description?.trim() || null,
    sort_order: input.sort_order,
    active: input.active,
    access_mode: accessMode,
    allowed_audiences: toPostgresTextArray(audiences),
    updated_at: now,
  }
  if (input.id) {
    const updated = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      `/items/drive_library_links/${input.id}`,
      { method: 'PATCH', accessToken: token, body },
    )
    return { data: { ...updated.data, id: String(updated.data.id) } }
  }
  const created = await directusFetch<{ data: Record<string, unknown> }>(
    event,
    '/items/drive_library_links',
    {
      method: 'POST',
      accessToken: token,
      body: { ...body, created_by: scope.session.user.id, created_at: now },
    },
  )
  return { data: { ...created.data, id: String(created.data.id) } }
})
