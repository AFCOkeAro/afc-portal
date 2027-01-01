/* eslint-disable @typescript-eslint/no-explicit-any */
import type { H3Event } from 'h3'
import { PHOTO_ENTITY_TYPES, type PhotoEntityType } from '@afc/shared'
import { directusAdminToken } from './directus-admin'
import { directusBaseUrl, directusFetch } from './directus'
import { can, getPortalScope, type PortalScope } from './portal'
import { canSubmitChurchReports } from './church-quarterly-reports'

export const PHOTO_MAX_FILES = 10
export const PHOTO_MAX_BYTES = 15 * 1024 * 1024
export const PHOTO_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'image/avif',
])

export interface PhotoAttachmentRow {
  id: string
  entity_type: PhotoEntityType
  entity_id: string
  file_id: string
  filename: string | null
  mime_type: string | null
  size_bytes: number | null
  caption: string | null
  sort_order: number
  uploaded_by: string | null
  google_photos_media_id: string | null
  google_photos_synced_at: string | null
  google_photos_error: string | null
  created_at: string | null
  url: string
}

export function isPhotoEntityType(value: unknown): value is PhotoEntityType {
  return (PHOTO_ENTITY_TYPES as readonly string[]).includes(String(value))
}

export async function photoToken(event: H3Event): Promise<string> {
  try {
    return await directusAdminToken(event)
  } catch {
    return String(useRuntimeConfig(event).directusServerToken ?? '')
  }
}

export function mapPhotoAttachment(row: Record<string, unknown>): PhotoAttachmentRow {
  const id = String(row.id)
  return {
    id,
    entity_type: String(row.entity_type) as PhotoEntityType,
    entity_id: String(row.entity_id),
    file_id: String(row.file_id),
    filename: row.filename ? String(row.filename) : null,
    mime_type: row.mime_type ? String(row.mime_type) : null,
    size_bytes:
      row.size_bytes === null || row.size_bytes === undefined
        ? null
        : Number(row.size_bytes),
    caption: row.caption ? String(row.caption) : null,
    sort_order: Number(row.sort_order ?? 0),
    uploaded_by: row.uploaded_by ? String(row.uploaded_by) : null,
    google_photos_media_id: row.google_photos_media_id
      ? String(row.google_photos_media_id)
      : null,
    google_photos_synced_at: row.google_photos_synced_at
      ? String(row.google_photos_synced_at)
      : null,
    google_photos_error: row.google_photos_error ? String(row.google_photos_error) : null,
    created_at: row.created_at ? String(row.created_at) : null,
    url: `/api/photos/${id}/file`,
  }
}

async function branchDetails(
  event: H3Event,
  token: string,
  branchId: string | null,
): Promise<{ name: string; area: string | null } | null> {
  if (!branchId) return null
  const res = await directusFetch<{
    data: { name?: string; area?: string | null } | null
  }>(event, `/items/branches/${branchId}`, {
    accessToken: token,
    query: { fields: 'name,area' },
  }).catch(() => ({ data: null }))
  if (!res.data) return null
  return {
    name: String(res.data.name ?? 'Branch'),
    area: res.data.area ? String(res.data.area) : null,
  }
}

async function branchInScope(
  event: H3Event,
  scope: PortalScope,
  token: string,
  branchId: string | null,
): Promise<boolean> {
  if (!branchId) return true
  if (!scope.isArea) return scope.branchIds.includes(branchId)
  if (!scope.areaId) return true
  const details = await branchDetails(event, token, branchId)
  return !details?.area || details.area === scope.areaId
}

export interface PhotoEntityAccess {
  entityType: PhotoEntityType
  entityId: string
  title: string
  canManage: boolean
  branch: string | null
}

