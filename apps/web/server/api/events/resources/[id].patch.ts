import { resourceDecisionSchema, resourcePatchSchema } from '@afc/shared'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

const TERMINAL: Record<string, readonly string[]> = {
  pending: ['approved', 'rejected'],
  approved: ['rejected'],
  rejected: ['approved'],
}

/**
 * PATCH /api/events/resources/:id — correct a pending item, or record a
 * decision (AFC-844). Draft fields (speaker, title, kind, url, file_id)
 * edit only while pending; decisions follow the pending/approved/rejected
 * table and stamp the decider. Only approved rows render on the Resources
 * page, so approval is the publish step.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'event_resources', 'update')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A resource id is required' })
  try {
    const existing = await findScopedItem<Record<string, unknown>>(
      event,
      scope,
      'event_resources',
      id,
      {
        fields: ['id', 'event', 'status', 'source_type', 'visibility', 'allowed_roles'],
      },
    )
    await findScopedItem(event, scope, 'events', String(existing.event), {
      fields: ['id'],
    })
    const current = String(existing.status ?? 'pending')
    const body = await readBody<Record<string, unknown>>(event)

    if (body.status !== undefined) {
      const parsed = resourceDecisionSchema.safeParse(body)
      if (!parsed.success) throwValidation(parsed.error)
      if (parsed.data.status === 'pending') {
        const updated = await updateItem<Record<string, unknown>>(
          event,
          scope,
          'event_resources',
          id,
          { status: 'pending', decided_by: null, decided_at: null },
        )
        return { data: updated }
      }
      const allowed = TERMINAL[current] ?? []
      if (!allowed.includes(parsed.data.status)) {
        throw createError({
          statusCode: 400,
          statusMessage: `A ${current} resource cannot move to ${parsed.data.status}`,
          data: { code: 'invalid_transition' },
        })
      }
      const updated = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'event_resources',
        id,
        {
          status: parsed.data.status,
          decided_by: scope.session.user.id,
          decided_at: new Date().toISOString(),
        },
      )
      return { data: updated }
    }

    // Access changes are allowed after approval: tightening a live resource
    // must not require deleting and re-sharing it. Other draft fields stay
    // pending-only.
    if (body.visibility !== undefined || body.allowed_roles !== undefined) {
      const access = resourcePatchSchema.safeParse(body)
      if (!access.success) throwValidation(access.error)
      const nextVisibility =
        access.data.visibility ?? String(existing.visibility ?? 'public')
      const currentRoles = Array.isArray(existing.allowed_roles)
        ? existing.allowed_roles.map(String)
        : []
      const nextRoles = access.data.allowed_roles ?? currentRoles
      if (nextVisibility === 'roles' && nextRoles.length === 0) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Choose at least one role for a role-limited resource',
          data: {
            code: 'validation_error',
            fields: { allowed_roles: 'Choose at least one role' },
          },
        })
      }
      if (nextVisibility !== 'roles' && nextRoles.length > 0) {
        throw createError({
          statusCode: 400,
          statusMessage: 'Only a role-limited resource names roles',
          data: {
            code: 'validation_error',
            fields: { allowed_roles: 'Clear the roles for this visibility' },
          },
        })
      }
      const updated = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'event_resources',
        id,
        { visibility: nextVisibility, allowed_roles: nextRoles },
      )
      return { data: updated }
    }

    if (body.speaker !== undefined || body.speaker_name_override !== undefined) {
      const speaker: string | null | undefined =
        body.speaker === undefined
          ? undefined
          : body.speaker === null || body.speaker === ''
            ? null
            : String(body.speaker).trim()
      if (speaker) {
        const speakerRow = await findScopedItem<Record<string, unknown>>(
          event,
          scope,
          'event_speakers',
          speaker,
          { fields: ['id', 'event'] },
        ).catch(() => null)
        if (!speakerRow || String(speakerRow.event) !== String(existing.event)) {
          throw createError({
            statusCode: 400,
            statusMessage: 'That speaker is not booked on this event',
            data: { code: 'validation_error', fields: { speaker: 'Not on this event' } },
          })
        }
      }
      let override: string | null | undefined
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
        override = value || null
      }
      const updated = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'event_resources',
        id,
        {
          ...(speaker !== undefined ? { speaker } : {}),
          ...(override !== undefined ? { speaker_name_override: override } : {}),
        },
      )
      return { data: updated }
    }
    if (body.session !== undefined) {
      const parsedSession = resourcePatchSchema.safeParse({ session: body.session })
      if (!parsedSession.success) throwValidation(parsedSession.error)
      let nextSession: string | null = null
      if (parsedSession.data.session) {
        const sessionRow = await findScopedItem<Record<string, unknown>>(
          event,
          scope,
          'attendance_sessions',
          parsedSession.data.session,
          { fields: ['id', 'event'] },
        ).catch(() => null)
        if (!sessionRow || String(sessionRow.event) !== String(existing.event)) {
          throw createError({
            statusCode: 400,
            statusMessage: 'That session is not part of this event',
            data: {
              code: 'validation_error',
              fields: { session: 'Choose a session from this event' },
            },
          })
        }
        nextSession = String(sessionRow.id)
      }
      const updated = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'event_resources',
        id,
        { session_id: nextSession },
      )
      return { data: updated }
    }
    if (current !== 'pending') {
      throw createError({
        statusCode: 400,
        statusMessage: 'Only a pending resource can be corrected',
        data: { code: 'invalid_transition' },
      })
    }
    const parsed = resourcePatchSchema.safeParse(body)
    if (!parsed.success) throwValidation(parsed.error)
    if (Object.keys(parsed.data).length === 0) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Nothing to update',
        data: { code: 'validation_error' },
      })
    }
    if (
      parsed.data.speaker !== undefined &&
      parsed.data.speaker !== null &&
      parsed.data.speaker !== ''
    ) {
      await findScopedItem(event, scope, 'event_speakers', parsed.data.speaker, {
        fields: ['id', 'event'],
      })
    }
    let nextSession: string | null | undefined
    if (parsed.data.session !== undefined) {
      if (parsed.data.session === null || parsed.data.session === '') {
        nextSession = null
      } else {
        const sessionRow = await findScopedItem<Record<string, unknown>>(
          event,
          scope,
          'attendance_sessions',
          parsed.data.session,
          { fields: ['id', 'event'] },
        ).catch(() => null)
        if (!sessionRow || String(sessionRow.event) !== String(existing.event)) {
          throw createError({
            statusCode: 400,
            statusMessage: 'That session is not part of this event',
            data: {
              code: 'validation_error',
              fields: { session: 'Choose a session from this event' },
            },
          })
        }
        nextSession = String(sessionRow.id)
      }
    }
    const sourceType = String(existing.source_type ?? 'link')
    const nextUrl =
      parsed.data.url !== undefined ? parsed.data.url?.trim() || null : undefined
    const nextFile =
      parsed.data.file_id !== undefined ? parsed.data.file_id?.trim() || null : undefined
    if (
      (nextUrl !== undefined && sourceType === 'link' && nextUrl === null) ||
      (nextFile !== undefined && sourceType === 'upload' && nextFile === null)
    ) {
      throw createError({
        statusCode: 400,
        statusMessage: 'A link needs its URL; an upload needs its file',
        data: { code: 'validation_error', fields: { url: 'Required for this source' } },
      })
    }
    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'event_resources',
      id,
      {
        ...(parsed.data.speaker !== undefined
          ? { speaker: parsed.data.speaker === '' ? null : parsed.data.speaker }
          : {}),
        ...(parsed.data.title !== undefined ? { title: parsed.data.title } : {}),
        ...(parsed.data.kind !== undefined ? { kind: parsed.data.kind } : {}),
        ...(nextUrl !== undefined ? { url: nextUrl } : {}),
        ...(nextFile !== undefined ? { file_id: nextFile } : {}),
        ...(nextSession !== undefined ? { session_id: nextSession } : {}),
      },
    )
    return { data: updated }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'resource_store', '0054')
  }
})
