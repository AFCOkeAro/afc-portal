import { sessionActivityFormSchema } from '@afc/shared'
import { directusAdminToken } from '../../../../../utils/directus-admin'
import {
  createItem,
  findScopedItem,
  getPortalScope,
  throwStoreUnavailable,
  throwValidation,
} from '../../../../../utils/portal'
import { requireEventArea } from '../../../../../utils/event-access'
import {
  assertSpeakersForEvent,
  writeActivitySpeakers,
} from '../../../../../utils/session-speakers'

/**
 * POST /api/attendance/sessions/:id/activities — append a programme item.
 * Branch/zone stamp from the parent session (0044 choice-8: the route owns
 * scope, no trigger backstop on this register). The session is scope-gated:
 * items cannot be hung on a session outside the caller's scope.
 */
export default defineEventHandler(async (event) => {
  const scope = await getPortalScope(event)

  const id = getRouterParam(event, 'id')
  if (!id)
    throw createError({ statusCode: 400, statusMessage: 'A session id is required' })
  try {
    const session = await findScopedItem<{
      id: string
      branch: string | null
      zone: string | null
      event: string | null
    }>(event, scope, 'attendance_sessions', id, {
      fields: ['id', 'branch', 'zone', 'event'],
    })
    if (typeof session.event !== 'string' || session.event === '') {
      throw createError({
        statusCode: 404,
        statusMessage: 'That session is not linked to an event',
        data: { code: 'session_without_event' },
      })
    }
    await requireEventArea(event, scope, session.event, 'schedule', {
      collection: 'session_activities',
      action: 'create',
    })

    const parsed = sessionActivityFormSchema.safeParse(await readBody(event))
    if (!parsed.success) throwValidation(parsed.error)
    const form = parsed.data

    // The linked speaker must be a booking on this same event; a bare uuid
    // could otherwise point at another programme's speaker.
    if (form.speaker && !form.speakers) {
      const speaker = await findScopedItem<{ id: string; event: string }>(
        event,
        scope,
        'event_speakers',
        form.speaker,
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
    // Multi-speaker (0130): validate the set, mirror the first into legacy.
    const speakerIds = await assertSpeakersForEvent(
      event,
      scope,
      form.speakers ?? (form.speaker ? [form.speaker] : []),
      session.event,
    )
    const leadSpeaker = speakerIds[0] ?? form.speaker ?? null

    const created = await createItem<Record<string, unknown>>(
      event,
      scope,
      'session_activities',
      {
        session: id,
        branch: session.branch ?? null,
        zone: session.zone ?? null,
        activity_type: form.activity_type,
        title: form.title,
        position: form.position,
        duration_minutes: form.duration_minutes ?? null,
        notes: form.notes ?? null,
        speaker: leadSpeaker,
        created_by: scope.session.user.id,
      },
    )
    if (speakerIds.length > 0) {
      await writeActivitySpeakers(
        event,
        await directusAdminToken(event),
        String(created.id),
        speakerIds,
      )
    }
    return { data: { ...created, id: String(created.id), speakers: speakerIds } }
  } catch (error) {
    if ((error as { statusCode?: number })?.statusCode) throw error
    throwStoreUnavailable(error, 'attendance_store', '0050')
  }
})