export async function photoEntityAccess(
  event: H3Event,
  scope: PortalScope,
  entityType: unknown,
  entityId: unknown,
): Promise<PhotoEntityAccess> {
  if (!isPhotoEntityType(entityType)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Unknown photo entity type',
      data: { code: 'invalid_photo_entity' },
    })
  }
  const id = String(entityId ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw createError({
      statusCode: 400,
      statusMessage: 'A valid entity id is required',
      data: { code: 'invalid_photo_entity' },
    })
  }
  const token = await photoToken(event)

  if (entityType === 'church_quarterly_report') {
    if (!can(scope, 'branches', 'read')) {
      throw createError({
        statusCode: 403,
        statusMessage: 'No access to quarterly reports',
        data: { code: 'forbidden' },
      })
    }
    const res = await directusFetch<{
      data: { id: string; branch?: string | null; quarter?: string } | null
    }>(event, `/items/church_quarterly_reports/${id}`, {
      accessToken: token,
      query: { fields: 'id,branch,quarter' },
    }).catch(() => ({ data: null }))
    if (!res.data) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That report was not found',
        data: { code: 'not_found' },
      })
    }
    const branch = res.data.branch ? String(res.data.branch) : null
    if (!(await branchInScope(event, scope, token, branch))) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That report was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    const details = await branchDetails(event, token, branch)
    return {
      entityType,
      entityId: id,
      title: `${details?.name ?? 'Branch'} — ${res.data.quarter ?? 'report'} photos`,
      canManage: canSubmitChurchReports(scope),
      branch,
    }
  }

  if (entityType === 'youth_monthly_report') {
    if (!can(scope, 'youth_profiles', 'read')) {
      throw createError({
        statusCode: 403,
        statusMessage: 'No access to youth reports',
        data: { code: 'forbidden' },
      })
    }
    const res = await directusFetch<{
      data: { id: string; branch?: string | null; report_month?: string } | null
    }>(event, `/items/youth_monthly_reports/${id}`, {
      accessToken: token,
      query: { fields: 'id,branch,report_month' },
    }).catch(() => ({ data: null }))
    if (!res.data) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That report was not found',
        data: { code: 'not_found' },
      })
    }
    const branch = res.data.branch ? String(res.data.branch) : null
    if (!(await branchInScope(event, scope, token, branch))) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That report was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    const details = await branchDetails(event, token, branch)
    return {
      entityType,
      entityId: id,
      title: `${details?.name ?? 'Branch'} — ${String(res.data.report_month ?? '').slice(0, 7)} photos`,
      canManage:
        can(scope, 'youth_profiles', 'create') || can(scope, 'youth_profiles', 'update'),
      branch,
    }
  }

  if (entityType === 'youth_special_program') {
    if (!can(scope, 'youth_profiles', 'read')) {
      throw createError({
        statusCode: 403,
        statusMessage: 'No access to youth programmes',
        data: { code: 'forbidden' },
      })
    }
    const res = await directusFetch<{
      data: {
        id: string
        title?: string | null
        branch?: string | null
        zone?: string | null
        area?: string | null
      } | null
    }>(event, `/items/youth_special_programs/${id}`, {
      accessToken: token,
      query: { fields: 'id,title,branch,zone,area' },
    }).catch(() => ({ data: null }))
    if (!res.data) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That programme was not found',
        data: { code: 'not_found' },
      })
    }
    const branch = res.data.branch ? String(res.data.branch) : null
    const zone = res.data.zone ? String(res.data.zone) : null
    const area = res.data.area ? String(res.data.area) : null
    let visible = true
    if (branch) visible = await branchInScope(event, scope, token, branch)
    else if (zone) {
      visible = scope.isArea
        ? !scope.areaId ||
          (
            await directusFetch<{ data: Array<{ area?: string | null }> }>(
              event,
              '/items/zones',
              {
                accessToken: token,
                query: { filter: { id: { _eq: zone } }, fields: 'area', limit: 1 },
              },
            ).catch(() => ({ data: [] }))
          ).data.some((row) => !row.area || String(row.area) === scope.areaId)
        : scope.zoneIds.includes(zone) || scope.branchIds.length > 0
    } else if (area) {
      visible = scope.isArea ? !scope.areaId || area === scope.areaId : true
    }
    if (!visible) {
      throw createError({
        statusCode: 404,
        statusMessage: 'That programme was not found in your scope',
        data: { code: 'not_found' },
      })
    }
    return {
      entityType,
      entityId: id,
      title: `${res.data.title ?? 'Programme'} — photos`,
      canManage:
        can(scope, 'youth_profiles', 'create') || can(scope, 'youth_profiles', 'update'),
      branch,
    }
  }

  // event
  if (!can(scope, 'events', 'read')) {
    throw createError({
      statusCode: 403,
      statusMessage: 'No access to event photos',
      data: { code: 'forbidden' },
    })
  }
  const res = await directusFetch<{
    data: { id: string; title?: string | null; branch?: string | null } | null
  }>(event, `/items/events/${id}`, {
    accessToken: token,
    query: { fields: 'id,title,branch' },
  }).catch(() => ({ data: null }))
  if (!res.data) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That event was not found',
      data: { code: 'not_found' },
    })
  }
  const branch = res.data.branch ? String(res.data.branch) : null
  if (!(await branchInScope(event, scope, token, branch))) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That event was not found in your scope',
      data: { code: 'not_found' },
    })
  }
  return {
    entityType,
    entityId: id,
    title: `${res.data.title ?? 'Event'} — photos`,
    canManage: can(scope, 'events', 'update'),
    branch,
  }
}

export async function listPhotoAttachments(
  event: H3Event,
  entityType: PhotoEntityType,
  entityId: string,
): Promise<PhotoAttachmentRow[]> {
  const token = await photoToken(event)
  const res = await directusFetch<{ data: Array<Record<string, unknown>> }>(
    event,
    '/items/photo_attachments',
    {
      accessToken: token,
      query: {
        filter: { entity_type: { _eq: entityType }, entity_id: { _eq: entityId } },
        fields: '*',
        sort: 'sort_order,created_at',
        limit: -1,
      },
    },
  )
  return (res.data ?? []).map(mapPhotoAttachment)
}

