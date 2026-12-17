/* eslint-disable @typescript-eslint/no-explicit-any */
import { directusBaseUrl } from '../../../../utils/directus'
import { directusAdminToken } from '../../../../utils/directus-admin'
import { can, getPortalScope, throwStoreUnavailable } from '../../../../utils/portal'

const MAX_BYTES = 10 * 1024 * 1024
const ALLOWED_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
])

/** POST /api/youth/purse/transactions/receipt — upload one purse receipt file. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  if (
    !can(scope, 'youth_profiles', 'create') &&
    !can(scope, 'youth_profiles', 'update')
  ) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot attach Youth Purse receipts',
      data: { code: 'forbidden' },
    })
  }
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
  const filename = String(file.filename ?? 'receipt')
  const form = new FormData()
  form.append('file', new Blob([new Uint8Array(file.data)], { type: mime }), filename)
  let stored: { data: { id: string } }
  try {
    const token = await directusAdminToken(event)
    stored = await ($fetch as any)(`${directusBaseUrl(event)}/files`, {
      method: 'POST',
      body: form,
      headers: { Authorization: `Bearer ${token}` },
    })
  } catch (error) {
    throwStoreUnavailable(error, 'youth purse receipt store', '0199')
  }
  const fileId = String(stored!.data?.id ?? '')
  if (!fileId) {
    throw createError({
      statusCode: 503,
      statusMessage: 'The file store did not return an id',
      data: { code: 'store_unavailable' },
    })
  }
  return { data: { id: fileId, filename } }
})
