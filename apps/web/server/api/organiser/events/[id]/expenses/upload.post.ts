/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  getOrganiserEventAccess,
  organiserToken,
  requireOrganiserArea,
} from '../../../../../utils/organiser'
import { directusBaseUrl } from '../../../../../utils/directus'
import { throwStoreUnavailable } from '../../../../../utils/portal'

const MAX_BYTES = 10 * 1024 * 1024
const ALLOWED_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
])

/**
 * POST /api/organiser/events/:id/expenses/upload — upload one receipt scan
 * or photo for an organiser with writable budget access. Returns the file id
 * that is then sent as `receipt` on the expense create.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  if (!id) {
    throw createError({ statusCode: 400, statusMessage: 'An event id is required' })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'budget', access.readOnly)

  const parts = await readMultipartFormData(event).catch(() => null)
  const file = parts?.find((part) => part.name === 'file' && part.data?.length)
  if (!file) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Choose a receipt to upload',
      data: { code: 'validation_error', fields: { file: 'Choose a scan or photo' } },
    })
  }
  if (file.data.length > MAX_BYTES) {
    throw createError({
      statusCode: 400,
      statusMessage: 'That file is larger than 10 MB',
      data: {
        code: 'validation_error',
        fields: { file: 'Keep scans and photos under 10 MB' },
      },
    })
  }
  const mime = String(file.type ?? 'application/octet-stream')
  if (!ALLOWED_TYPES.has(mime)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'PDF, JPEG, PNG or WebP only',
      data: {
        code: 'validation_error',
        fields: { file: 'Send a PDF, JPEG, PNG or WebP file' },
      },
    })
  }

  const form = new FormData()
  form.append(
    'file',
    new Blob([new Uint8Array(file.data)], { type: mime }),
    String(file.filename ?? 'receipt'),
  )
  let stored: { data: { id: string } }
  try {
    stored = await ($fetch as any)(`${directusBaseUrl(event)}/files`, {
      method: 'POST',
      body: form,
      headers: { Authorization: `Bearer ${await organiserToken(event)}` },
    })
  } catch (error) {
    throwStoreUnavailable(error, 'expense receipt store', '0044')
  }
  const fileId = String(stored!.data?.id ?? '')
  if (!fileId) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The file store did not return an id',
      data: { code: 'pending_migration_0044', cause: 'empty file id' },
    })
  }
  return { data: { id: fileId } }
})
