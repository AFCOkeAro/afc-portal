import { directusFetch } from '../../utils/directus'
import {
  listPhotoAttachments,
  photoEntityAccess,
  photoToken,
} from '../../utils/photo-attachments'
import { getPortalScope } from '../../utils/portal'

/** GET /api/photos?entity_type=&entity_id= — photos for one report/event in scope. */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  const query = getQuery(event)
  const entityType = String(query.entity_type ?? '')
  const entityId = String(query.entity_id ?? '')
  const access = await photoEntityAccess(event, scope, entityType, entityId)
  const photos = await listPhotoAttachments(event, access.entityType, access.entityId)
  const token = await photoToken(event)
  const albumRes = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/photo_albums',
    {
      accessToken: token,
      query: {
        filter: {
          entity_type: { _eq: access.entityType },
          entity_id: { _eq: access.entityId },
        },
        fields: 'id,album_id,album_title,product_url,updated_at',
        limit: 1,
      },
    },
  ).catch(() => ({ data: [] }))
  return {
    data: photos,
    meta: {
      title: access.title,
      can_manage: access.canManage,
      album: albumRes.data[0] ?? null,
    },
  }
})
