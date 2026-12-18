import { z } from 'zod'
import { syncEntityPhotosToGoogle } from '../../utils/google-photos'
import { photoEntityAccess } from '../../utils/photo-attachments'
import { getPortalScope, throwValidation } from '../../utils/portal'

const schema = z.object({
  entity_type: z.string().min(1),
  entity_id: z.string().uuid(),
})

/** POST /api/photos/sync-google — upload unsynced photos to a Google Photo Album. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const parsed = schema.safeParse(await readBody(event))
  if (!parsed.success) throwValidation(parsed.error)
  const access = await photoEntityAccess(
    event,
    scope,
    parsed.data.entity_type,
    parsed.data.entity_id,
  )
  if (!access.canManage) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot sync photos for this record',
      data: { code: 'forbidden' },
    })
  }
  return { data: await syncEntityPhotosToGoogle(event, access) }
})