export async function getPhotoAttachment(
  event: H3Event,
  id: string,
): Promise<PhotoAttachmentRow | null> {
  const token = await photoToken(event)
  const res = await directusFetch<{ data: Record<string, unknown> | null }>(
    event,
    `/items/photo_attachments/${id}`,
    { accessToken: token, query: { fields: '*' } },
  ).catch(() => ({ data: null }))
  return res.data ? mapPhotoAttachment(res.data) : null
}

export async function uploadPhotoFiles(
  event: H3Event,
  files: Array<{ data: Buffer | Uint8Array; type?: string; filename?: string }>,
  options: {
    entityType: PhotoEntityType
    entityId: string
    uploadedBy?: string | null
    caption?: string | null
  },
): Promise<PhotoAttachmentRow[]> {
  if (files.length === 0) return []
  if (files.length > PHOTO_MAX_FILES) {
    throw createError({
      statusCode: 400,
      statusMessage: `Attach at most ${PHOTO_MAX_FILES} photos at once`,
      data: { code: 'too_many_photos' },
    })
  }
  for (const file of files) {
    if (file.data.length > PHOTO_MAX_BYTES) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Each photo must be 15 MB or smaller',
        data: {
          code: 'photo_too_large',
          fields: { photos: 'Keep each photo under 15 MB' },
        },
      })
    }
    const mime = String(file.type ?? 'application/octet-stream').toLowerCase()
    if (!PHOTO_MIME_TYPES.has(mime)) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Photos must be JPEG, PNG, WebP, GIF, HEIC or AVIF',
        data: { code: 'invalid_photo_type', fields: { photos: 'Send image files only' } },
      })
    }
  }
  const token = await photoToken(event)
  const created: PhotoAttachmentRow[] = []
  for (const file of files) {
    const mime = String(file.type ?? 'application/octet-stream').toLowerCase()
    const filename = String(file.filename ?? 'photo')
    const form = new FormData()
    form.append('file', new Blob([new Uint8Array(file.data)], { type: mime }), filename)
    let stored: { data?: { id?: string } }
    try {
      stored = await ($fetch as any)(`${directusBaseUrl(event)}/files`, {
        method: 'POST',
        body: form,
        headers: { Authorization: `Bearer ${token}` },
      })
    } catch (error) {
      throw createError({
        statusCode: 503,
        statusMessage: 'The photo storage is temporarily unavailable',
        data: { code: 'photo_store_unavailable' },
        cause: error as Error,
      })
    }
    const fileId = String(stored?.data?.id ?? '')
    if (!fileId) {
      throw createError({
        statusCode: 503,
        statusMessage: 'The photo storage did not return a file id',
        data: { code: 'photo_store_unavailable' },
      })
    }
    const row = await directusFetch<{ data: Record<string, unknown> }>(
      event,
      '/items/photo_attachments',
      {
        method: 'POST',
        accessToken: token,
        body: {
          entity_type: options.entityType,
          entity_id: options.entityId,
          file_id: fileId,
          filename,
          mime_type: mime,
          size_bytes: file.data.length,
          caption: options.caption ?? null,
          sort_order: 0,
          uploaded_by: options.uploadedBy ?? null,
          created_at: new Date().toISOString(),
        },
      },
    )
    created.push(mapPhotoAttachment(row.data))
  }
  return created
}

export async function removePhotoAttachment(
  event: H3Event,
  photo: PhotoAttachmentRow,
): Promise<void> {
  const token = await photoToken(event)
  await directusFetch(event, `/items/photo_attachments/${photo.id}`, {
    method: 'DELETE',
    accessToken: token,
  })
  await fetch(`${directusBaseUrl(event)}/files/${photo.file_id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${token}` },
  }).catch(() => null)
}

export async function deletePhotoAttachment(
  event: H3Event,
  scope: PortalScope,
  id: string,
): Promise<{ id: string }> {
  const photo = await getPhotoAttachment(event, id)
  if (!photo) {
    throw createError({
      statusCode: 404,
      statusMessage: 'That photo was not found',
      data: { code: 'not_found' },
    })
  }
  const access = await photoEntityAccess(event, scope, photo.entity_type, photo.entity_id)
  if (!access.canManage) {
    throw createError({
      statusCode: 403,
      statusMessage: 'Your role cannot remove photos here',
      data: { code: 'forbidden' },
    })
  }
  await removePhotoAttachment(event, photo)
  return { id }
}

export async function requirePhotoScope(event: H3Event): Promise<PortalScope> {
  return await getPortalScope(event)
}
