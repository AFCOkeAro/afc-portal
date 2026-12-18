import type { H3Event } from 'h3'
import { directusBaseUrl, directusFetch } from './directus'
import { googleAccessToken, googlePhotosMissingEnv } from './google-auth'
import {
  listPhotoAttachments,
  photoToken,
  type PhotoAttachmentRow,
  type PhotoEntityAccess,
} from './photo-attachments'

interface AlbumRow {
  id: string
  album_id: string
  album_title: string | null
  product_url: string | null
}

export interface GooglePhotosSyncResult {
  album_id: string
  album_title: string | null
  product_url: string | null
  synced: number
  skipped: number
  failed: number
  errors: string[]
}

async function getAlbum(
  event: H3Event,
  entityType: string,
  entityId: string,
): Promise<AlbumRow | null> {
  const token = await photoToken(event)
  const res = await directusFetch<{ data: AlbumRow[] }>(event, '/items/photo_albums', {
    accessToken: token,
    query: {
      filter: { entity_type: { _eq: entityType }, entity_id: { _eq: entityId } },
      fields: 'id,album_id,album_title,product_url',
      limit: 1,
    },
  }).catch(() => ({ data: [] }))
  return res.data[0] ?? null
}

async function saveAlbum(
  event: H3Event,
  existing: AlbumRow | null,
  payload: {
    entity_type: string
    entity_id: string
    album_id: string
    album_title: string | null
    product_url: string | null
  },
): Promise<AlbumRow> {
  const token = await photoToken(event)
  const body = { ...payload, updated_at: new Date().toISOString() }
  if (existing) {
    const updated = await directusFetch<{ data: AlbumRow }>(
      event,
      `/items/photo_albums/${existing.id}`,
      { method: 'PATCH', accessToken: token, body },
    )
    return updated.data
  }
  const created = await directusFetch<{ data: AlbumRow }>(event, '/items/photo_albums', {
    method: 'POST',
    accessToken: token,
    body,
  })
  return created.data
}

async function createGoogleAlbum(
  accessToken: string,
  title: string,
): Promise<{ id: string; title: string; productUrl: string | null }> {
  const response = await fetch('https://photoslibrary.googleapis.com/v1/albums', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ album: { title } }),
  })
  const data = (await response.json().catch(() => ({}))) as {
    id?: string
    title?: string
    productUrl?: string
    error?: { message?: string }
  }
  if (!response.ok || !data.id) {
    throw createError({
      statusCode: 502,
      statusMessage: `Could not create Google Photos album: ${data.error?.message ?? response.status}`,
      data: { code: 'google_photos_album_failed' },
    })
  }
  return {
    id: data.id,
    title: data.title ?? title,
    productUrl: data.productUrl ?? null,
  }
}

async function syncOnePhoto(
  event: H3Event,
  accessToken: string,
  token: string,
  albumId: string,
  photo: PhotoAttachmentRow,
): Promise<{ ok: true; mediaId: string } | { ok: false; error: string }> {
  const fileResponse = await fetch(`${directusBaseUrl(event)}/assets/${photo.file_id}`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!fileResponse.ok) {
    return { ok: false, error: `file download failed (${fileResponse.status})` }
  }
  const bytes = Buffer.from(await fileResponse.arrayBuffer())
  const mime = photo.mime_type || 'image/jpeg'
  const uploadResponse = await fetch('https://photoslibrary.googleapis.com/v1/uploads', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/octet-stream',
      'X-Goog-Upload-Protocol': 'raw',
      'X-Goog-Upload-Content-Type': mime,
      'X-Goog-Upload-Content-Length': String(bytes.length),
    },
    body: bytes,
  })
  const uploadToken = await uploadResponse.text()
  if (!uploadResponse.ok || !uploadToken) {
    return { ok: false, error: `upload failed (${uploadResponse.status})` }
  }
  const batchResponse = await fetch(
    'https://photoslibrary.googleapis.com/v1/mediaItems:batchCreate',
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        albumId,
        newMediaItems: [
          {
            description: photo.caption || photo.filename || '',
            simpleMediaItem: {
              uploadToken,
              fileName: photo.filename || 'photo.jpg',
            },
          },
        ],
      }),
    },
  )
  const batch = (await batchResponse.json().catch(() => ({}))) as {
    newMediaItemResults?: Array<{
      mediaItem?: { id?: string }
      status?: { message?: string }
    }>
    error?: { message?: string }
  }
  if (!batchResponse.ok) {
    return {
      ok: false,
      error: batch.error?.message ?? `batchCreate failed (${batchResponse.status})`,
    }
  }
  const result = batch.newMediaItemResults?.[0]
  const mediaId = result?.mediaItem?.id
  if (!mediaId) {
    return {
      ok: false,
      error: result?.status?.message ?? 'Google Photos returned no media item id',
    }
  }
  return { ok: true, mediaId }
}

