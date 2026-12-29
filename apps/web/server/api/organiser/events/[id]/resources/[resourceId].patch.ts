import { resourcePatchSchema } from '@afc/shared'
import {
  getOrganiserEventAccess,
  organiserFetch,
  requireOrganiserArea,
} from '../../../../../utils/organiser'
import { throwValidation } from '../../../../../utils/portal'

const STATUSES = ['pending', 'approved', 'rejected'] as const

/**
 * PATCH /api/organiser/events/:id/resources/:resourceId — change a
 * resource's visibility and/or approval status from the organiser workspace.
 * Requires writable `resources` collaborator access on this event.
 */
export default defineEventHandler(async (event) => {
  const id = String(getRouterParam(event, 'id') ?? '')
  const resourceId = String(getRouterParam(event, 'resourceId') ?? '')
  if (!id || !resourceId) {
    throw createError({
      statusCode: 400,
      statusMessage: 'An event and resource id are required',
      data: { code: 'validation_error' },
    })
  }
  const access = await getOrganiserEventAccess(event, id)
  requireOrganiserArea(access.areas, 'resources', access.readOnly)
  const existingRes = await organiserFetch<{
    data: Record<string, unknown> | null
  }>(event, `/items/event_resources/${resourceId}`, {
    query: { fields: 'id,event,visibility,allowed_roles,status' },
  }).catch(() => null)
  const existing = existingRes?.data
  if (!existing || String(existing.event ?? '') !== id) {
    throw createError({
      statusCode: 404,
      statusMessage: 'Resource not found on this event',
      data: { code: 'not_found' },
    })
  }
  const body = ((await readBody<Record<string, unknown>>(event).catch(() => ({}))) ??
    {}) as Record<string, unknown>
  const patch: Record<string, unknown> = {}
  if (body.status !== undefined) {
    const status = String(body.status)
    if (!STATUSES.includes(status as (typeof STATUSES)[number])) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Status must be pending, approved or rejected',
        data: { code: 'validation_error', fields: { status: 'Invalid status' } },
      })
    }
    patch.status = status
    patch.decided_by = status === 'pending' ? null : access.context.userId
    patch.decided_at = status === 'pending' ? null : new Date().toISOString()
  }
  if (body.visibility !== undefined || body.allowed_roles !== undefined) {
    const parsed = resourcePatchSchema.safeParse({
      ...(body.visibility !== undefined ? { visibility: body.visibility } : {}),
      ...(body.allowed_roles !== undefined ? { allowed_roles: body.allowed_roles } : {}),
    })
    if (!parsed.success) throwValidation(parsed.error)
    const nextVisibility =
      parsed.data.visibility ?? String(existing.visibility ?? 'public')
    const currentRoles = Array.isArray(existing.allowed_roles)
      ? existing.allowed_roles.map(String)
      : []
    const nextRoles = parsed.data.allowed_roles ?? currentRoles
    if (nextVisibility === 'roles' && nextRoles.length === 0) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Choose at least one role for a role-limited resource',
        data: { code: 'validation_error', fields: { allowed_roles: 'Choose roles' } },
      })
    }
    if (nextVisibility !== 'roles' && nextRoles.length > 0) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Only a role-limited resource names roles',
        data: { code: 'validation_error', fields: { allowed_roles: 'Clear roles' } },
      })
    }
    patch.visibility = nextVisibility
    patch.allowed_roles = nextRoles
  }
  if (body.speaker !== undefined) {
    const speaker =
      body.speaker === null || body.speaker === '' ? null : String(body.speaker).trim()
    if (speaker) {
      const speakerRow = await organiserFetch<{
        data: { event?: string | null } | null
      }>(event, `/items/event_speakers/${encodeURIComponent(speaker)}`, {
        query: { fields: 'event' },
      }).catch(() => null)
      if (!speakerRow?.data || String(speakerRow.data.event ?? '') !== id) {
        throw createError({
          statusCode: 400,
          statusMessage: 'That speaker is not booked on this event',
          data: { code: 'validation_error', fields: { speaker: 'Not on this event' } },
        })
      }
    }
    patch.speaker = speaker
  }
  if (body.session !== undefined) {
    const parsedSession = resourcePatchSchema.safeParse({ session: body.session })
    if (!parsedSession.success) throwValidation(parsedSession.error)
    let nextSession: string | null = null
    if (parsedSession.data.session) {
      const sessionRow = await organiserFetch<{
        data: { event?: string | null } | null
      }>(
        event,
        `/items/attendance_sessions/${encodeURIComponent(parsedSession.data.session)}`,
        {
          query: { fields: 'event' },
        },
      ).catch(() => null)
      if (!sessionRow?.data || String(sessionRow.data.event ?? '') !== id) {
        throw createError({
          statusCode: 400,
          statusMessage: 'That session is not part of this event',
          data: {
            code: 'validation_error',
            fields: { session: 'Choose a session from this event' },
          },
        })
      }
      nextSession = String(parsedSession.data.session)
    }
    patch.session_id = nextSession
  }
  if (body.speaker_name_override !== undefined) {
    const raw = body.speaker_name_override
    if (raw !== null && typeof raw !== 'string') {
      throw createError({
        statusCode: 400,
        statusMessage: 'Speaker name must be text',
        data: {
          code: 'validation_error',
          fields: { speaker_name_override: 'Invalid name' },
        },
      })
    }
    const value = raw === null ? '' : String(raw).trim()
    if (value.length > 200) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Speaker name must be 200 characters or fewer',
        data: {
          code: 'validation_error',
          fields: { speaker_name_override: 'Too long' },
        },
      })
    }
    patch.speaker_name_override = value || null
  }
  if (Object.keys(patch).length === 0) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Nothing to update',
      data: { code: 'validation_error' },
    })
  }
  const updated = await organiserFetch<{ data: Record<string, unknown> }>(
    event,
    `/items/event_resources/${resourceId}`,
    { method: 'PATCH', body: patch },
  )
  return { data: { ...updated.data, id: resourceId } }
})
