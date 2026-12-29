import { sessionActivityPatchSchema } from '@afc/shared'
import { directusAdminToken } from '../../../utils/directus-admin'
import {
  findScopedItem,
  getPortalScope,
  requireCan,
  throwStoreUnavailable,
  throwValidation,
  updateItem,
} from '../../../utils/portal'
import {
  assertSpeakersForEvent,
  writeActivitySpeakers,
} from '../../../utils/session-speakers'

/**
 * PATCH /api/attendance/activities/:id — retitle, retype, reorder or
 * re-time a programme item. Session/branch/zone are write-once (stamped at
 * create from the parent session); scope is enforced through the parent
 * session link.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)
  requireCan(scope, 'session_activities', 'update')

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'An activity id is required' })
  try {
    const existing = await findScopedItem<{ id: string; session: string }>(
      event,
      scope,
      'session_activities',
      id,
      { fields: ['id', 'session'] },
    )
    const session = await findScopedItem<{ id: string; event: string | null }>(
      event,
      scope,
      'attendance_sessions',
      String(existing.session),
      { fields: ['id', 'event'] },
    )

    const parsed = sessionActivityPatchSchema.safeParse(await readBody(event))
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data
    if (form.speaker && !form.speakers) {
      const speaker = await findScopedItem<{ id: string; event: string }>(
        event,
        scope,
        'event_speakers',
        form.speaker,
        { fields: ['id', 'event'] },
      )
      if (!session.event || String(speaker.event) !== String(session.event)) {
        throw createError({
          statusCode: 400,
          statusMessage: 'That speaker is booked for a different programme',
          data: { code: 'speaker_event_mismatch' },
        })
      }
    }
    // Multi-speaker (0130): an explicit set wins and mirrors its first into
    // the legacy column; a lone legacy speaker syncs the set (cleared when
    // the legacy value is cleared).
    let speakerIds: string[] | null = null
    let legacySpeaker: string | null | undefined
    if (form.speakers !== undefined) {
      speakerIds = await assertSpeakersForEvent(
        event,
        scope,
        form.speakers,
        session.event,
      )
      legacySpeaker = speakerIds[0] ?? null
    } else if (form.speaker !== undefined) {
      legacySpeaker = form.speaker ?? null
      speakerIds = form.speaker ? [String(form.speaker)] : []
    }
    if (Object.keys(form).length === 0 && speakerIds === null) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Nothing to update',
        data: { code: 'validation_error' },
      })
    }

    const updated = await updateItem<Record<string, unknown>>(
      event,
      scope,
      'session_activities',
      id,
      {
        ...(form.activity_type !== undefined
          ? { activity_type: form.activity_type }
          : {}),
        ...(form.title !== undefined ? { title: form.title } : {}),
        ...(form.position !== undefined ? { position: form.position } : {}),
        ...(form.duration_minutes !== undefined
          ? { duration_minutes: form.duration_minutes ?? null }
          : {}),
        ...(form.notes !== undefined ? { notes: form.notes ?? null } : {}),
        ...(legacySpeaker !== undefined ? { speaker: legacySpeaker } : {}),
      },
    )
    if (speakerIds !== null) {
      await writeActivitySpeakers(event, await directusAdminToken(event), id, speakerIds)
    }
    return { data: updated }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_store', '0050')
  }
})