export async function syncEntityPhotosToGoogle(
  event: H3Event,
  access: PhotoEntityAccess,
): Promise<GooglePhotosSyncResult> {
  const missing = googlePhotosMissingEnv()
  if (missing.length > 0) {
    throw createError({
      statusCode: 503,
      statusMessage: `Google Photos is not configured. Add: ${missing.join(', ')}`,
      data: { code: 'google_photos_not_configured', fields: { missing } },
    })
  }
  const accessToken = await googleAccessToken('photos')
  if (!accessToken) {
    throw createError({
      statusCode: 503,
      statusMessage: 'Google Photos is not configured',
      data: { code: 'google_photos_not_configured' },
    })
  }
  const token = await photoToken(event)
  const photos = await listPhotoAttachments(event, access.entityType, access.entityId)
  if (photos.length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Upload at least one photo before syncing to Google Photos',
      data: { code: 'no_photos_to_sync' },
    })
  }
  let album = await getAlbum(event, access.entityType, access.entityId)
  if (!album) {
    const configuredId = String(process.env.GOOGLE_PHOTOS_ALBUM_ID ?? '').trim()
    if (configuredId) {
      album = await saveAlbum(event, null, {
        entity_type: access.entityType,
        entity_id: access.entityId,
        album_id: configuredId,
        album_title: String(process.env.GOOGLE_PHOTOS_ALBUM_TITLE ?? '').trim() || null,
        product_url: null,
      })
    } else {
      const title =
        String(process.env.GOOGLE_PHOTOS_ALBUM_TITLE ?? '').trim() ||
        `${access.title} — Google Photos`
      const created = await createGoogleAlbum(accessToken, title)
      album = await saveAlbum(event, null, {
        entity_type: access.entityType,
        entity_id: access.entityId,
        album_id: created.id,
        album_title: created.title,
        product_url: created.productUrl,
      })
    }
  }
  const result: GooglePhotosSyncResult = {
    album_id: album.album_id,
    album_title: album.album_title,
    product_url: album.product_url,
    synced: 0,
    skipped: 0,
    failed: 0,
    errors: [],
  }
  for (const photo of photos) {
    if (photo.google_photos_media_id) {
      result.skipped += 1
      continue
    }
    const outcome = await syncOnePhoto(event, accessToken, token, album.album_id, photo)
    if (outcome.ok) {
      result.synced += 1
      await directusFetch(event, `/items/photo_attachments/${photo.id}`, {
        method: 'PATCH',
        accessToken: token,
        body: {
          google_photos_media_id: outcome.mediaId,
          google_photos_synced_at: new Date().toISOString(),
          google_photos_error: null,
        },
      }).catch(() => null)
    } else {
      result.failed += 1
      if (result.errors.length < 5) {
        result.errors.push(`${photo.filename ?? photo.id}: ${outcome.error}`)
      }
      await directusFetch(event, `/items/photo_attachments/${photo.id}`, {
        method: 'PATCH',
        accessToken: token,
        body: { google_photos_error: outcome.error },
      }).catch(() => null)
    }
  }
  return result
}
