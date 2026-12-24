import { attendanceSessionSchedulePatchSchema } from '@afc/shared'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  assertSpeakersForEvent,
  writeSessionSpeakers,
} from '../../../utils/session-speakers'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'

/**
 * PATCH /api/attendance/sessions/:id — edit the schedule detail of one
 * session (type, name, date, start/end time, venue, speaker) without touching
 * its capture counts. The type is deliberately editable: a programme can
 * change from "talk" to "panel" after the line-up moves.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'attendance_sessions', 'update')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A session id is required' })

  try {
    const session = await findScopedItem<{ id: string; event: string | null }>(
      event,
      scope,
      'attendance_sessions',
      id,
      { fields: ['id', 'event'] },
    )

    const parsed = attendanceSessionSchedulePatchSchema.safeParse(await readBody(event))
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data
    if (
      form.start_time !== undefined &&
      form.end_time !== undefined &&
      form.start_time !== null &&
      form.end_time !== null &&
      form.start_time !== '' &&
      form.end_time !== '' &&
      form.end_time < form.start_time
    ) {
      throwValidation({
        issues: [
          { path: ['end_time'], message: 'End time must be after the start time' },
        ],
      })
    }

    const patch: Record<string, unknown> = {}
    if (
      form.session_date !== undefined &&
      form.session_date > new Date().toISOString().slice(0, 10)
    ) {
      throw createError({
        statusCode: 422,
        statusMessage: 'Attendance cannot be recorded for a future date',
        data: { code: 'future_date' },
      })
    }
    if (form.session_date !== undefined) patch.session_date = form.session_date
    if (form.session_type !== undefined) patch.session_type = form.session_type
    if (form.session_name !== undefined) patch.session_name = form.session_name
    if (form.start_time !== undefined)
      patch.start_time = form.start_time === '' ? null : form.start_time
    if (form.end_time !== undefined)
      patch.end_time = form.end_time === '' ? null : form.end_time
    if (form.venue !== undefined) patch.venue = form.venue === '' ? null : form.venue
    if (form.join_url !== undefined)
      patch.join_url = form.join_url === '' ? null : form.join_url
    if (form.speaker !== undefined)
      patch.speaker = form.speaker === '' ? null : form.speaker
    if (form.public_visible !== undefined) patch.public_visible = form.public_visible
    if (form.requires_checkout !== undefined)
      patch.requires_checkout = form.requires_checkout

    if (Object.keys(patch).length === 0 && form.speakers === undefined) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Nothing to update',
        data: { code: 'validation_error' },
      })
    }

    if (typeof patch.speaker === 'string' && patch.speaker !== '') {
      if (!session.event) {
        throw createError({
          statusCode: 400,
          statusMessage: 'This session is not linked to a programme',
          data: { code: 'speaker_without_event' },
        })
      }
      const speaker = await findScopedItem<{ id: string; event: string }>(
        event,
        scope,
        'event_speakers',
        patch.speaker,
        { fields: ['id', 'event'] },
      )
      if (String(speaker.event) !== String(session.event)) {
        throw createError({
          statusCode: 400,
          statusMessage: 'That speaker is booked for a different programme',
          data: { code: 'speaker_event_mismatch' },
        })
      }
    }

    // Multi-speaker (0130): an explicit set wins and mirrors its first into
    // the legacy column; a lone legacy speaker syncs the set so old clients
    // cannot leave the junction stale.
    let speakerIds: string[] | null = null
    if (form.speakers !== undefined) {
      speakerIds = await assertSpeakersForEvent(
        event,
        scope,
        form.speakers,
        session.event,
      )
      patch.speaker = speakerIds[0] ?? null
    } else if (form.speaker !== undefined) {
      speakerIds = patch.speaker ? [String(patch.speaker)] : []
    }

    let updated: Record<string, unknown> = { id }
    if (Object.keys(patch).length > 0) {
      updated = await updateItem<Record<string, unknown>>(
        event,
        scope,
        'attendance_sessions',
        id,
        patch,
      )
    }
    if (speakerIds !== null) {
      await writeSessionSpeakers(event, await directusAdminToken(event), id, speakerIds)
    }
    return { data: updated }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_store', '0088')
  }
})
